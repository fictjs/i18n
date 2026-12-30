import type {
  Locale,
  Namespace,
  AppDefaults,
  DefaultNamespace,
  MessageKey,
  Translate,
  ScopedTranslate,
  ScopedRichTranslate,
} from './contracts.js'
import { isInline, interpolate } from './dictionary.js'
import { batch, untrack, type FictNode } from '@fictjs/runtime'
import { createSignal } from '@fictjs/runtime/advanced'
import {
  canonicalLocale,
  canonicalLocales,
  createFallbackResolver,
  directionOf,
  matchLocale,
  type Direction,
  type Fallback,
} from './locale.js'
import { IntlCache, createFormatter, type Formatter } from './format.js'
import { CatalogRegistry, type Catalogs, type CatalogSource } from './registry.js'
import {
  missing,
  renderMessage,
  type TranslationOptions,
  type Values,
  type RichValues,
} from './translator.js'
import { normalizeCatalog, type CatalogInput } from './catalog.js'

export interface CatalogUpdate {
  locale: string
  namespace: string
  catalog: CatalogInput
}

// The unscoped reader is typed against the generated default. It can be an
// empty namespace in an application that only uses explicitly named catalogs.
type InstanceDefault = AppDefaults extends { namespace: string } ? DefaultNamespace : Namespace

export interface I18nOptions extends TranslationOptions {
  locale: Locale
  locales?: readonly Locale[]
  fallbackLocale?: Fallback
  /** Pre-resolved initial fallback chain for deterministic SSR hydration. */
  initialChain?: readonly string[]
  defaultNamespace?: InstanceDefault
  /** Source shorthand for the default namespace, keyed by locale. */
  messages?: Readonly<Record<string, CatalogInput>>
  catalogs?: Catalogs
  directions?: Readonly<Record<string, Direction>>
  /** Optional live updates, e.g. from the development server. Dispose to unsubscribe. */
  subscribeCatalogs?: (publish: (changes: readonly CatalogUpdate[]) => void) => () => void
  maxCatalogs?: number
  now?: number
}
export interface LoadOptions {
  signal?: AbortSignal
}
export interface SwitchOptions extends LoadOptions {
  /** Replace the active route's namespace set, instead of retaining it. */
  namespaces?: readonly Namespace[]
}
function validateZone(zone: string) {
  if (zone !== 'UTC') new Intl.DateTimeFormat('en', { timeZone: zone })
  return zone
}

export interface I18n {
  readonly locales: readonly Locale[]
  readonly defaultNamespace: InstanceDefault
  readonly now: number
  locale(): Locale
  dir(): Direction
  timeZone(): string
  pending(): boolean
  isLocale(value: string): value is Locale
  parseLocale(value: string): Locale | undefined
  getLocaleChain(): string[]
  setTimeZone(zone: string): void
  setLocale(tag: Locale, options?: SwitchOptions): Promise<boolean>
  translate: ScopedTranslate
  rich: ScopedRichTranslate
  has<N extends Namespace>(namespace: N, key: string): key is MessageKey<N>
  getTranslator(): Translate<DefaultNamespace>
  getTranslator<N extends Namespace>(namespace: N): Translate<N>
  getFormatter(): Formatter
  load(names: readonly Namespace[], options?: LoadOptions): Promise<void>
  preload(locale: Locale, names: readonly Namespace[], options?: LoadOptions): Promise<void>
  isLoaded(locale: string, namespace: Namespace): boolean
  replaceCatalog(locale: string, namespace: Namespace, catalog: CatalogInput): void
  invalidate(locale: string, namespace: Namespace): void
  getUsedNamespaces(): Namespace[]
  exportCatalogs(names?: readonly Namespace[]): import('./registry.js').LoadedCatalogs
  dispose(): void
}

export function createI18n(options: I18nOptions): I18n {
  return createInstance(options)
}

/** Internal synchronous seed for hydration. Lazy sources remain available for later reloads. */
export function createInstance(
  options: I18nOptions,
  seed?: import('./registry.js').LoadedCatalogs,
): I18n {
  const initial = canonicalLocale(options.locale)
  const defaultNamespace = options.defaultNamespace ?? 'common'
  if (!defaultNamespace || defaultNamespace.includes('\0'))
    throw new TypeError('Invalid default namespace')
  const sources: Record<string, Record<string, CatalogSource>> = Object.create(null)
  for (const [name, ns] of Object.entries(options.catalogs ?? {})) {
    const tag = canonicalLocale(name)
    if (sources[tag]) throw new RangeError('Duplicate catalog locale: ' + tag)
    sources[tag] = Object.assign(Object.create(null), ns)
  }
  for (const [name, data] of Object.entries(options.messages ?? {})) {
    const tag = canonicalLocale(name)
    const entry = (sources[tag] ??= Object.create(null))
    if (entry[defaultNamespace])
      throw new RangeError('Duplicate messages: ' + tag + '/' + defaultNamespace)
    entry[defaultNamespace] = data
  }
  const locales: readonly string[] = Object.freeze(
    options.locales
      ? canonicalLocales(options.locales)
      : [...new Set([initial, ...Object.keys(sources)])],
  )
  const fallback = createFallbackResolver(options.fallbackLocale)
  const chains = new Map(locales.map((tag) => [tag, Object.freeze(fallback(tag))]))
  if (options.initialChain) {
    const chain = canonicalLocales(options.initialChain)
    if (!chains.has(initial) || chain[0] !== initial)
      throw new RangeError('Invalid initial locale chain')
    chains.set(initial, Object.freeze(chain))
  }
  const directions = new Map(
    locales.map((tag) => [tag, options.directions?.[tag] ?? directionOf(tag)]),
  )
  const registry = new CatalogRegistry(sources, options.maxCatalogs)
  const cache = options.cache ?? new IntlCache()
  const formatters = new Map<string, Formatter>()
  const activeLocale = createSignal(initial)
  const zone = createSignal(validateZone(options.timeZone ?? 'UTC'))
  const pending = createSignal(false)
  const now = options.now ?? Date.now()
  if (!Number.isFinite(now)) throw new RangeError('Invalid initial time')
  const used = new Set<string>()
  const active = new Set<string>()
  if (seed)
    for (const [tag, names] of Object.entries(seed)) {
      for (const [namespace, catalog] of Object.entries(names)) {
        registry.replace(tag, namespace, catalog)
        active.add(namespace)
      }
    }
  const loading = new Map<string, number>()
  function requiredNamespaces() {
    return new Set([...active, ...loading.keys()])
  }
  let transition: AbortController | undefined
  let closed = false

  function assertOpen() {
    if (closed) throw new Error('I18n instance disposed')
  }
  function supported(tag: string) {
    assertOpen()
    const canonical = canonicalLocale(tag)
    if (!chains.has(canonical)) throw new RangeError('Unsupported locale: ' + tag)
    return canonical
  }
  supported(initial)

  function getFormatter(tag = activeLocale()) {
    assertOpen()
    let formatter = formatters.get(tag)
    if (!formatter) {
      formatter = createFormatter(tag, {
        cache,
        get timeZone() {
          return zone()
        },
        ...(options.formats ? { formats: options.formats } : {}),
      })
      formatters.set(tag, formatter)
    }
    return formatter
  }
  function setTimeZone(next: string) {
    assertOpen()
    validateZone(next)
    zone(next)
  }
  function resolve(namespace: string, key: string) {
    assertOpen()
    const locale = activeLocale()
    const tried = chains.get(locale)!
    used.add(namespace)
    for (const tag of tried) {
      const catalog = registry.read(tag, namespace)
      if (catalog) {
        active.add(namespace)
        const message = catalog.messages[key]
        if (message !== undefined) return { tag, message }
      }
    }
    return { tag: locale, message: missing(options, { locale, namespace, key, tried }) }
  }
  function translate(namespace: string, key: string, values?: Values) {
    const { tag, message } = resolve(namespace, key)
    if (typeof message === 'string') return message
    if (isInline(message)) return interpolate(message, values, !!options.isolate)
    return renderMessage(message, values, getFormatter(tag), !!options.isolate).join('')
  }
  function rich(namespace: string, key: string, values?: RichValues<FictNode>): FictNode {
    const { tag, message } = resolve(namespace, key)
    if (typeof message === 'string') return message
    return renderMessage(
      message,
      values,
      getFormatter(tag),
      !!options.isolate,
      JSON.stringify([namespace, key]),
    )
  }

  function evict() {
    registry.evict(chains.get(untrack(activeLocale))!, active)
  }
  async function fetchCatalogs(
    tag: string,
    names: readonly string[],
    isActive: boolean,
    load: LoadOptions,
  ) {
    const signal = load.signal ?? new AbortController().signal
    const chain = chains.get(supported(tag))!
    const requested = new Set(isActive ? names : [])
    for (const name of requested) loading.set(name, (loading.get(name) ?? 0) + 1)
    try {
      const changes = await registry.prepare(chain, names, signal)
      signal.throwIfAborted()
      assertOpen()
      batch(() => {
        registry.commit(changes)
        if (isActive && untrack(activeLocale) === tag) for (const name of names) active.add(name)
        evict()
      })
    } finally {
      for (const name of requested) {
        const count = loading.get(name) ?? 0
        if (count <= 1) loading.delete(name)
        else loading.set(name, count - 1)
      }
    }
  }

  async function setLocale(tag: string, settings: SwitchOptions = {}): Promise<boolean> {
    const next = supported(tag)
    const external = settings.signal
    external?.throwIfAborted()
    const controller = new AbortController()
    const abort = () => controller.abort(external?.reason)
    external?.addEventListener('abort', abort, { once: true })
    const previous = transition
    transition = controller
    previous?.abort()
    try {
      pending(true)
      const required = settings.namespaces ? new Set(settings.namespaces) : requiredNamespaces()
      const chain = chains.get(next)!
      // A new component can become active while a language request is in flight.
      const changes = await registry.prepare(chain, [...required], controller.signal)
      for (;;) {
        if (transition !== controller) return false
        controller.signal.throwIfAborted()
        const extra = settings.namespaces
          ? []
          : [...requiredNamespaces()].filter((name) => !required.has(name))
        if (extra.length) {
          for (const name of extra) required.add(name)
          changes.push(...(await registry.prepare(chain, extra, controller.signal)))
          continue
        }
        batch(() => {
          registry.commit(changes)
          active.clear()
          if (next !== untrack(activeLocale) || settings.namespaces) used.clear()
          for (const name of required) active.add(name)
          activeLocale(next)
          transition = undefined
          pending(false)
          evict()
        })
        return true
      }
    } catch (error) {
      if (transition !== controller && controller.signal.aborted) return false
      throw error
    } finally {
      external?.removeEventListener('abort', abort)
      if (transition === controller) {
        transition = undefined
        pending(false)
      }
    }
  }

  const unsubscribe = options.subscribeCatalogs?.((changes) => {
    if (closed) return
    const staged = changes.map(({ locale, namespace, catalog }) => {
      if (!namespace || namespace.includes('\0')) throw new TypeError('Invalid namespace')
      return { locale: canonicalLocale(locale), namespace, catalog: normalizeCatalog(catalog) }
    })
    batch(() => {
      for (const { locale, namespace, catalog } of staged)
        registry.replace(locale, namespace, catalog)
      evict()
    })
  })

  return {
    locales,
    defaultNamespace,
    now,
    locale: () => activeLocale(),
    dir: () => directions.get(activeLocale())!,
    timeZone: () => zone(),
    pending: () => pending(),
    setTimeZone,
    isLocale: (value: string): value is Locale => locales.includes(value),
    parseLocale: (value: string) => matchLocale(value, locales),
    translate,
    rich,
    getLocaleChain: () => [...chains.get(activeLocale())!],
    has<N extends Namespace>(namespace: N, key: string): key is MessageKey<N> {
      assertOpen()
      used.add(namespace)
      for (const tag of chains.get(activeLocale())!) {
        const catalog = registry.read(tag, namespace)
        if (catalog) {
          active.add(namespace)
          if (catalog.messages[key] !== undefined) return true
        }
      }
      return false
    },
    getTranslator:
      (namespace = defaultNamespace) =>
      (key: string, values?: Values) =>
        translate(namespace, key, values),
    getFormatter: () => getFormatter(),
    load: (names: readonly string[], load: LoadOptions = {}) =>
      fetchCatalogs(untrack(activeLocale), [...names], true, load),
    preload: (tag: string, names: readonly string[], load: LoadOptions = {}) =>
      fetchCatalogs(tag, [...names], false, load),
    setLocale,
    isLoaded: (tag: string, namespace: string) => !!registry.read(canonicalLocale(tag), namespace),
    replaceCatalog: (tag: string, namespace: string, catalog: CatalogInput) =>
      registry.replace(tag, namespace, catalog),
    invalidate: (tag: string, namespace: string) => registry.replace(tag, namespace),
    getUsedNamespaces: () => [...used],
    exportCatalogs: (names: readonly string[] = [...used]) =>
      registry.snapshot(chains.get(untrack(activeLocale))!, names),
    dispose() {
      if (closed) return
      closed = true
      const current = transition
      transition = undefined
      current?.abort()
      registry.dispose()
      used.clear()
      active.clear()
      loading.clear()
      formatters.clear()
      if (!options.cache) cache.clear()
      pending(false)
      unsubscribe?.()
    },
  }
}
