import {
  canonicalLocale,
  canonicalLocales,
  directionOf,
  matchLocale,
  type Direction,
} from './locale.js'

export interface RoutingOptions<L extends string = string> {
  locales: readonly L[]
  defaultLocale: L
  prefix?: 'always' | 'as-needed' | 'never'
  cookie?: string | false
  directions?: Readonly<Record<string, Direction>>
}

function rangeApplies(range: string, tag: string) {
  return range === '*' || tag === range || tag.startsWith(range + '-')
}

/** Preference ordering follows q-values, preserving order across ties. */
export function negotiateLocale<L extends string>(
  header: string | null | undefined,
  locales: readonly L[],
): L | undefined {
  const ranges: { range: string; quality: number }[] = []
  for (const item of (header ?? '').split(',').slice(0, 100)) {
    const match =
      /^\s*(\*|[a-z\d-]+)\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(item)
    if (!match) continue
    try {
      ranges.push({
        range: match[1] === '*' ? '*' : canonicalLocale(match[1]!),
        quality: Number(match[2] ?? 1),
      })
    } catch {
      /* Ignore unsupported ranges from request headers. */
    }
  }
  const excluded = ranges.filter((entry) => entry.quality === 0)
  for (const { range, quality } of ranges.sort((a, b) => b.quality - a.quality)) {
    if (!quality) continue
    const eligible = locales.filter(
      (tag) =>
        !excluded.some(
          ({ range: blocked }) =>
            rangeApplies(blocked, tag) &&
            !(
              range !== '*' &&
              rangeApplies(range, tag) &&
              (blocked === '*' || range.length > blocked.length)
            ),
        ),
    )
    if (range === '*') return eligible[0]
    const selected = matchLocale(range, eligible)
    if (selected) return selected
  }
  return undefined
}

function readCookie(cookies: string | null, name: string) {
  for (const pair of cookies?.split(';') ?? []) {
    const idx = pair.indexOf('=')
    if (idx < 0 || pair.slice(0, idx).trim() !== name) continue
    try {
      return decodeURIComponent(pair.slice(idx + 1).trim())
    } catch {
      return undefined
    }
  }
  return undefined
}

export function defineRouting<const L extends string>(options: RoutingOptions<L>) {
  const locales = canonicalLocales(options.locales)
  if (
    !locales.includes(options.defaultLocale) ||
    locales.some((tag, i) => tag !== options.locales[i])
  )
    throw new RangeError('Use canonical locales and a supported defaultLocale')
  const prefix = options.prefix ?? 'always'
  const cookie = options.cookie ?? 'locale'

  function split(path: string) {
    if (!path.startsWith('/') || /^\/\/|\\|\p{Cc}/u.test(path))
      throw new TypeError('Expected a local absolute path')
    const end = path.search(/[?#]/)
    const pathname = end < 0 ? path : path.slice(0, end)
    const suffix = end < 0 ? '' : path.slice(end)
    const candidate = pathname.split('/')[1]!
    const locale =
      prefix === 'never'
        ? undefined
        : (locales.find((x) => x.toLowerCase() === candidate.toLowerCase()) as L | undefined)
    const rest = locale ? pathname.slice(candidate.length + 1) || '/' : pathname
    if (rest.startsWith('//')) throw new TypeError('Invalid localized path')
    return { locale, pathname: rest, suffix }
  }

  function href(path: string, locale: L) {
    if (!locales.includes(locale)) throw new RangeError('Unsupported locale: ' + locale)
    const { pathname, suffix } = split(path)
    if (prefix === 'never' || (prefix === 'as-needed' && locale === options.defaultLocale))
      return pathname + suffix
    return '/' + locale + (pathname === '/' ? '' : pathname) + suffix
  }

  function resolve(request: Request, preference?: string) {
    const { locale: fromPath } = split(new URL(request.url).pathname)
    const saved = cookie === false ? undefined : readCookie(request.headers.get('cookie'), cookie)
    return (
      fromPath ??
      (preference ? matchLocale(preference, options.locales) : undefined) ??
      (saved ? matchLocale(saved, options.locales) : undefined) ??
      negotiateLocale(request.headers.get('accept-language'), options.locales) ??
      options.defaultLocale
    )
  }

  function attributes(locale: L) {
    if (!locales.includes(locale)) throw new RangeError('Unsupported locale: ' + locale)
    return { lang: locale, dir: options.directions?.[locale] ?? directionOf(locale) }
  }

  function alternates(path: string) {
    if (prefix === 'never') return []
    return [
      ...options.locales.map((locale) => ({ hreflang: locale, href: href(path, locale) })),
      { hreflang: 'x-default', href: href(path, options.defaultLocale) },
    ]
  }
  return { locales: options.locales, split, href, resolve, attributes, alternates }
}

export function resolveLocale<const L extends string>(
  request: Request,
  options: RoutingOptions<L>,
  preference?: string,
): L {
  return defineRouting(options).resolve(request, preference)
}
