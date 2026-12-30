import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { compileProject } from '@fictjs/i18n-tools'
import assert from 'node:assert/strict'

const sizes = process.argv.slice(2).map(Number)
const total = sizes.length ? sizes : [1000, 10000, 50000, 100000]
await mkdir('.cache', { recursive: true })
async function trial(count) {
  assert.ok(Number.isSafeInteger(count) && count >= 10)
  const root = await mkdtemp(resolve('.cache/scale-'))
  const namespaces = process.env.SINGLE_NAMESPACE ? 1 : 10
  try {
    await mkdir(join(root, 'locales/en'), { recursive: true })
    await mkdir(join(root, 'src'))
    for (let n = 0; n < namespaces; n++) {
      const entries = {}
      for (let i = n; i < count; i += namespaces) {
        entries['k' + i] =
          i % 100 === 0
            ? 'Read <link>page ' + i + '</link>'
            : i % 4 === 0
              ? '{count, plural, one {# item} other {# items}}'
              : i % 4 === 1
                ? 'Hi {name}'
                : 'Message ' + i
      }
      await writeFile(join(root, 'locales/en/n' + n + '.json'), JSON.stringify(entries))
    }
    const program = `import {useI18n,createI18n} from '@fictjs/i18n'
      import {Trans} from '@fictjs/i18n/rich'
      import {options} from './i18n.generated/catalogs.js'
      const app=createI18n({...options,locale:'en'})
      useI18n('n${4 % namespaces}').t('k4',{count:5})
      app.getTranslator('n${1 % namespaces}')('k1',{name:'Sam'})
      Trans({id:'k0',namespace:'n0',components:{link:props=>props.children}})
      // @ts-expect-error Invalid value type
      useI18n('n${4 % namespaces}').t('k4',{count:'5'})
      // @ts-expect-error Invalid key
      app.getTranslator('n0')('invalid')
    `
    await writeFile(join(root, 'src/app.ts'), program)
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        extends: '../../tsconfig.base.json',
        compilerOptions: { noEmit: true, types: [], skipLibCheck: false },
        include: ['src'],
      }),
    )
    const start = performance.now()
    const built = await compileProject({
      root,
      config: {
        sourceLocale: 'en',
        locales: ['en'],
        defaultNamespace: 'n0',
        validation: { unusedKeys: 'off', unknownKeys: 'off' },
      },
    })
    assert.ok(built.ok, JSON.stringify(built.project.diagnostics.slice(0, 1)))
    const compileMs = Math.round(performance.now() - start)
    const diagnostics = execFileSync(
      process.execPath,
      [resolve('node_modules/typescript/bin/tsc'), '-p', root, '--extendedDiagnostics'],
      { encoding: 'utf8' },
    )
    function metric(name) {
      const line = diagnostics.split('\n').find((line) => line.startsWith(name + ':'))
      assert.ok(line, 'Missing TypeScript metric ' + name)
      return parseFloat(line.split(':')[1])
    }
    return {
      count,
      namespaces,
      compileMs,
      tsSeconds: metric('Total time'),
      tsMiB: Math.round(metric('Memory used') / 1024),
      instantiations: metric('Instantiations'),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
const results = []
for (const n of total) {
  const row = await trial(n)
  results.push(row)
  console.log('Checked', n, 'translations')
}
console.table(results)
