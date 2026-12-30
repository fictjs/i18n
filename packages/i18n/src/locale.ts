export type Direction = 'ltr' | 'rtl'
type Targets = string | readonly string[]
export type Fallback = false | Targets | Readonly<Record<string, Targets>>

export function canonicalLocale(tag: string): string {
  if (typeof tag !== 'string' || !tag) throw new RangeError('Expected a BCP 47 locale')
  return Intl.getCanonicalLocales(tag)[0]!
}

export function isLocale<const L extends string>(value: string, locales: readonly L[]): value is L {
  return (locales as readonly string[]).includes(value)
}

// Scripts are a more useful predictor than languages (compare pa-IN and pa-PK).
const rtl = new Set(
  'Adlm Arab Aran Armi Avst Chrs Cprt Elym Gara Hatr Hebr Hung Khar Lydi Mand Mani Mend Merc Mero Narb Nbat Nkoo Orkh Ougr Palm Phli Phlp Phnx Prti Rohg Samr Sarb Sogd Sogo Syrc Thaa Yezi'.split(
    ' ',
  ),
)

export function directionOf(tag: string): Direction {
  const locale = new Intl.Locale(tag)
  return rtl.has(locale.script ?? locale.maximize().script ?? '') ? 'rtl' : 'ltr'
}

export function canonicalLocales(tags: readonly string[]): string[] {
  const result = tags.map(canonicalLocale)
  if (!result.length || new Set(result).size !== result.length) {
    throw new RangeError('Supported locales must be nonempty and unique after canonicalization')
  }
  return result
}

function parents(tag: string): string[] {
  const locale = new Intl.Locale(tag)
  const { language, script, region } = locale
  const likely = locale.maximize()
  const names = new Set([tag, locale.baseName])
  if (script || region) {
    names.add([language, script, region].filter(Boolean).join('-'))
    if (likely.script) {
      if (region) names.add(language + '-' + likely.script + '-' + region)
      names.add(language + '-' + likely.script)
      if (region && new Intl.Locale(language + '-' + region).maximize().script === likely.script)
        names.add(language + '-' + region)
    }
  }
  // Implicit fallback must not change the script, e.g. zh-HK to zh (Hans).
  if (new Intl.Locale(language).maximize().script === likely.script) names.add(language)
  return [...names]
}

export function matchLocale<const L extends string>(
  tag: string,
  supported: readonly L[],
): L | undefined {
  let candidates: string[]
  try {
    candidates = parents(canonicalLocale(tag))
  } catch {
    return undefined
  }
  const exact = new Map(supported.map((s) => [canonicalLocale(s), s]))
  for (const name of candidates) {
    const match = exact.get(name)
    if (match) return match
  }
  const target = new Intl.Locale(candidates[0]!).maximize()
  let first: L | undefined
  for (const item of supported) {
    const candidate = new Intl.Locale(item).maximize()
    if (target.language !== candidate.language || target.script !== candidate.script) continue
    if (target.region === candidate.region) return item
    first ??= item
  }
  return first
}

function targets(input: Targets): string[] {
  return (typeof input === 'string' ? [input] : input).map(canonicalLocale)
}

/** Validate explicit edges once. An explicit rule replaces the implicit parents of its source. */
export function createFallbackResolver(fallback?: Fallback) {
  const rules = new Map<string, string[]>()
  let defaults: string[] = []
  if (typeof fallback === 'string' || Array.isArray(fallback)) defaults = targets(fallback)
  else if (fallback) {
    for (const [name, to] of Object.entries(fallback)) {
      if (name === 'default') {
        defaults = targets(to)
        continue
      }
      const key = canonicalLocale(name)
      if (rules.has(key)) throw new RangeError('Duplicate locale fallback for ' + key)
      rules.set(key, targets(to))
    }
  }
  const done = new Set<string>()
  function check(locale: string, stack: Set<string>) {
    if (stack.has(locale))
      throw new RangeError('Circular locale fallback: ' + [...stack, locale].join(' → '))
    if (done.has(locale)) return
    stack.add(locale)
    for (const other of rules.get(locale) ?? []) check(other, stack)
    stack.delete(locale)
    done.add(locale)
  }
  for (const name of rules.keys()) check(name, new Set())
  return (tag: string): readonly string[] => {
    const seen = new Set<string>()
    function add(locale: string) {
      if (seen.has(locale)) return
      seen.add(locale)
      const direct = rules.get(locale)
      if (direct) {
        for (const next of direct) add(next)
      } else if (fallback !== false) {
        for (const parent of parents(locale).slice(1)) {
          if (rules.has(parent)) add(parent)
          else seen.add(parent)
        }
      }
    }
    add(canonicalLocale(tag))
    for (const name of defaults) add(name)
    return [...seen]
  }
}

export function fallbackChain(tag: string, fallback?: Fallback): readonly string[] {
  return createFallbackResolver(fallback)(tag)
}
