import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const pkg = JSON.parse(
  readFileSync(new URL('../packages/i18n/package.json', import.meta.url), 'utf8'),
)
for (const path of Object.keys(pkg.exports)) {
  const specifier = pkg.name + path.slice(1)
  const esm = await import(specifier)
  const cjs = require(specifier)
  assert.deepEqual(Object.keys(esm).sort(), Object.keys(cjs).sort())
}
for (const api of [await import('@fictjs/i18n/server'), require('@fictjs/i18n/server')]) {
  const catalogs = {
    en: { common: { greeting: 'Hello {name}' } },
    ar: { common: async () => ({ greeting: 'مرحبًا {name}' }) },
  }
  const server = api.createServerI18n({ locale: 'en', catalogs })
  assert.equal(server.getTranslator()('greeting', { name: 'Sam' }), 'Hello Sam')
  const payload = api.serializeSnapshot(server.snapshot())
  server.dispose()
  const client = api.hydrateI18n(payload, { catalogs })
  const t = client.getTranslator()
  assert.equal(t('greeting', { name: 'Sam' }), 'Hello Sam')
  client.finishHydration()
  assert.ok(await client.setLocale('ar'))
  assert.equal(client.dir(), 'rtl')
  assert.equal(t('greeting', { name: 'Sam' }), 'مرحبًا Sam')
  client.dispose()
}
console.log('Runtime ESM and CommonJS passed on Node', process.versions.node)
