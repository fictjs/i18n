import { expect, it, vi } from 'vitest'
import { CatalogRegistry, type LoadContext } from '../packages/i18n/src/registry'

it('deduplicates concurrent loads and stages results until commit', async () => {
  const load = vi.fn(async () => ({ default: { label: 'Hi' } }))
  const registry = new CatalogRegistry({ en: { home: load } })
  const one = registry.prepare(['en'], ['home', 'home'], new AbortController().signal)
  const two = registry.prepare(['en'], ['home'], new AbortController().signal)
  const changes = await one
  expect(load).toHaveBeenCalledOnce()
  expect(registry.read('en', 'home')).toBeUndefined()
  registry.commit(changes)
  registry.commit(await two)
  expect(registry.read('en', 'home')?.messages.label).toBe('Hi')
})

it('aborting a consumer releases only its own lease', async () => {
  let loaderSignal!: AbortSignal
  let finish!: (value: { hello: string }) => void
  const load = ({ signal }: LoadContext) => {
    loaderSignal = signal
    return new Promise<{ hello: string }>((resolve) => {
      finish = resolve
    })
  }
  const registry = new CatalogRegistry({ en: { home: load } })
  const controller = new AbortController()
  const one = registry.prepare(['en'], ['home'], controller.signal)
  const two = registry.prepare(['en'], ['home'], new AbortController().signal)
  await Promise.resolve()
  controller.abort()
  await expect(one).rejects.toMatchObject({ name: 'AbortError' })
  expect(loaderSignal.aborted).toBe(false)
  finish({ hello: 'ok' })
  registry.commit(await two)
  expect(registry.read('en', 'home')?.messages.hello).toBe('ok')
  expect(loaderSignal.aborted).toBe(false)
})

it('does not let invalidation or disposal resurrect late resources', async () => {
  const registry = new CatalogRegistry({
    en: { home: async () => ({ yes: 'ok' }), stuck: () => new Promise(() => {}) },
  })
  const prepare = (name: string) => registry.prepare(['en'], [name], new AbortController().signal)
  const changes = await prepare('home')
  registry.replace('en', 'home', { yes: 'new' })
  expect(() => registry.commit(changes)).toThrow(/invalidated/)
  expect(registry.read('en', 'home')?.messages.yes).toBe('new')
  const pending = prepare('stuck')
  registry.dispose()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(() => registry.commit(changes)).toThrow(/disposed/)
})

it('retries failures and only evicts unpinned dynamic resources', async () => {
  let first = true
  const registry = new CatalogRegistry(
    {
      en: {
        a: () => ({ a: 'A' }),
        b: async () => {
          if (first) {
            first = false
            throw Error('offline')
          }
          return { b: 'B' }
        },
        c: { c: 'C' },
      },
    },
    1,
  )
  const load = async (names: string[]) =>
    registry.commit(await registry.prepare(['en'], names, new AbortController().signal))
  await expect(load(['a', 'b'])).rejects.toThrow('offline')
  expect(registry.read('en', 'a')).toBeUndefined()
  await load(['a', 'b', 'c'])
  registry.evict(['en'], new Set(['a']))
  expect(registry.read('en', 'a')).toBeDefined()
  expect(registry.read('en', 'b')).toBeUndefined()
  expect(registry.read('en', 'c')).toBeDefined()
  await expect(load(['b', 'unknown'])).rejects.toThrow(/No catalog/)
})

it('stops fallback I/O at the first complete dictionary including already committed catalogs', async () => {
  const fallback = vi.fn(() => ({ a: 'a', b: 'b' }))
  const complete = Object.assign(
    vi.fn(() => ({ a: 'A', b: 'B' })),
    { complete: true },
  )
  const registry = new CatalogRegistry({
    en: { nav: fallback },
    fr: { nav: complete },
    'fr-CA': { nav: () => ({ a: 'CA' }) },
  })
  const prepare = () =>
    registry.prepare(['fr-CA', 'fr', 'en'], ['nav'], new AbortController().signal)
  registry.commit(await prepare())
  registry.commit(await prepare())
  expect(complete).toHaveBeenCalledOnce()
  expect(fallback).not.toHaveBeenCalled()
  expect(registry.read('fr-CA', 'nav')?.messages.a).toBe('CA')
  expect(registry.read('fr', 'nav')?.messages.b).toBe('B')
})
