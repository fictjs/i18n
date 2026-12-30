import { createSignal } from '@fictjs/runtime/advanced'
import { canonicalLocale, directionOf } from './locale.js'
import { createDictionary } from './dictionary.js'
import type { Messages } from './catalog.js'
import type { Translator, Values } from './translator.js'

/** A local reactive dictionary for self-contained widgets with inline messages. */
export function useDictionary<
  const C extends Record<string, Messages>,
  const Initial extends Extract<keyof C, string>,
  const Base extends Extract<keyof C, string> = Initial,
>(options: { messages: C; locale: Initial; fallbackLocale?: Base; isolate?: boolean }) {
  type L = Extract<keyof C, string>
  const all = Object.keys(options.messages) as L[]
  const tables = new Map(
    all.map((tag) => {
      if (canonicalLocale(tag) !== tag) throw new RangeError('Use a canonical locale: ' + tag)
      return [tag, createDictionary(options.messages[tag]!, { isolate: !!options.isolate })]
    }),
  )
  const dirs = new Map(all.map((tag) => [tag, directionOf(tag)]))
  const fallback = options.fallbackLocale ? tables.get(options.fallbackLocale) : undefined
  if (!tables.has(options.locale) || (options.fallbackLocale !== undefined && !fallback))
    throw new RangeError('Unknown dictionary locale')
  const current = createSignal<L>(options.locale)
  const locale = () => current()
  const dir = () => dirs.get(current())!
  const t = (key: string, values?: Values) => {
    const table = tables.get(current())!
    const read = fallback && !table.has(key) ? fallback : table
    return (read as (key: string, values?: Values) => string)(key, values)
  }
  const has = (key: string) => tables.get(current())!.has(key) || !!fallback?.has(key)
  const setLocale = (locale: L) => {
    if (!tables.has(locale)) throw new RangeError('Unknown dictionary locale')
    current(locale)
  }
  return { locale, dir, locales: Object.freeze(all), t: t as Translator<C[Base]>, has, setLocale }
}
