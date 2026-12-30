import { expect, it } from 'vitest'
import { defineRouting, negotiateLocale, resolveLocale } from '../packages/i18n/src/server'

const options = { locales: ['en', 'fr', 'zh-Hant', 'ar'], defaultLocale: 'en' } as const
const routing = defineRouting(options)

it.each([
  ['fr;q=0.4, en-US;q=0.8', 'en'],
  ['zh-HK, fr;q=0.1', 'zh-Hant'],
  ['zh-CN, ar;q=0.5', 'ar'],
  ['en;q=0, *;q=0.2', 'fr'],
  ['fr;q=0.9, *;q=0', 'fr'],
  ['xx_YY, ar;q=2, en;q=0, fr;q=0', undefined],
  ['fr, en', 'fr'],
  ['en;q=1.001, fr;q=0.01', 'fr'],
])('negotiates %s', (header, expected) =>
  expect(negotiateLocale(header, options.locales)).toBe(expected),
)

it('prioritizes the URL over a preference, cookie, and request headers', () => {
  const request = (path: string, cookie = 'locale=fr') =>
    new Request('https://example.com' + path, { headers: { cookie, 'Accept-Language': 'zh-HK' } })
  expect(resolveLocale(request('/ar/orders'), options, 'en')).toBe('ar')
  expect(routing.resolve(request('/orders'), 'en')).toBe('en')
  expect(routing.resolve(request('/orders'))).toBe('fr')
  expect(routing.resolve(request('/orders', 'locale=%00%xx'))).toBe('zh-Hant')
  expect(routing.resolve(new Request('https://example.com'))).toBe('en')
  expect(routing.attributes('ar')).toEqual({ lang: 'ar', dir: 'rtl' })
})
it('localizes same-origin paths once, retaining queries and hash fragments', () => {
  expect(routing.href('/en/orders?page=3#last', 'fr')).toBe('/fr/orders?page=3#last')
  expect(routing.href('/', 'en')).toBe('/en')
  expect(routing.href('/en', 'en')).toBe('/en')
  expect(routing.alternates('/en/orders').at(-1)).toEqual({
    hreflang: 'x-default',
    href: '/en/orders',
  })
  expect(defineRouting({ ...options, prefix: 'as-needed' }).href('/fr/about', 'en')).toBe('/about')
  expect(defineRouting({ ...options, prefix: 'never' }).alternates('/')).toEqual([])
  for (const url of ['http://localhost', '//evil.test', '/en//evil.test', '/\\host', '/x\ny'])
    expect(() => routing.href(url, 'fr')).toThrow()
  expect(() => defineRouting({ ...options, defaultLocale: 'ja' })).toThrow()
})
