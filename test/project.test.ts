import { it, expect } from 'vitest'
import {
  resolveConfig,
  parseCatalog,
  validateCatalogs,
  formatDiagnostic,
  type Project,
} from '../packages/tools/src/index'
const base = { locales: ['en', 'zh-CN'], sourceLocale: 'en' }
function project(): Project {
  return { config: resolveConfig(base), catalogs: [], diagnostics: [] }
}

it('validates configuration boundaries before scanning or writing', () => {
  for (const overrides of [
    { locales: ['en', 'en'] },
    { sourceLocale: 'xx' },
    { messages: '../x.json' },
    { output: '../other' },
    { output: 'locales' },
    { formats: { number: { price: { style: 'currency' as const } } } },
    { formats: { time: { meeting: { timeZone: 'bad zone' } } } },
    { defaultNamespace: '../test' },
    { compiler: { mode: 'static' as const } },
    { fallbackLocale: { en: 'fr', fr: 'en' } },
    { bundles: { one: ['a'], two: ['a'] } },
  ]) {
    expect(() => resolveConfig({ ...base, ...overrides })).toThrow()
  }
})

it('keeps duplicate keys visible and diagnoses invalid source messages at their location', () => {
  const p = project()
  parseCatalog(
    p,
    'en',
    'common',
    'en.json',
    `{
  "nest":{"a":"one"},"nest.a":"two",
  "name":"a","name":"b","x":0,
  "bad":"{id, plural, one {#}}",
  "price":"{x, number, missing}"
 }`,
  )
  parseCatalog(p, 'en', 'bad', 'bad.json', '{"x":null,}')
  expect(p.diagnostics.map((d) => d.code)).toEqual([
    'duplicate-key',
    'duplicate-key',
    'invalid-value',
    'invalid-icu',
    'unknown-format',
    'invalid-json',
  ])
  expect(formatDiagnostic(p.diagnostics[3]!)).toContain('en.json:4:')
})
it('compares slots and arguments across locales while allowing grammatical simplification', () => {
  const p = project()
  parseCatalog(
    p,
    'en',
    'home',
    'en.json',
    JSON.stringify({
      items: '{n, plural, one {# one} other {# two}}',
      title: 'Cart',
      link: '<a>hi</a>',
      date: '{d, date}',
    }),
  )
  parseCatalog(
    p,
    'zh-CN',
    'home',
    'zh.json',
    JSON.stringify({ items: '共 {n} 项', link: 'hi', date: '{d, number}', other: 'extra' }),
  )
  validateCatalogs(p)
  expect(p.diagnostics.map((d) => d.code)).toEqual([
    'missing-key',
    'incompatible-argument',
    'incompatible-argument',
    'extra-key',
  ])
  expect(p.diagnostics.at(-1)?.level).toBe('warn')
})
