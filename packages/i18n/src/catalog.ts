import type { NumberOptions } from './intl.js'

export interface Messages {
  readonly [key: string]: string | Messages
}
export type Cases = Readonly<Record<string, Message>>

/**
 * Wire format v1. Plain strings take no interpreter path. 0 only occurs as the
 * pound sign within a plural. The remaining non-literals start with a name.
 */
export type Part =
  | string
  | 0
  | readonly [argument: string]
  | readonly [argument: string, select: 1, cases: Cases]
  | readonly [argument: string, plural: 2 | 3, cases: Cases, offset?: number]
  | readonly [argument: string, number: 4, style?: string | NumberOptions]
  | readonly [argument: string, date: 5 | 6, style?: string | Intl.DateTimeFormatOptions]
  | readonly [tag: string, rich: 7, children: Message]

export type Message = string | readonly Part[]
export const CATALOG_FORMAT = 'fict-i18n/1' as const
export interface CompiledCatalog {
  readonly format: typeof CATALOG_FORMAT
  readonly messages: Readonly<Record<string, Message>>
}
export type CatalogInput = Messages | CompiledCatalog

/** Preserve string literals for argument inference in small inline catalogs. */
export function defineMessages<const T extends Messages>(messages: T): T {
  return messages
}

export function isRecord(input: unknown): input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const proto = Object.getPrototypeOf(input)
  return proto === null || proto === Object.prototype
}

export function flattenMessages(messages: Messages): Record<string, string> {
  const output: Record<string, string> = Object.create(null)
  function walk(node: unknown, prefix: string, depth: number) {
    if (depth > 64 || !isRecord(node)) throw new TypeError('Invalid message tree at ' + prefix)
    for (const [name, value] of Object.entries(node)) {
      const key = prefix + name
      if (!name || name.split('.').some((s) => !s.trim()))
        throw new TypeError('Empty message key at ' + key)
      if (typeof value === 'string') {
        if (Object.hasOwn(output, key)) throw new TypeError('Duplicate message key: ' + key)
        output[key] = value
      } else walk(value, key + '.', depth + 1)
    }
  }
  walk(messages, '', 0)
  return output
}

export type InlineParts = readonly (string | readonly [string])[]
export function parseInline(text: string, key: string): string | InlineParts {
  if (!text.includes('{') && !text.includes('}')) return text
  const parts: (string | readonly [string])[] = []
  let start = 0
  for (const match of text.matchAll(/\{\s*([\w.-]+)\s*\}/g)) {
    const index = match.index!
    if (index > start) parts.push(text.slice(start, index))
    parts.push([match[1]!])
    start = index + match[0].length
  }
  if (start < text.length) parts.push(text.slice(start))
  if (parts.some((p) => typeof p === 'string' && /[{}]/.test(p))) {
    throw new SyntaxError(
      'Invalid inline message ' + key + '. Compile ICU syntax with @fictjs/i18n-tools.',
    )
  }
  return parts
}

const checked = new WeakSet<CompiledCatalog>()

/** Copy and validate untrusted wire data once. Every branch lookup is own-key only. */
export function readCatalog(input: unknown): CompiledCatalog {
  if (!isRecord(input) || input.format !== CATALOG_FORMAT || !isRecord(input.messages))
    throw new TypeError('Unsupported catalog format')
  const source = input as unknown as CompiledCatalog
  if (checked.has(source)) return source
  let budget = 1_000_000
  function invalid(): never {
    throw new TypeError('Invalid compiled message')
  }
  function message(value: unknown, depth: number, inPlural: boolean): Message {
    if (--budget < 0 || depth > 64) invalid()
    if (typeof value === 'string') return value
    if (!Array.isArray(value)) return invalid()
    const parts: Part[] = []
    for (const node of value as unknown[]) {
      if (--budget < 0) invalid()
      if (typeof node === 'string' || (node === 0 && inPlural)) {
        parts.push(node)
        continue
      }
      if (!Array.isArray(node) || typeof node[0] !== 'string' || !node[0]) return invalid()
      const [name, kind, arg, offset] = node as unknown[]
      const id = name as string
      if (node.length === 1) parts.push(Object.freeze([id] as const))
      else if (kind === 7 && node.length === 3) {
        parts.push(Object.freeze([id, 7, message(arg, depth + 1, inPlural)] as const))
      } else if (kind === 1 || kind === 2 || kind === 3) {
        if (!isRecord(arg) || !Object.hasOwn(arg, 'other')) return invalid()
        const cases: Record<string, Message> = Object.create(null)
        for (const [key, branch] of Object.entries(arg)) {
          if (!key || (kind !== 1 && !/^(=-?\d+|zero|one|two|few|many|other)$/.test(key))) invalid()
          cases[key] = message(branch, depth + 1, kind !== 1 || inPlural)
        }
        Object.freeze(cases)
        if (node.length === 3) parts.push(Object.freeze([id, kind, cases] as const) as Part)
        else if (
          kind !== 1 &&
          node.length === 4 &&
          typeof offset === 'number' &&
          Number.isSafeInteger(offset) &&
          offset >= 0
        )
          parts.push(Object.freeze([id, kind, cases, offset] as const))
        else invalid()
      } else if (kind === 4 || kind === 5 || kind === 6) {
        if (node.length === 2) parts.push(Object.freeze([id, kind] as const))
        else if (
          node.length === 3 &&
          ((typeof arg === 'string' && !!arg) ||
            (isRecord(arg) &&
              (!Object.hasOwn(arg, 'scale') || (kind === 4 && Number.isFinite(arg.scale))) &&
              Object.values(arg).every(
                (x) => typeof x === 'string' || typeof x === 'boolean' || Number.isFinite(x),
              )))
        ) {
          const style = typeof arg === 'string' ? arg : Object.freeze({ ...arg })
          parts.push(Object.freeze([id, kind, style] as const) as Part)
        } else invalid()
      } else invalid()
    }
    return Object.freeze(parts)
  }
  const messages: Record<string, Message> = Object.create(null)
  for (const [key, value] of Object.entries(input.messages)) {
    if (!key) invalid()
    try {
      messages[key] = message(value, 0, false)
    } catch (error) {
      throw new TypeError('Invalid compiled message: ' + key, { cause: error })
    }
  }
  const catalog = Object.freeze({ format: CATALOG_FORMAT, messages: Object.freeze(messages) })
  checked.add(catalog)
  return catalog
}

export function normalizeCatalog(input: CatalogInput): CompiledCatalog {
  if (
    isRecord(input) &&
    typeof input.format === 'string' &&
    input.format.startsWith('fict-i18n/') &&
    Object.hasOwn(input, 'messages')
  )
    return readCatalog(input)
  const messages: Record<string, Message> = Object.create(null)
  for (const [key, value] of Object.entries(flattenMessages(input as Messages)))
    messages[key] = parseInline(value, key)
  return readCatalog({ format: CATALOG_FORMAT, messages })
}
