import { isRecord, readCatalog } from './catalog.js'
import { createI18n, type I18nOptions } from './instance.js'
import { IntlCache } from './intl.js'
import { canonicalLocales, type Direction } from './locale.js'
import type { LoadedCatalogs } from './registry.js'

export interface I18nSnapshot {
  version: 1
  locale: string
  locales: readonly string[]
  direction: Direction
  chain: readonly string[]
  timeZone: string
  now: number
  defaultNamespace: string
  catalogs: LoadedCatalogs
  results: Readonly<Record<string, string>>
}

export interface ServerOptions extends Omit<I18nOptions, 'cache'> {
  /** Set false to rely exclusively on the platform's Intl implementations. */
  captureIntl?: boolean
  maxResults?: number
}

// Compact cache index, not a security boundary. Do not serialize raw dates,
// numeric inputs or lists solely to identify preformatted display strings.
function resultKey(value: string) {
  let a = 2166136261
  let b = 5381
  for (let i = 0; i < value.length; i++) {
    const x = value.charCodeAt(i)
    a = Math.imul(a ^ x, 16777619)
    b = Math.imul(b, 33) ^ x
  }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36)
}

export function createServerI18n(options: ServerOptions) {
  const max = options.maxResults ?? 1024
  if (!Number.isSafeInteger(max) || max < 0) throw new RangeError('Invalid Intl snapshot capacity')
  const outputs = new Map<string, { input: string; result: string }>()
  const cache = new IntlCache(
    64,
    options.captureIntl === false
      ? undefined
      : (input, format) => {
          const key = resultKey(input)
          const cached = outputs.get(key)
          if (cached) {
            if (cached.input !== input) throw new Error('Intl snapshot key collision')
            return cached.result
          }
          if (outputs.size >= max)
            throw new RangeError(
              'Intl snapshot capacity exceeded. Increase maxResults or disable captureIntl.',
            )
          const result = format()
          outputs.set(key, { input, result })
          return result
        },
  )
  const i18n = createI18n({ ...options, cache })
  const dispose = i18n.dispose
  function snapshot(namespaces?: readonly string[]): I18nSnapshot {
    return {
      version: 1,
      locale: i18n.locale(),
      locales: i18n.locales,
      direction: i18n.dir(),
      chain: i18n.getLocaleChain(),
      timeZone: i18n.timeZone(),
      now: i18n.now,
      defaultNamespace: i18n.defaultNamespace,
      catalogs: i18n.exportCatalogs(namespaces),
      results: Object.fromEntries([...outputs].map(([key, entry]) => [key, entry.result])),
    }
  }
  return Object.assign(i18n, {
    snapshot,
    dispose() {
      cache.disconnect()
      cache.clear()
      outputs.clear()
      dispose()
    },
  })
}

/** Safe as the text of a script[type="application/json"] element. */
export function serializeSnapshot(data: I18nSnapshot) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export function readSnapshot(value: unknown): I18nSnapshot {
  const data: unknown = typeof value === 'string' ? JSON.parse(value) : value
  if (
    !isRecord(data) ||
    data.version !== 1 ||
    typeof data.locale !== 'string' ||
    !Array.isArray(data.locales) ||
    (data.direction !== 'ltr' && data.direction !== 'rtl') ||
    !Array.isArray(data.chain) ||
    !isRecord(data.catalogs) ||
    typeof data.timeZone !== 'string' ||
    typeof data.now !== 'number' ||
    !Number.isFinite(data.now) ||
    typeof data.defaultNamespace !== 'string' ||
    !data.defaultNamespace ||
    !isRecord(data.results)
  )
    throw new TypeError('Invalid i18n snapshot')
  const locales = canonicalLocales(data.locales)
  const chain = canonicalLocales(data.chain)
  if (!locales.includes(data.locale) || chain[0] !== data.locale)
    throw new RangeError('Invalid snapshot locale')
  const catalogs: LoadedCatalogs = Object.create(null)
  for (const [locale, ns] of Object.entries(data.catalogs)) {
    if (!chain.includes(locale) || !isRecord(ns)) throw new TypeError('Invalid snapshot catalogs')
    const target = (catalogs[locale] = Object.create(null))
    for (const [name, catalog] of Object.entries(ns)) {
      if (!name || name.includes('\0')) throw new TypeError('Invalid snapshot namespace')
      target[name] = readCatalog(catalog)
    }
  }
  const results: Record<string, string> = Object.create(null)
  for (const [key, result] of Object.entries(data.results)) {
    if (!/^[a-z0-9]+-[a-z0-9]+$/.test(key) || typeof result !== 'string')
      throw new TypeError('Invalid snapshot result')
    results[key] = result
  }
  return {
    version: 1,
    locale: data.locale,
    locales,
    chain,
    direction: data.direction,
    timeZone: data.timeZone,
    now: data.now,
    defaultNamespace: data.defaultNamespace,
    catalogs,
    results,
  }
}

export type HydrationOptions = Omit<
  I18nOptions,
  'locale' | 'locales' | 'timeZone' | 'now' | 'initialChain' | 'cache' | 'defaultNamespace'
>

/** Pass the same formats, later-locale loaders and fallback policy as on the server. */
export function hydrateI18n(data: unknown, options: HydrationOptions = {}) {
  const state = readSnapshot(data)
  const results = state.results
  const cache = new IntlCache(64, (key, format) => results[resultKey(key)] ?? format())
  const i18n = createI18n({
    ...options,
    locale: state.locale,
    locales: state.locales,
    timeZone: state.timeZone,
    directions: { ...options.directions, [state.locale]: state.direction },
    now: state.now,
    defaultNamespace: state.defaultNamespace,
    initialChain: state.chain,
    cache,
  })
  for (const [locale, ns] of Object.entries(state.catalogs)) {
    for (const [name, catalog] of Object.entries(ns)) i18n.replaceCatalog(locale, name, catalog)
  }
  const dispose = i18n.dispose
  return Object.assign(i18n, {
    finishHydration: () => cache.disconnect(),
    dispose() {
      cache.disconnect()
      cache.clear()
      dispose()
    },
  })
}
