import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { compileProject } from '../packages/tools/src'
import { createI18n, readCatalog } from '@fictjs/i18n'
import { fixture } from './fixture'

const generated = (root: string) =>
  import(/* @vite-ignore */ pathToFileURL(join(root, 'src/i18n.generated/catalogs.js')).href)
it('compiles deterministic lazy ESM bundles and HTTP catalogs without unused or fallback I/O', async () => {
  const { root, config } = await fixture()
  config.compiler = { treeShaking: true, emitJson: true }
  const result = await compileProject({ root, config })
  expect(result.ok).toBe(true)
  expect([...result.files.keys()].filter((k) => k.endsWith('.js'))).toEqual([
    'chunks/en/bundle-main.js',
    'chunks/fr/bundle-main.js',
    'catalogs.js',
  ])
  const wire = readCatalog(JSON.parse(result.files.get('data/fr/common.json')!))
  expect(Object.keys(wire.messages)).toEqual(['hello'])
  expect((await compileProject({ root, config })).written).toEqual([])
  const { options } = await generated(root)
  const i = createI18n({ ...options, locale: 'fr' })
  await i.load(['common', 'nav'])
  expect(i.translate('common', 'hello', { name: 'Lin' })).toBe('Bonjour Lin')
  expect(i.isLoaded('en', 'common')).toBe(false)
  await i.setLocale('en')
  expect(i.translate('nav', 'home')).toBe('Home')
  i.dispose()
})
it('emits only reachable locale data in a static build, retaining the original fallback locale for plural rules', async () => {
  const { root, config, put } = await fixture()
  config.compiler = { mode: 'static', locale: 'fr' }
  config.validation = { missingKeys: 'warn' }
  await put('locales/fr/common.json', { hello: 'Bonjour {name}' })
  await put('locales/en/common.json', {
    hello: 'UNREACHABLE {name}',
    more: '{n,plural,one {one} other {other}}',
  })
  const result = await compileProject({ root, config })
  expect(result.ok).toBe(true)
  expect(result.files.get('catalogs.js')).not.toMatch(/UNREACHABLE|import\(|"Home"/)
  const { options } = await generated(root)
  const app = createI18n({ ...options, locale: 'fr' })
  expect(app.locales).toEqual(['fr'])
  expect(app.translate('common', 'more', { n: 0 })).toBe('other')
  expect(app.translate('nav', 'home')).toBe('Accueil')
  app.dispose()
})
it('maintains the last good build across errors and respects dry runs', async () => {
  const { root, config, put } = await fixture()
  const dry = await compileProject({ root, config, dryRun: true })
  expect(dry.written).toHaveLength(0)
  const first = await compileProject({ root, config })
  expect(first.written.length).toBeGreaterThan(0)
  const path = 'chunks/en/bundle-main.js'
  await put('locales/en/nav.json', '{"home":"bad"')
  const result = await compileProject({ root, config })
  expect(result.ok).toBe(false)
  expect(result.written).toEqual([])
  expect(await readFile(join(first.project.config.output, path), 'utf8')).toBe(
    first.files.get(path),
  )
})
it('preserves own special properties as data in generated code', async () => {
  const { root, config, put } = await fixture()
  for (const locale of config.locales)
    await put(
      'locales/' + locale + '/nav.json',
      '{"home":"yes","__proto__":"value","constructor":"ctor"}',
    )
  delete config.bundles
  const result = await compileProject({ root, config })
  expect(result.ok).toBe(true)
  const { options } = await generated(root)
  const app = createI18n({ ...options, locale: 'en' })
  await app.load(['nav'])
  expect(app.translate('nav', '__proto__')).toBe('value')
  expect(app.translate('nav', 'constructor')).toBe('ctor')
})
