import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { compileProject, createProjectCompiler } from '@fictjs/i18n-tools'
import assert from 'node:assert/strict'

const size = 400
await mkdir('.cache', { recursive: true })
const root = await mkdtemp(resolve('.cache/dev-project-'))
const config = { sourceLocale: 'en', locales: ['en', 'fr'], validation: { unusedKeys: 'off' } }
const options = { root, config }
const file = (locale, ns) => join(root, 'locales', locale, 'n' + ns + '.json')
const data = (lang, ns, change = '') =>
  JSON.stringify(
    Object.fromEntries(
      Array.from({ length: 1000 }, (_, i) => [
        'm' + i,
        i % 5 === 0
          ? '{n, plural, one {# item} other {# items}}'
          : lang + ns + i + ' {name}' + change,
      ]),
    ),
  )
try {
  await mkdir(join(root, 'src'))
  for (const locale of config.locales) {
    await mkdir(join(root, 'locales', locale), { recursive: true })
    for (let n = 0; n < 10; n++) await writeFile(file(locale, n), data(locale, n))
  }
  await Promise.all(
    Array.from({ length: size }, (_, n) =>
      writeFile(
        join(root, 'src', 'page' + n + '.tsx'),
        "import {useI18n} from '@fictjs/i18n'\nexport function Page(){ const {t}=useI18n('n" +
          (n % 10) +
          "'); return <span>{t('m" +
          n +
          "',{name:'X',n:1})}</span> }",
      ),
    ),
  )
  const incremental = createProjectCompiler(options)
  const timings = { fresh: [], incremental: [] }
  for (let i = 0; i < 7; i++) {
    for (const [name, build] of [
      ['fresh', () => compileProject(options)],
      ['incremental', incremental],
    ]) {
      const version = 'v' + i + name[0]
      await writeFile(file('fr', 2), data('fr', 2, version))
      const start = performance.now()
      const result = await build()
      timings[name].push(Math.round(performance.now() - start))
      assert.ok(result.ok)
      assert.equal(result.usage.references.length, size)
      assert.equal(result.catalogs.get('fr').get('n2').messages.m1.at(-1), version)
      if (i) assert.equal(result.written.length, 1)
    }
  }
  console.log(size, 'TSX files, 20,000 messages, one changed French namespace, ms')
  console.table(
    Object.entries(timings).map(([name, [first, ...edits]]) => {
      const sorted = edits.slice().sort((a, b) => a - b)
      return { name, first, edits: edits.join(', '), median: (sorted[2] + sorted[3]) / 2 }
    }),
  )
} finally {
  await rm(root, { force: true, recursive: true })
}
