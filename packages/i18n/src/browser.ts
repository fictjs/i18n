import {
  createEffect,
  createRoot,
  onDestroy,
  onMount,
  useContextAccessor,
  untrack,
} from '@fictjs/runtime'
import { I18nContext, ensure } from './hooks.js'
import type { I18n } from './instance.js'
import { matchLocale } from './locale.js'

/** Explicit browser preference detection. Never read this before hydrating a server locale. */
export function detectBrowserLocale<const L extends string>(
  locales: readonly L[],
  preferences: readonly string[] = typeof window === 'undefined' ? [] : window.navigator.languages,
): L | undefined {
  for (const tag of preferences) {
    const match = matchLocale(tag, locales)
    if (match) return match
  }
}

type LocaleSource = Pick<I18n, 'locale' | 'dir'>
function bind(get: () => LocaleSource, element?: HTMLElement) {
  const target = element ?? (typeof document === 'undefined' ? undefined : document.documentElement)
  if (!target) return () => {}
  const before = [target.getAttribute('lang'), target.getAttribute('dir')]
  const keys = ['lang', 'dir'] as const
  const latest: string[] = []
  return createRoot(() => {
    createEffect(() => {
      const instance = get()
      const values = [instance.locale(), instance.dir()]
      keys.forEach((name, i) => {
        latest[i] = values[i]!
        target.setAttribute(name, latest[i])
      })
    })
    onDestroy(() =>
      keys.forEach((name, i) => {
        if (target.getAttribute(name) !== latest[i]) return
        if (before[i] === null) target.removeAttribute(name)
        else target.setAttribute(name, before[i]!)
      }),
    )
  }).dispose
}

/** Bind an app root or the document. The caller owns the returned disposer. */
export function bindDocumentLocale(instance: LocaleSource, element?: HTMLElement) {
  return bind(() => instance, element)
}

/** Bind on mount, follow provider replacements, and restore the previous attributes on unmount. */
export function useDocumentLocale(element?: HTMLElement) {
  const get = useContextAccessor(I18nContext)
  ensure(untrack(() => get()))
  let stop: (() => void) | undefined
  onMount(() => {
    stop = bind(() => get()!, element)
  })
  onDestroy(() => stop?.())
}
