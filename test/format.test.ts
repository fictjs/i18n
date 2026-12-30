import { expect, it } from 'vitest'
import { createFormatter, IntlCache } from '../packages/i18n/src/format'

it('caches structurally equivalent options with bounded eviction', () => {
  const cache = new IntlCache(2)
  const f = createFormatter('en-US', { cache })
  expect(f.currency(1234, 'USD')).toBe('$1,234.00')
  expect(f.number(1234n, { currency: 'USD', style: 'currency' })).toBe('$1,234.00')
  expect(cache.size).toBe(1)
  expect(f.percent(0.15)).toBe('15%')
  expect(cache.size).toBe(2)
  expect(f.number(5.6, 'integer')).toBe('6')
  expect(cache.size).toBe(2)
  cache.clear()
  expect(cache.size).toBe(0)
  expect(() => new IntlCache(-2)).toThrow()
})

it('formats explicit zones, styles, custom scales and plural rules', () => {
  const f = createFormatter('en', {
    timeZone: 'America/Los_Angeles',
    formats: { number: { tenths: { scale: 0.1 } }, dateTime: { year: { year: 'numeric' } } },
  })
  expect(f.dateTime(0, 'year')).toBe('1969')
  expect(f.dateTime(new Date(0), { year: 'numeric', timeZone: 'UTC' })).toBe('1970')
  expect(f.dateTime(0, 'short', 'date')).toBe('12/31/69')
  expect(f.number(25, 'tenths')).toBe('2.5')
  expect(f.number(5n, { scale: 10 })).toBe('50')
  expect(f.plural(2, { type: 'ordinal' })).toBe('two')
  expect(() => f.number(123, 'constructor')).toThrow(/Unknown/)
  expect(() => f.dateTime(0, 'invalid')).toThrow(/Unknown/)
})

it('supports the rest of Intl and isolates locales sharing a cache', () => {
  const cache = new IntlCache()
  const en = createFormatter('en', { cache })
  const de = createFormatter('de', { cache })
  expect(en.relativeTime(-1, 'day', { numeric: 'auto' })).toBe('yesterday')
  expect(en.list(['a', 'b'])).toBe('a and b')
  expect(en.displayName('DE', { type: 'region' })).toBe('Germany')
  expect(en.compare('2', '12', { numeric: true })).toBeLessThan(0)
  expect(en.number(1.5)).toBe('1.5')
  expect(de.number(1.5)).toBe('1,5')
})

it('can capture initial Intl output, including negative zero and bigint', () => {
  const seen = new Map<string, string>()
  const f = createFormatter('en', {
    cache: new IntlCache(10, (key, format) => {
      const str = format()
      seen.set(key, str)
      return str
    }),
  })
  f.number(0)
  f.number(-0)
  f.number(0n)
  expect(seen.size).toBe(3)
})

it('caches immutable option keys without pinning mutable styles or getters', () => {
  const cache = new IntlCache(8)
  const format = createFormatter('en', { cache })
  const options: Intl.NumberFormatOptions = { maximumFractionDigits: 2 }
  expect(format.number(1.567, options)).toBe('1.57')
  options.maximumFractionDigits = 0
  expect(format.number(1.567, options)).toBe('2')
  let digits = 1
  const dynamic = Object.freeze({
    get maximumFractionDigits() {
      return digits
    },
  })
  expect(format.number(1.567, dynamic)).toBe('1.6')
  digits = 2
  expect(format.number(1.567, dynamic)).toBe('1.57')
  const frozen = Object.freeze({ maximumFractionDigits: 0 })
  expect(format.number(1.567, frozen)).toBe('2')
  expect(format.number(3.56, frozen)).toBe('4')
  expect(cache.size).toBe(3)
})
