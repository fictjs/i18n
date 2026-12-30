import {
  flattenMessages,
  parseInline,
  type Messages,
  type InlineParts,
  type Part,
} from './catalog.js'
import type { Translator, Values } from './translator.js'

export function scalar(value: unknown, name: string, isolate: boolean) {
  if (
    typeof value !== 'string' &&
    typeof value !== 'number' &&
    typeof value !== 'bigint' &&
    typeof value !== 'boolean'
  )
    throw new TypeError('Expected a scalar for ' + name)
  return isolate && typeof value === 'string' ? '\u2068' + value + '\u2069' : String(value)
}

export function isInline(parts: readonly Part[]): parts is InlineParts {
  for (const part of parts)
    if (typeof part !== 'string' && (part === 0 || part.length !== 1)) return false
  return true
}

export function interpolate(message: InlineParts, values: Values | undefined, isolate: boolean) {
  let text = ''
  for (const part of message) {
    if (typeof part === 'string') text += part
    else {
      const name = part[0]
      if (!values || !Object.hasOwn(values, name))
        throw new TypeError('Missing translation value: ' + name)
      text += scalar(values[name], name, isolate)
    }
  }
  return text
}

export type Dictionary<C extends Messages> = Translator<C> & { has(key: string): boolean }

/** Text and simple placeholders only. No Intl, framework state or ICU interpreter. */
export function createDictionary<const C extends Messages>(
  messages: C,
  options: { isolate?: boolean } = {},
): Dictionary<C> {
  const entries: Record<string, string | InlineParts> = Object.create(null)
  for (const [key, text] of Object.entries(flattenMessages(messages)))
    entries[key] = parseInline(text, key)
  function t(key: string, values?: Values) {
    const entry = entries[key]
    return entry === undefined
      ? key
      : typeof entry === 'string'
        ? entry
        : interpolate(entry, values, !!options.isolate)
  }
  return Object.assign(t, { has: (key: string) => Object.hasOwn(entries, key) }) as Dictionary<C>
}
