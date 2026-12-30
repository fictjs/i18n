import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import i18next from 'i18next'
import IntlMessageFormat from 'intl-messageformat'
import { createDictionary, createTranslator, createI18n, I18nProvider, useI18n } from '@fictjs/i18n'
import { compileCatalog } from '@fictjs/i18n-tools'
import { createServerI18n, serializeSnapshot, hydrateI18n } from '@fictjs/i18n/server'
import { jsx } from 'fict/jsx-runtime'
import { renderToString } from '@fictjs/ssr'

const raw = {
  label: 'Save',
  hello: 'Hello {name}',
  items: '{count, plural, one {# item} other {# items}}',
  currency: '{count, number, ::currency/USD}',
}
const messages = compileCatalog(raw, { locale: 'en' })
const app = createI18n({
  locale: 'en',
  messages: { en: messages, fr: compileCatalog({ label: 'Enregistrer' }) },
})
const t = app.getTranslator()
const dictionary = createDictionary({ hello: raw.hello, label: raw.label })
const core = createTranslator({ locale: 'en', messages })
const fmt = Object.fromEntries(
  Object.entries(raw).map(([name, text]) => [name, new IntlMessageFormat(text, 'en')]),
)
const i18n = i18next.createInstance()
await i18n.init({
  lng: 'en',
  fallbackLng: false,
  interpolation: { escapeValue: false },
  resources: {
    en: {
      translation: {
        label: 'Save',
        hello: 'Hello {{name}}',
        items_one: '{{count}} item',
        items_other: '{{count}} items',
      },
    },
  },
})
const input = Array.from({ length: 100 }, (_, count) => ({ name: 'Sam ' + count, count }))
const rounds = 7
const rows = []
let checksum = 0
function measure(label, read, iterations = 30000) {
  function run(n) {
    const start = performance.now()
    let value = 0
    for (let i = 0; i < n; i++) value += read(input[i % input.length]).length
    checksum += value
    return Math.round(((performance.now() - start) * 1e6) / n)
  }
  run(Math.min(3000, iterations))
  const samples = Array.from({ length: rounds }, () => run(iterations)).sort((a, b) => a - b)
  rows.push({ label, iterations, medianNs: samples[3], minNs: samples[0], maxNs: samples[6] })
}
console.log(
  process.version,
  process.versions.icu,
  cpus()[0].model,
  '· 7 warmed samples, nanoseconds per synchronous result',
)
for (const name of Object.keys(raw)) {
  // Set up catalogs and formatter objects once. Check identical text before timing.
  const readers = [
    ['i18n/core', (v) => core(name, v)],
    ['i18n/instance', (v) => t(name, v)],
    ['intl-messageformat', (v) => fmt[name].format(v)],
  ]
  if (name === 'hello' || name === 'label')
    readers.unshift(['dictionary', (v) => dictionary(name, v)])
  if (name !== 'currency') readers.push(['i18next', (v) => i18n.t(name, v)])
  for (const [label, fn] of readers) {
    for (const v of input) assert.equal(fn(v), fmt[name].format(v))
    measure(name + ' · ' + label, fn)
  }
}
measure(
  'compile 4 messages',
  () => Object.keys(compileCatalog(raw, { locale: 'en' }).messages),
  500,
)
const sample = { locale: 'en', messages: { en: messages }, now: 0 }
function Label() {
  const { t } = useI18n()
  return jsx('p', { children: t('items', { count: 4 }) })
}
function request() {
  const i = createServerI18n(sample)
  try {
    const html = renderToString(() => jsx(I18nProvider, { value: i, children: jsx(Label, {}) }))
    return html + serializeSnapshot(i.snapshot())
  } finally {
    i.dispose()
  }
}
measure('SSR root + snapshot', request, 250)
const server = createServerI18n(sample)
server.getTranslator()('items', input[4])
const data = serializeSnapshot(server.snapshot())
server.dispose()
measure(
  'hydrate instance + replay',
  () => {
    const i = hydrateI18n(data)
    const text = i.getTranslator()('items', input[4])
    i.finishHydration()
    i.dispose()
    return text
  },
  250,
)
const start = performance.now()
for (let n = 0; n < 2000; n++) {
  await app.setLocale(n % 2 ? 'en' : 'fr')
  checksum += t('label').length
}
const switchUs = ((performance.now() - start) * 1000) / 2000
app.dispose()
console.table(rows)
console.log(
  'Mean ready-catalog switch and read',
  switchUs.toFixed(2),
  'µs, snapshot',
  Buffer.byteLength(data),
  'bytes, checksum',
  checksum,
)
