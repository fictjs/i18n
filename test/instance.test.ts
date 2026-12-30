import { it, expect, vi } from 'vitest'
import { createMemo, createRoot } from '@fictjs/runtime'
import { createI18n, type LoadContext } from '../packages/i18n/src/index'
import { compileCatalog } from '../packages/tools/src/compiler'

it('translates from independent instances using the message locale for grammar', () => {
  const options = {
    messages: {
      en: compileCatalog({ total: '{n, plural, one {# thing} other {# things}}', hello: 'Hi' }),
      ar: { hello: 'مرحبا' },
    },
  }
  const first = createI18n({ ...options, locale: 'ar', fallbackLocale: 'en' })
  const second = createI18n({ ...options, locale: 'en' })
  expect(first.getTranslator()('total', { n: 2 })).toBe('2 things')
  expect(first.getTranslator()('hello')).toBe('مرحبا')
  expect(second.getTranslator()('hello')).toBe('Hi')
  expect(first.dir()).toBe('rtl')
  expect(first.parseLocale('ar-EG')).toBe('ar')
  expect(first.isLocale('ar-EG')).toBe(false)
  expect(first.has('common', 'total')).toBe(true)
  expect(first.getUsedNamespaces()).toEqual(['common'])
  expect(Object.keys(first.exportCatalogs())).toEqual(['ar', 'en'])
  expect(() => first.setTimeZone('not/a-zone')).toThrow()
  first.setTimeZone('Asia/Shanghai')
  expect(first.timeZone()).toBe('Asia/Shanghai')
  expect(second.timeZone()).toBe('UTC')
})

it('only invalidates the namespace and locale which a reader consulted', () => {
  const i18n = createI18n({
    locale: 'fr',
    fallbackLocale: 'en',
    catalogs: { en: { a: { key: 'English' }, b: { key: 'Other' } } },
  })
  const compute = vi.fn(() => i18n.translate('a', 'key'))
  createRoot(() => {
    const title = createMemo(compute)
    expect(title()).toBe('English')
    i18n.replaceCatalog('en', 'b', { key: 'Changed' })
    expect(title()).toBe('English')
    expect(compute).toHaveBeenCalledTimes(1)
    i18n.replaceCatalog('fr', 'a', { key: 'Bonjour' })
    expect(title()).toBe('Bonjour')
    i18n.replaceCatalog('en', 'a', { key: 'Other' })
    expect(title()).toBe('Bonjour')
    expect(compute).toHaveBeenCalledTimes(2)
    i18n.invalidate('fr', 'a')
    expect(title()).toBe('Other')
  }).dispose()
})

it('keeps the active locale on failure and supersedes obsolete work without mixed content', async () => {
  let fail = true
  let signal: AbortSignal | undefined
  const i18n = createI18n({
    locale: 'en',
    catalogs: {
      en: { common: { key: 'old' }, page: { key: 'old page' } },
      fr: {
        common: ({ signal: s }: LoadContext) => {
          signal = s
          return new Promise(() => {})
        },
        page: { key: 'fr page' },
      },
      de: {
        common: () => ({ key: 'new' }),
        page: async () => {
          if (fail) throw Error('offline')
          return { key: 'new page' }
        },
      },
    },
  })
  await i18n.load(['common', 'page'])
  const t = i18n.getTranslator()
  const old = i18n.setLocale('fr')
  expect(i18n.pending()).toBe(true)
  expect(t('key')).toBe('old')
  await Promise.resolve()
  await expect(i18n.setLocale('de')).rejects.toThrow('offline')
  expect(await old).toBe(false)
  expect(signal?.aborted).toBe(true)
  expect(i18n.pending()).toBe(false)
  expect(i18n.locale()).toBe('en')
  expect(i18n.isLoaded('de', 'common')).toBe(false)
  fail = false
  expect(await i18n.setLocale('de')).toBe(true)
  expect(t('key')).toBe('new')
  expect(i18n.translate('page', 'key')).toBe('new page')
  expect(i18n.pending()).toBe(false)
})

it('distinguishes cancellation, replacement, preload, and teardown', async () => {
  const i18n = createI18n({
    locale: 'en',
    catalogs: {
      en: { page: { label: 'a' } },
      de: { page: () => ({ label: 'b' }) },
      fr: { page: () => new Promise(() => {}) },
    },
  })
  await i18n.preload('de', ['page'])
  expect(i18n.isLoaded('de', 'page')).toBe(true)
  expect(i18n.locale()).toBe('en')
  await expect(i18n.setLocale('it')).rejects.toThrow(/Unsupported/)
  const cancel = new AbortController()
  const p = i18n.setLocale('fr', { namespaces: ['page'], signal: cancel.signal })
  cancel.abort()
  await expect(p).rejects.toMatchObject({ name: 'AbortError' })
  expect(i18n.pending()).toBe(false)
  const stuck = i18n.setLocale('fr', { namespaces: ['page'] })
  i18n.dispose()
  i18n.dispose()
  expect(await stuck).toBe(false)
  await expect(i18n.load(['page'])).rejects.toThrow(/disposed/)
  expect(() => i18n.getTranslator()('key')).toThrow(/disposed/)
})

it('uses explicit namespace sets for route changes and supports safe missing diagnostics', async () => {
  const onMissingKey = vi.fn(() => '?')
  const i18n = createI18n({
    locale: 'en',
    catalogs: { en: { old: { k: 'v' } }, es: { next: () => ({ name: 'Hola' }) } },
    onMissingKey,
  })
  await i18n.load(['old'])
  await i18n.setLocale('es', { namespaces: ['next'] })
  expect(i18n.translate('next', 'name')).toBe('Hola')
  expect(i18n.translate('next', 'missing')).toBe('?')
  expect(onMissingKey).toHaveBeenCalledWith({
    key: 'missing',
    namespace: 'next',
    locale: 'es',
    tried: ['es'],
  })
  expect(Object.keys(i18n.exportCatalogs().es!)).toEqual(['next'])
})

it('includes newly used namespaces during a pending switch without reloading the first batch', async () => {
  let finish!: (v: { key: string }) => void
  const load = vi.fn(
    () =>
      new Promise<{ key: string }>((resolve) => {
        finish = resolve
      }),
  )
  const i18n = createI18n({
    locale: 'en',
    catalogs: {
      en: { a: { key: 'A' }, b: { key: 'B' } },
      de: { a: load, b: () => ({ key: 'BB' }) },
    },
  })
  await i18n.load(['a'])
  const pending = i18n.setLocale('de')
  await Promise.resolve()
  expect(i18n.translate('b', 'key')).toBe('B')
  finish({ key: 'AA' })
  expect(await pending).toBe(true)
  expect(i18n.translate('b', 'key')).toBe('BB')
  expect(load).toHaveBeenCalledTimes(1)
})

it('commits live updates as a checked group and releases the subscription once', () => {
  const stop = vi.fn()
  let push!: (changes: readonly import('../packages/i18n/src').CatalogUpdate[]) => void
  const i = createI18n({
    locale: 'en',
    messages: { en: { ok: 'before' } },
    subscribeCatalogs: (notify) => {
      push = notify
      return stop
    },
  })
  const update = { locale: 'en', namespace: 'common', catalog: { ok: 'after' } }
  expect(() => push([update, { ...update, namespace: '' }])).toThrow()
  expect(i.getTranslator()('ok')).toBe('before')
  push([update])
  expect(i.getTranslator()('ok')).toBe('after')
  i.dispose()
  i.dispose()
  push([update])
  expect(stop).toHaveBeenCalledOnce()
})

it('carries namespaces read only through has() into the next language', async () => {
  const app = createI18n({
    locale: 'en',
    messages: { en: { visible: 'yes' } },
    catalogs: { fr: { common: () => ({ visible: 'oui' }) } },
  })
  expect(app.has('common', 'visible')).toBe(true)
  await app.setLocale('fr')
  expect(app.has('common', 'visible')).toBe(true)
  expect(app.isLoaded('fr', 'common')).toBe(true)
})
it('includes concurrent load requests in a switch without promoting speculative preloads', async () => {
  let finish!: (v: { key: string }) => void
  let release!: (v: { key: string }) => void
  const next = vi.fn(() => ({ key: 'neue Seite' }))
  const app = createI18n({
    locale: 'en',
    catalogs: {
      en: {
        common: { key: 'before' },
        page: () =>
          new Promise((r) => {
            finish = r
          }),
      },
      de: {
        common: () =>
          new Promise((r) => {
            release = r
          }),
        page: next,
      },
      fr: { extra: () => ({ key: 'outside' }) },
    },
  })
  await app.load(['common'])
  await app.preload('fr', ['extra'])
  const pending = app.setLocale('de')
  const load = app.load(['page'])
  await Promise.resolve()
  release({ key: 'Hallo' })
  expect(await pending).toBe(true)
  expect(app.translate('page', 'key')).toBe('neue Seite')
  expect(next).toHaveBeenCalledOnce()
  finish({ key: 'old page' })
  await load
  expect(app.translate('page', 'key')).toBe('neue Seite')
})

it('tracks the time zone only when a message actually formats a local date or time', () => {
  const app = createI18n({
    locale: 'en',
    messages: {
      en: compileCatalog({
        hello: 'Hello {name}',
        items: '{n,plural,one {one} other {#}}',
        time: '{stamp,time,short}',
      }),
    },
  })
  const t = app.getTranslator()
  const calls = [
    vi.fn(() => t('hello', { name: 'Lin' })),
    vi.fn(() => t('items', { n: 3 })),
    vi.fn(() => app.getFormatter().currency(2, 'EUR')),
    vi.fn(() => t('time', { stamp: 0 })),
  ]
  createRoot(() => {
    const readers = calls.map((fn) => createMemo(fn))
    const before = readers.map((fn) => fn())
    app.setTimeZone('Asia/Tokyo')
    const after = readers.map((fn) => fn())
    expect(after.slice(0, -1)).toEqual(before.slice(0, -1))
    expect(after.at(-1)).not.toBe(before.at(-1))
    expect(calls.map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1, 2])
  }).dispose()
})
