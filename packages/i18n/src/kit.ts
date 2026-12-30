import { createEffect, onMount, onDestroy, untrack, type FictNode } from '@fictjs/runtime'
import { reactive, createSignal } from '@fictjs/runtime/advanced'
import { jsx } from '@fictjs/runtime/jsx-runtime'
import { I18nProvider } from './hooks.js'
import type { Namespace } from './contracts.js'
import {
  createServerI18n,
  hydrateI18n,
  type HydrationOptions,
  type I18nSnapshot,
  type ServerOptions,
} from './snapshot.js'

/** Structural subset of Kit's LoadEvent. Route params belong to load, not the request hook. */
export interface RouteLoadEvent {
  request: Pick<Request, 'signal'>
  setHeaders: (headers: HeadersInit) => void
}
export async function loadRouteI18n(
  event: RouteLoadEvent,
  options: ServerOptions,
  namespaces: readonly Namespace[] = [options.defaultNamespace ?? 'common'],
  prepare?: (i18n: ReturnType<typeof createServerI18n>) => void | Promise<void>,
): Promise<I18nSnapshot> {
  const instance = createServerI18n(options)
  try {
    await instance.load(namespaces, { signal: event.request.signal })
    await prepare?.(instance)
    event.request.signal.throwIfAborted()
    event.setHeaders({ 'content-language': instance.locale() })
    return instance.snapshot(namespaces)
  } finally {
    instance.dispose()
  }
}

export interface RouteI18nProviderProps {
  snapshot: I18nSnapshot | undefined
  options?: HydrationOptions
  children?: FictNode
  fallback?: FictNode
}

/** Route data can change without remounting the route component. */
export function RouteI18nProvider(props: RouteI18nProviderProps): FictNode {
  const get = createSignal<ReturnType<typeof hydrateI18n> | undefined>(undefined)
  let mounted = false
  createEffect(() => {
    const state = props.snapshot
    const options = props.options
    if (!state) return
    const next = untrack(() => hydrateI18n(state, options))
    if (mounted) next.finishHydration()
    const previous = untrack(() => get())
    get(next)
    previous?.dispose()
  })
  onMount(() => {
    mounted = true
    get()?.finishHydration()
  })
  onDestroy(() => get()?.dispose())
  const provider = jsx(I18nProvider, {
    get value() {
      return get()!
    },
    get children() {
      return props.children
    },
  })
  return reactive(() => (get() ? provider : props.fallback)) as unknown as FictNode
}
