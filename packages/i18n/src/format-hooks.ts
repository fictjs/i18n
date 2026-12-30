import { useContextAccessor, untrack, onDestroy, onMount } from '@fictjs/runtime'
import { createSignal } from '@fictjs/runtime/advanced'
import { I18nContext } from './hooks.js'
import type { Formatter } from './format.js'

export function useFormatter(): Formatter {
  const get = useContextAccessor(I18nContext)
  if (!untrack(() => get())) throw new Error('Missing <I18nProvider value={i18n}>')
  return {
    number: (...args: Parameters<Formatter['number']>) =>
      get()!
        .getFormatter()
        .number(...args),
    currency: (...args: Parameters<Formatter['currency']>) =>
      get()!
        .getFormatter()
        .currency(...args),
    percent: (...args: Parameters<Formatter['percent']>) =>
      get()!
        .getFormatter()
        .percent(...args),
    dateTime: (...args: Parameters<Formatter['dateTime']>) =>
      get()!
        .getFormatter()
        .dateTime(...args),
    plural: (...args: Parameters<Formatter['plural']>) =>
      get()!
        .getFormatter()
        .plural(...args),
    relativeTime: (...args: Parameters<Formatter['relativeTime']>) =>
      get()!
        .getFormatter()
        .relativeTime(...args),
    displayName: (...args: Parameters<Formatter['displayName']>) =>
      get()!
        .getFormatter()
        .displayName(...args),
    list: (...args: Parameters<Formatter['list']>) =>
      get()!
        .getFormatter()
        .list(...args),
    compare: (...args: Parameters<Formatter['compare']>) =>
      get()!
        .getFormatter()
        .compare(...args),
  }
}

/** The initial timestamp belongs to the request. A clock is opt-in and client-only. */
export function useNow(interval?: number) {
  const get = useContextAccessor(I18nContext)
  if (!untrack(() => get())) throw new Error('Missing <I18nProvider value={i18n}>')
  const tick = createSignal<number | undefined>(undefined)
  if (interval !== undefined) {
    if (!Number.isFinite(interval) || interval < 1 || interval > 2147483647)
      throw new RangeError('Invalid update interval')
    let timer: ReturnType<typeof setInterval> | undefined
    onMount(() => {
      if (typeof window !== 'undefined') timer = setInterval(() => tick(Date.now()), interval)
    })
    onDestroy(() => {
      if (timer !== undefined) clearInterval(timer)
    })
  }
  return () => tick() ?? get()!.now
}
