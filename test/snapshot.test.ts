import { it, expect } from 'vitest'
import { jsx } from 'fict/jsx-runtime'
import { renderToStringAsync, renderToString } from '@fictjs/ssr'
import { useI18n, I18nProvider } from '@fictjs/i18n'
import { useNow } from '@fictjs/i18n/format'
import { createServerI18n, serializeSnapshot, readSnapshot, hydrateI18n } from '@fictjs/i18n/server'
import { compileCatalog } from '@fictjs/i18n-tools'

it('isolates simultaneous SSR roots and serializes only selected namespaces', async () => {
  const locales = ['en', 'de', 'fr', 'ar']
  const catalogs = Object.fromEntries(
    locales.map((locale) => [
      locale,
      { page: () => Promise.resolve({ title: locale }), private: { secret: 'DO NOT SEND' } },
    ]),
  )
  async function request(locale: string, index: number) {
    const i18n = createServerI18n({ locale, catalogs, now: index })
    await i18n.load(['page'])
    function App() {
      const { t } = useI18n('page')
      const now = useNow()
      return jsx('p', { children: t('title') + now() })
    }
    const html = await renderToStringAsync(() =>
      jsx(I18nProvider, { value: i18n, children: jsx(App, {}) }),
    )
    const payload = serializeSnapshot(i18n.snapshot())
    i18n.dispose()
    expect(payload).not.toContain('DO NOT SEND')
    const client = hydrateI18n(payload, { catalogs })
    expect(client.now).toBe(index)
    expect(client.translate('page', 'title')).toBe(locale)
    expect(html).toContain(locale + index)
    client.finishHydration()
    client.dispose()
  }
  await Promise.all(Array.from({ length: 24 }, (_, i) => request(locales[i % 4]!, i)))
})

it('replays exact initial Intl output and releases it after hydration', () => {
  const options = {
    locale: 'az-Arab',
    timeZone: 'UTC',
    messages: { 'az-Arab': compileCatalog({ date: '{d, date, short}' }) },
  }
  const i18n = createServerI18n(options)
  const stamp = Date.UTC(2024, 6, 15)
  const natural = i18n.getTranslator()('date', { d: stamp })
  const snapshot = i18n.snapshot()
  const [key] = Object.keys(snapshot.results)
  expect(Object.keys(snapshot.results)).toHaveLength(1)
  expect(serializeSnapshot(snapshot)).not.toContain(String(stamp))
  const client = hydrateI18n({ ...snapshot, results: { [key!]: 'server only' } })
  expect(client.getTranslator()('date', { d: stamp })).toBe('server only')
  expect(client.getTranslator()('date', { d: 0 })).not.toBe('server only')
  client.finishHydration()
  expect(client.getTranslator()('date', { d: stamp })).toBe(natural)
})

it('preserves the resolved chain across environments and escapes script terminators', () => {
  const i18n = createServerI18n({
    locale: 'zh-HK',
    fallbackLocale: 'en',
    messages: { en: { title: '</script><script>1</script>\u2028' } },
  })
  expect(i18n.getTranslator()('title')).toContain('script')
  const data = serializeSnapshot(i18n.snapshot())
  expect(data).not.toContain('<')
  expect(hydrateI18n(data).getTranslator()('title')).toBe('</script><script>1</script>\u2028')
  const snapshot = readSnapshot(data)
  for (const invalid of [
    null,
    { ...snapshot, version: 0 },
    { ...snapshot, chain: ['en'] },
    { ...snapshot, results: { x: 4 } },
    { ...snapshot, catalogs: { xx: {} } },
  ]) {
    expect(() => hydrateI18n(invalid)).toThrow()
  }
})

it('supports explicit opt-out and bounded Intl replay', () => {
  const a = createServerI18n({ locale: 'en', maxResults: 1 })
  const format = a.getFormatter()
  expect(format.number(1)).toBe('1')
  expect(() => format.number(2)).toThrow(/capacity/)
  const b = createServerI18n({ locale: 'en', captureIntl: false, maxResults: 0 })
  expect(b.getFormatter().number(1)).toBe('1')
  expect(b.snapshot().results).toEqual({})
})

it('records has-only message dependencies for conditional markup', () => {
  const i18n = createServerI18n({ locale: 'en', messages: { en: { title: 'ok' } } })
  function App() {
    const { has } = useI18n()
    return jsx('b', { children: has('title') ? 'yes' : 'no' })
  }
  expect(
    renderToString(() => jsx(I18nProvider, { value: i18n, children: jsx(App, {}) })),
  ).toContain('yes')
  expect(hydrateI18n(i18n.snapshot()).has('common', 'title')).toBe(true)
})

it('keeps the SSR namespaces active for early switches and preserves their original loaders', async () => {
  const server = createServerI18n({
    locale: 'en',
    locales: ['en', 'de'],
    messages: { en: { title: 'SSR' } },
  })
  const client = hydrateI18n(server.snapshot(['common']), {
    catalogs: {
      en: { common: () => ({ title: 'reloaded' }) },
      de: { common: () => ({ title: 'neu' }) },
    },
  })
  // A switch can start before a component has read any keys.
  await client.setLocale('de')
  expect(client.getTranslator()('title')).toBe('neu')
  await client.setLocale('en')
  expect(client.getTranslator()('title')).toBe('SSR')
  client.invalidate('en', 'common')
  await client.load(['common'])
  expect(client.getTranslator()('title')).toBe('reloaded')
  expect(() => readSnapshot({ ...server.snapshot(), defaultNamespace: 'x\0x' })).toThrow()
  expect(() => createServerI18n({ locale: 'fr', locales: ['en'], initialChain: ['fr'] })).toThrow()
  expect(() => createServerI18n({ locale: 'fr', defaultNamespace: '' })).toThrow()
})
