import { expect, it } from 'vitest'
import {
  CATALOG_FORMAT,
  normalizeCatalog,
  readCatalog,
  flattenMessages,
} from '../packages/i18n/src/catalog'

it('normalizes literal text once and rejects ambiguous paths', () => {
  const catalog = normalizeCatalog({
    welcome: 'Hi {name} and { other }!',
    group: { blank: '', a: 'A' },
  })
  expect(catalog.messages.welcome).toEqual(['Hi ', ['name'], ' and ', ['other'], '!'])
  expect(catalog.messages['group.a']).toBe('A')
  expect(catalog.messages['group.blank']).toBe('')
  expect(readCatalog(catalog)).toBe(catalog)
  expect(() => flattenMessages({ 'a.b': 'a', a: { b: 'b' } })).toThrow(/Duplicate/)
  expect(() => flattenMessages({ 'a..b': 'a' })).toThrow()
  expect(() => normalizeCatalog({ format: 'fict-i18n/2', messages: { hello: 'world' } })).toThrow(
    'Unsupported catalog',
  )
  expect(() => normalizeCatalog({ count: '{n, plural, other {#}}' })).toThrow(/Compile ICU/)
})

it('round trips wire data with no inherited keys or mutable references', () => {
  const source = JSON.parse(
    '{"format":"fict-i18n/1","messages":{"__proto__":"ok","test":[["a",1,{"constructor":"valid","other":"safe"}]]}}',
  )
  const cat = readCatalog(source)
  expect(cat.messages.__proto__).toBe('ok')
  expect(Object.getPrototypeOf(cat.messages)).toBeNull()
  source.messages.test[0][2].other = 'changed'
  expect(JSON.stringify(cat)).toContain('safe')
  expect(Object.isFrozen(cat.messages.test)).toBe(true)
  expect(readCatalog(JSON.parse(JSON.stringify(cat)))).toEqual(cat)
})
it.each([
  null,
  {},
  true,
  { format: 'fict-i18n/0', messages: {} },
  ...[
    [0],
    [[1]],
    [['a', 1, {}]],
    [['a', 2, { other: '', invalid: '' }]],
    [['a', 4, { scale: 'oops' }]],
    [['a', 5, { scale: 100 }]],
    [['a', 4, '']],
    [['n', 2, { other: '' }, -1]],
    [['x', 8]],
    [[null]],
    [[false]],
    [['date', 5, { x: [] }]],
    [['x', 6, null]],
    [['x', 7, 42]],
  ].map((test) => ({ format: CATALOG_FORMAT, messages: { test } })),
])('rejects invalid data %#', (data) => {
  expect(() => readCatalog(data)).toThrow()
})
it('bounds recursive input depth', () => {
  const nested: unknown[] = []
  nested.push(['x', 7, nested])
  expect(() => readCatalog({ format: CATALOG_FORMAT, messages: { nested } })).toThrow()
})
