import { canonicalLocale } from './locale.js'

export type NumberOptions = Intl.NumberFormatOptions & { scale?: number }
export interface Formats {
  number?: Readonly<Record<string, NumberOptions>>
  date?: Readonly<Record<string, Intl.DateTimeFormatOptions>>
  time?: Readonly<Record<string, Intl.DateTimeFormatOptions>>
  dateTime?: Readonly<Record<string, Intl.DateTimeFormatOptions>>
}

export interface FormatterOptions {
  timeZone?: string
  formats?: Formats
  cache?: IntlCache
}

type IntlTypes = {
  number: Intl.NumberFormat
  date: Intl.DateTimeFormat
  plural: Intl.PluralRules
  relative: Intl.RelativeTimeFormat
  list: Intl.ListFormat
  display: Intl.DisplayNames
  compare: Intl.Collator
}

export type FormatBridge = (key: string, format: () => string) => string

/** Each cache is owned by one instance. Only the optional SSR bridge sees input values. */
export class IntlCache {
  private readonly keys = new WeakMap<object, string>()
  private optionsKey(options: object) {
    const cached = this.keys.get(options)
    if (cached !== undefined) return cached
    const fields = Object.keys(options).sort()
    const value = JSON.stringify(options, fields)
    // Compiled skeletons are frozen data. Keep user-defined mutable options live.
    if (
      Object.isFrozen(options) &&
      fields.every((key) => 'value' in Object.getOwnPropertyDescriptor(options, key)!)
    )
      this.keys.set(options, value)
    return value
  }
  private readonly entries = new Map<string, IntlTypes[keyof IntlTypes]>()
  constructor(
    readonly capacity = 64,
    private bridge: FormatBridge | undefined = undefined,
  ) {
    if (!Number.isSafeInteger(capacity) || capacity < 1)
      throw new RangeError('Invalid Intl cache capacity')
  }

  /** Release the transient hydration cache after the initial DOM has been claimed. */
  disconnect() {
    this.bridge = undefined
  }

  get size() {
    return this.entries.size
  }
  clear() {
    this.entries.clear()
  }

  run<K extends keyof IntlTypes, R extends string | number | undefined>(
    kind: K,
    locale: string,
    options: object | undefined,
    input: unknown,
    factory: () => IntlTypes[K],
    format: (value: IntlTypes[K]) => R,
  ): R {
    const key = kind + ':' + locale + ':' + (options ? this.optionsKey(options) : '')
    const execute = () => {
      let formatter = this.entries.get(key) as IntlTypes[K] | undefined
      if (formatter) this.entries.delete(key)
      else {
        formatter = factory()
        if (this.entries.size >= this.capacity)
          this.entries.delete(this.entries.keys().next().value!)
      }
      this.entries.set(key, formatter)
      return format(formatter)
    }
    if (this.bridge && kind !== 'compare') {
      const serialized = JSON.stringify([key, input], (_, v) =>
        typeof v === 'bigint'
          ? v + 'n'
          : typeof v === 'number' && (Object.is(v, -0) || !Number.isFinite(v))
            ? Object.is(v, -0)
              ? '-0'
              : String(v)
            : v,
      )
      return this.bridge(serialized, () => execute() as string) as R
    }
    return execute()
  }
}

const presets: Formats = {
  number: { integer: { maximumFractionDigits: 0 }, percent: { style: 'percent' } },
  date: {
    short: { month: 'numeric', day: 'numeric', year: '2-digit' },
    medium: { month: 'short', day: 'numeric', year: 'numeric' },
    long: { month: 'long', day: 'numeric', year: 'numeric' },
    full: { month: 'long', day: 'numeric', year: 'numeric', weekday: 'long' },
  },
  time: {
    short: { hour: 'numeric', minute: 'numeric' },
    medium: { hour: 'numeric', minute: 'numeric', second: 'numeric' },
    long: { hour: 'numeric', minute: 'numeric', second: 'numeric', timeZoneName: 'short' },
    full: { hour: 'numeric', minute: 'numeric', second: 'numeric', timeZoneName: 'short' },
  },
}

function named<T extends object>(name: string, group: keyof Formats, formats?: Formats): T {
  for (const table of [formats?.[group], presets[group]]) {
    if (table && Object.hasOwn(table, name)) return table[name] as T
  }
  throw new RangeError('Unknown ' + group + ' format: ' + name)
}

export function createMessageFormatter(
  tag: string,
  options: FormatterOptions = {},
  cache = options.cache ?? new IntlCache(),
) {
  const locale = canonicalLocale(tag)
  const formats = options.formats

  function number(input: number | bigint, style?: NumberOptions | string) {
    const opts = typeof style === 'string' ? named<NumberOptions>(style, 'number', formats) : style
    const scale = opts?.scale
    const value =
      scale === undefined
        ? input
        : typeof input === 'bigint'
          ? input * BigInt(scale)
          : input * scale
    return cache.run(
      'number',
      locale,
      opts,
      input,
      () => new Intl.NumberFormat(locale, opts),
      (f) => f.format(value),
    )
  }
  function dateTime(
    input: Date | number,
    style?: Intl.DateTimeFormatOptions | string,
    group: 'date' | 'time' | 'dateTime' = 'dateTime',
  ) {
    const resolved =
      typeof style === 'string' ? named<Intl.DateTimeFormatOptions>(style, group, formats) : style
    const opts = { ...resolved, timeZone: resolved?.timeZone ?? options.timeZone ?? 'UTC' }
    const stamp = typeof input === 'number' ? input : input.getTime()
    return cache.run(
      'date',
      locale,
      opts,
      stamp,
      () => new Intl.DateTimeFormat(locale, opts),
      (f) => f.format(stamp),
    )
  }
  function plural(value: number, opts?: Intl.PluralRulesOptions) {
    return cache.run(
      'plural',
      locale,
      opts,
      value,
      () => new Intl.PluralRules(locale, opts),
      (f) => f.select(value),
    )
  }
  return { number, dateTime, plural }
}

export type MessageFormatter = ReturnType<typeof createMessageFormatter>
