import { expect, it } from 'vitest'
import {
  canonicalLocale,
  canonicalLocales,
  createFallbackResolver,
  fallbackChain,
  isLocale,
  matchLocale,
  directionOf,
} from '../packages/i18n/src/core'

it('normalizes locale identities without discarding formatting extensions', () => {
  expect(canonicalLocale('en-gb-u-nu-arab')).toBe('en-GB-u-nu-arab')
  expect(canonicalLocale('iw')).toBe('he')
  expect(() => canonicalLocale('foo_bar')).toThrow()
  expect(() => canonicalLocale('')).toThrow()
  expect(() => canonicalLocales(['iw', 'he'])).toThrow(/unique/)
  expect(() => canonicalLocales([])).toThrow()
  expect(isLocale('zh-CN', ['zh-CN', 'en'])).toBe(true)
  expect(isLocale('zh-cn', ['zh-CN', 'en'])).toBe(false)
})

it('negotiates regional variants and avoids crossing scripts', () => {
  expect(matchLocale('fr-CA', ['en', 'fr-FR'])).toBe('fr-FR')
  expect(matchLocale('en', ['en-GB', 'en-US'])).toBe('en-US')
  expect(matchLocale('zh-hk', ['zh', 'zh-Hant'])).toBe('zh-Hant')
  expect(matchLocale('zh-HK', ['zh', 'zh-CN'])).toBeUndefined()
  expect(matchLocale('sr-Latn-RS', ['sr', 'sr-Cyrl', 'sr-Latn'])).toBe('sr-Latn')
  expect(matchLocale('invalid_tag', ['en'])).toBeUndefined()
  expect(matchLocale('ar-EG-u-nu-latn', ['ar-EG'])).toBe('ar-EG')
})

it('supports ordered, transitive, de-duplicated fallbacks and opt-out', () => {
  expect(fallbackChain('zh-HK', 'en')).toEqual(['zh-HK', 'zh-Hant-HK', 'zh-Hant', 'en'])
  expect(fallbackChain('en-GB', false)).toEqual(['en-GB'])
  expect(fallbackChain('en-GB')).toContain('en')
  const resolve = createFallbackResolver({ 'fr-CA': ['fr', 'de'], de: 'es', default: ['en', 'de'] })
  expect(resolve('fr-ca')).toEqual(['fr-CA', 'fr', 'de', 'es', 'en'])
  expect(resolve('de')).toEqual(['de', 'es', 'en'])
  expect(() => createFallbackResolver({ en: 'de', de: 'en' })).toThrow(/Circular/)
  expect(() => createFallbackResolver({ iw: 'en', he: 'fr' })).toThrow(/Duplicate/)
})

it.each([
  ['ar', 'rtl'],
  ['az-Arab', 'rtl'],
  ['pa-PK', 'rtl'],
  ['pa-IN', 'ltr'],
  ['az-Latn', 'ltr'],
  ['en', 'ltr'],
  ['fa', 'rtl'],
])('determines direction of %s', (name, expected) => {
  expect(directionOf(name)).toBe(expected)
})
