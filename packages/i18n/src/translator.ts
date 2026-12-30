import { isInline, interpolate, scalar } from './dictionary.js'
import { normalizeCatalog, type Message, type Messages, type CatalogInput } from './catalog.js'
import { createMessageFormatter, type MessageFormatter, type FormatterOptions } from './intl.js'
import { canonicalLocale } from './locale.js'

export type Argument = string | number | bigint | boolean | Date
export type Values = Readonly<Record<string, Argument>>
export interface Slot {
  readonly name: string
  readonly key: string
}
export type RichHandler<Node> = (children: (Node | string)[], slot: Slot) => Node
export type RichValues<Node> = Readonly<Record<string, Argument | RichHandler<Node>>>
export interface MissingKey {
  locale: string
  namespace: string
  key: string
  tried: readonly string[]
}
export interface TranslationOptions extends FormatterOptions {
  onMissingKey?: (details: MissingKey) => string | void
  /** Isolate simple interpolated strings in bidirectional text. */
  isolate?: boolean
}

export function missing(options: TranslationOptions, info: MissingKey): string {
  const replacement = options.onMissingKey?.(info)
  return typeof replacement === 'string' ? replacement : info.key
}

function numeric(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new TypeError('Expected a finite number for ' + name)
  return value
}

const ordinal = Object.freeze({ type: 'ordinal' } as const)

export function renderMessage<Node>(
  input: Message,
  values: RichValues<Node> | undefined,
  format: MessageFormatter,
  isolate: boolean,
  richIdentity?: string,
): (Node | string)[] {
  let occurrences: Map<string, number> | undefined
  function render(message: Message, pound?: number): (Node | string)[] {
    if (typeof message === 'string') return [message]
    const out: (Node | string)[] = []
    for (const part of message) {
      if (typeof part === 'string') {
        out.push(part)
        continue
      }
      if (part === 0) {
        out.push(format.number(pound!))
        continue
      }
      const [name, kind] = part
      if (!values || !Object.hasOwn(values, name))
        throw new TypeError('Missing translation value: ' + name)
      const value = values[name]
      if (kind === undefined) {
        out.push(scalar(value, name, isolate))
      } else if (kind === 1) {
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
          throw new TypeError('Invalid selector for ' + name)
        const key = String(value)
        const cases = part[2]
        append(render(Object.hasOwn(cases, key) ? cases[key]! : cases.other!, pound))
      } else if (kind === 2 || kind === 3) {
        const count = numeric(value, name)
        const cases = part[2]
        const n = count - (part[3] ?? 0)
        const exact = '=' + count
        const key = Object.hasOwn(cases, exact)
          ? exact
          : format.plural(n, kind === 2 ? undefined : ordinal)
        append(render(Object.hasOwn(cases, key) ? cases[key]! : cases.other!, n))
      } else if (kind === 4) {
        out.push(format.number(typeof value === 'bigint' ? value : numeric(value, name), part[2]))
      } else if (kind === 5 || kind === 6) {
        out.push(
          format.dateTime(
            value instanceof Date ? value : numeric(value, name),
            part[2] ?? (kind === 6 ? 'medium' : undefined),
            kind === 5 ? 'date' : 'time',
          ),
        )
      } else if (kind === 7) {
        if (!richIdentity || typeof value !== 'function')
          throw new TypeError('Expected a rich text handler for ' + name)
        occurrences ??= new Map()
        const index = occurrences.get(name) ?? 0
        occurrences.set(name, index + 1)
        out.push(
          value(render(part[2], pound), { name, key: richIdentity + '#' + name + ':' + index }),
        )
      }
    }
    function append(children: (Node | string)[]) {
      for (const child of children) out.push(child)
    }
    return out
  }
  return render(input)
}

type StringKey<T> = Extract<keyof T, string>
type Paths<T> = string extends keyof T
  ? string
  : {
      [K in StringKey<T>]: T[K] extends string ? K : `${K}.${Paths<T[K]> & string}`
    }[StringKey<T>]
type Text<T, K> = K extends keyof T
  ? T[K]
  : K extends `${infer Head}.${infer Tail}`
    ? Head extends keyof T
      ? Text<T[Head], Tail>
      : never
    : never
type Trim<S> = S extends ` ${infer V}` | `${infer V} ` ? Trim<V> : S
type Names<S> = S extends `${string}{${infer A}}${infer R}` ? Trim<A> | Names<R> : never
type Params<S> = string extends S
  ? [values?: Values]
  : [Names<S>] extends [never]
    ? []
    : [values: Record<Names<S>, Exclude<Argument, Date>>]

export type Translator<C extends CatalogInput> = C extends Messages
  ? <K extends Paths<C>>(key: K, ...args: Params<Text<C, K>>) => string
  : (key: string, values?: Values) => string

export interface TranslatorOptions<C extends CatalogInput> extends TranslationOptions {
  locale: string
  namespace?: string
  messages: C
}

/** A DOM-free translator for validation, email, workers and server code. */
export function createTranslator<const C extends CatalogInput>(
  options: TranslatorOptions<C>,
): Translator<C> {
  const catalog = normalizeCatalog(options.messages)
  const locale = canonicalLocale(options.locale)
  const formatter = createMessageFormatter(locale, options)
  return ((key: string, values?: Values) => {
    const msg = catalog.messages[key]
    if (msg === undefined)
      return missing(options, {
        locale,
        namespace: options.namespace ?? 'common',
        key,
        tried: [locale],
      })
    if (typeof msg === 'string') return msg
    if (isInline(msg)) return interpolate(msg, values, !!options.isolate)
    return renderMessage(msg, values, formatter, !!options.isolate).join('')
  }) as Translator<C>
}

export function createRichTranslator<Node>(options: TranslatorOptions<CatalogInput>) {
  const catalog = normalizeCatalog(options.messages)
  const locale = canonicalLocale(options.locale)
  const namespace = options.namespace ?? 'common'
  const formatter = createMessageFormatter(locale, options)
  return (key: string, values?: RichValues<Node>): (Node | string)[] => {
    const msg = catalog.messages[key]
    if (msg === undefined) return [missing(options, { locale, namespace, key, tried: [locale] })]
    return renderMessage(
      msg,
      values,
      formatter,
      !!options.isolate,
      JSON.stringify([namespace, key]),
    )
  }
}
