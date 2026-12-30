import { build } from 'esbuild'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { build as viteBuild } from 'vite'
import fict from '@fictjs/vite-plugin'

function sizes(data) {
  return {
    raw: data.length,
    gzip: gzipSync(data, { level: 9 }).length,
    brotli: brotliCompressSync(data).length,
  }
}
const results = []
const runtime = '@fictjs/i18n'
const base =
  'export {createI18n, I18nProvider, useI18n, useTranslations, useLocale, useTimeZone} from "' +
  runtime +
  '";'
const common =
  base +
  `export {useNow, useFormatter} from "${runtime}/format"; export {Trans} from "${runtime}/rich"; export {useDocumentLocale} from "${runtime}/browser";`
const forbidden =
  /(?:@formatjs|typescript|tinyglobby|jsonc-parser|chokidar|i18n-tools|packages\/tools|node:)/
for (const [name, contents, budget] of [
  ['dictionary', `export {createDictionary} from "${runtime}/core"`, 1024],
  ['lite', `export {useDictionary} from "${runtime}/lite"`, 2048],
  ['translator', `export {createTranslator} from "${runtime}/core"`, 3584],
  ['core', `export * from "${runtime}/core"`, 5120],
  ['fict', base, 8192],
  ['app APIs', common, 8192],
  ['hydrate + app APIs', common + `export {hydrateI18n} from "${runtime}/server"`],
  ['HTTP loader', `export {createHttpLoader} from "${runtime}/loader"`],
]) {
  const built = await build({
    stdin: { resolveDir: process.cwd(), contents },
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    target: 'es2022',
    metafile: true,
    external: ['@fictjs/runtime', 'fict'],
  })
  for (const path of Object.keys(built.metafile.inputs)) {
    assert.doesNotMatch(path, forbidden)
    if (name === 'core' || name === 'dictionary' || name === 'translator')
      assert.doesNotMatch(path, /hooks|registry|instance/)
  }
  const bytes = sizes(built.outputFiles[0].contents)
  results.push({ name, ...bytes, budget: budget ?? null })
}
console.log('Minified ESM bytes, external Fict peers, gzip level 9')
console.table(results)
for (const { name, gzip, budget } of results)
  if (budget) assert.ok(gzip <= budget, name + ' exceeds ' + budget + ' bytes gzip')
if (!process.argv.includes('--packages-only')) {
  await mkdir('.cache', { recursive: true })
  const root = await mkdtemp(resolve('.cache/size-'))
  const app = []
  const source = join(root, 'main.tsx')
  try {
    await writeFile(
      join(root, 'index.html'),
      '<div id="app"></div><script type="module" src="/main.tsx"></script>',
    )
    for (const [name, setup, view] of [
      ['Fict', '', '<h1>Hello</h1>'],
      [
        'Fict + signal',
        `import {createSignal} from 'fict/advanced'
      function Label(){const title=createSignal('Hello');return <h1>{title()}</h1>}`,
        '<Label/>',
      ],
      [
        'Fict + lite',
        `import {useDictionary} from '@fictjs/i18n/lite'
        function Label(){const {t}=useDictionary({locale:'en',messages:{en:{hello:'Hello'}}});return <h1>{t('hello')}</h1>}`,
        '<Label/>',
      ],
      [
        'Fict + provider',
        `import {createI18n,I18nProvider,useI18n} from '@fictjs/i18n'
        const app=createI18n({locale:'en',messages:{en:{hello:'Hello'}}})
        function Label(){const {t}=useI18n();return <h1>{t('hello')}</h1>}`,
        '<I18nProvider value={app}><Label/></I18nProvider>',
      ],
    ]) {
      await writeFile(
        source,
        `import {render} from 'fict'
${setup}
render(()=>${view},document.getElementById('app')!)`,
      )
      const result = await viteBuild({
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [fict({ strictGuarantee: true })],
        build: {
          write: false,
          target: 'es2022',
          minify: true,
          ...(process.argv.includes('--library-mode')
            ? { lib: { entry: source, formats: ['es'] } }
            : {}),
        },
      })
      const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) =>
        r.output.filter((c) => c.type === 'chunk'),
      )
      for (const chunk of chunks)
        for (const id of Object.keys(chunk.modules)) assert.doesNotMatch(id, forbidden)
      const bytes = sizes(Buffer.from(chunks.map((chunk) => chunk.code).join('')))
      app.push({ name, ...bytes, gzipDelta: bytes.gzip - (app[0]?.gzip ?? bytes.gzip) })
    }
    console.log(
      'Independent Vite builds, including Fict and application code',
      process.argv.includes('--library-mode') ? '(library mode)' : '(HTML app)',
    )
    console.table(app)
    console.log('Lite gzip delta from the signal control:', app[2].gzip - app[1].gzip, 'bytes')
  } finally {
    await rm(root, { force: true, recursive: true })
  }
}
