import { canonicalLocale } from './locale.js'
import {
  createMessageFormatter,
  IntlCache,
  type FormatterOptions,
  type NumberOptions,
} from './intl.js'
export { IntlCache, type Formats, type FormatterOptions, type NumberOptions } from './intl.js'

/** The default time zone is UTC on both the server and the client. */
export function createFormatter(tag: string, options: FormatterOptions = {}) {
  const locale = canonicalLocale(tag)
  const cache = options.cache ?? new IntlCache()
  const basic = createMessageFormatter(locale, { ...options, cache })
  return {
    ...basic,
    currency: (value: number | bigint, currency: string, opts?: NumberOptions) =>
      basic.number(value, { ...opts, style: 'currency', currency }),
    percent: (value: number, opts?: NumberOptions) =>
      basic.number(value, { ...opts, style: 'percent' }),
    relativeTime(
      value: number,
      unit: Intl.RelativeTimeFormatUnit,
      opts?: Intl.RelativeTimeFormatOptions,
    ) {
      return cache.run(
        'relative',
        locale,
        opts,
        [value, unit],
        () => new Intl.RelativeTimeFormat(locale, opts),
        (f) => f.format(value, unit),
      )
    },
    list(values: Iterable<string>, opts?: Intl.ListFormatOptions) {
      const list = Array.from(values)
      return cache.run(
        'list',
        locale,
        opts,
        list,
        () => new Intl.ListFormat(locale, opts),
        (f) => f.format(list),
      )
    },
    displayName(value: string, opts: Intl.DisplayNamesOptions) {
      return cache.run(
        'display',
        locale,
        opts,
        value,
        () => new Intl.DisplayNames(locale, opts),
        (f) => f.of(value) ?? value,
      )
    },
    compare(a: string, b: string, opts?: Intl.CollatorOptions) {
      return cache.run(
        'compare',
        locale,
        opts,
        undefined,
        () => new Intl.Collator(locale, opts),
        (f) => f.compare(a, b),
      )
    },
  }
}
export type Formatter = ReturnType<typeof createFormatter>
export { useNow, useFormatter } from './format-hooks.js'
