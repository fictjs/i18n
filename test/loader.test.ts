import { it, expect, vi } from 'vitest'
import { createHttpLoader } from '../packages/i18n/src/loader'
import { createI18n, normalizeCatalog } from '../packages/i18n/src/index'

const url = ({ locale, namespace }: { locale: string; namespace: string }) =>
  '/assets/' + locale + '/' + namespace + '.json'
it('loads compact resources, retries transient responses and deduplicates requests', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('busy', { status: 503 }))
    .mockResolvedValueOnce(Response.json(normalizeCatalog({ title: 'Loaded' })))
  const load = createHttpLoader({ url, fetch, retries: 1 })
  const i18n = createI18n({ locale: 'en', catalogs: { en: { common: load } } })
  await Promise.all([i18n.load(['common']), i18n.load(['common'])])
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[0]?.[0]).toBe('/assets/en/common.json')
  expect(i18n.getTranslator()('title')).toBe('Loaded')
})

it('rejects oversized, invalid or missing data without retries', async () => {
  for (const response of [
    new Response('oops', { status: 404 }),
    new Response('{'),
    Response.json({ title: 'unsafe' }),
    new Response('é'.repeat(48)),
  ]) {
    const fetch = vi.fn().mockResolvedValue(response)
    const load = createHttpLoader({ url, fetch, maxBytes: 64, retries: 2 })
    await expect(
      load({ locale: 'en', namespace: 'common', signal: new AbortController().signal }),
    ).rejects.toThrow()
    expect(fetch).toHaveBeenCalledOnce()
  }
  expect(() => createHttpLoader({ url, maxBytes: 0 })).toThrow()
})

it('forwards the owner cancellation and timeout to fetch', async () => {
  const fetch: typeof globalThis.fetch = (_, init) =>
    new Promise((_, reject) =>
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)),
    )
  const load = createHttpLoader({ url, fetch, timeoutMs: 5 })
  const controller = new AbortController()
  const context = { locale: 'en', namespace: 'page', signal: controller.signal }
  await expect(load(context)).rejects.toMatchObject({ name: 'TimeoutError' })
  const p = load(context)
  controller.abort()
  await expect(p).rejects.toMatchObject({ name: 'AbortError' })
})

it('enforces the deadline even for non-cooperative transports and stalled response bodies', async () => {
  const context = { locale: 'en', namespace: 'common', signal: new AbortController().signal }
  const stuck = createHttpLoader({ url, fetch: () => new Promise(() => {}), timeoutMs: 5 })
  await expect(stuck(context)).rejects.toMatchObject({ name: 'TimeoutError' })
  const cancel = vi.fn()
  const response = new Response(new ReadableStream({ cancel }))
  const load = createHttpLoader({ url, fetch: async () => response, timeoutMs: 5 })
  await expect(load(context)).rejects.toMatchObject({ name: 'TimeoutError' })
  expect(cancel).toHaveBeenCalledOnce()
  expect(response.body?.locked).toBe(false)
})
it('cancels retry backoff and ignores work already cancelled at the call site', async () => {
  const controller = new AbortController()
  const signal = controller.signal
  const fetch = vi.fn(async () => new Response(null, { status: 429 }))
  const resolve = vi.fn(url)
  const load = createHttpLoader({ url: resolve, fetch, retries: 1 })
  const ctx = { locale: 'en', namespace: 'common', signal }
  const pending = load(ctx)
  await new Promise((res) => setTimeout(res, 5))
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await expect(load(ctx)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledOnce()
  expect(resolve).toHaveBeenCalledOnce()
})
