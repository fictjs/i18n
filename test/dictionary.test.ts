import { it, expect } from 'vitest'
import { createDictionary } from '@fictjs/i18n/core'
it('renders typed inline messages without interpreting markup or inherited fields', () => {
  const t = createDictionary(
    { hello: 'Hi {name}', empty: '', nested: { key: '{n} + {n}' }, flag: '{v}' },
    { isolate: true },
  )
  expect(t.has('empty')).toBe(true)
  expect(t('empty')).toBe('')
  expect(t('nested.key', { n: 0 })).toBe('0 + 0')
  expect(t('hello', { name: '<b>Sam</b>' })).toBe('Hi \u2068<b>Sam</b>\u2069')
  expect(t('flag', { v: false })).toBe('false')
  expect(t.has('constructor')).toBe(false)
  expect(() => t('hello', Object.create({ name: 'secret' }))).toThrow('Missing translation')
  expect(() => createDictionary({ invalid: '{count,plural,one{x} other{y}}' })).toThrow(
    'Compile ICU',
  )
})
