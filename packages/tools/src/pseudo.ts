import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'

export type PseudoLocale = 'en-XA' | 'ar-XB'
export function isPseudoLocale(locale: string): locale is PseudoLocale {
  return locale === 'en-XA' || locale === 'ar-XB'
}

function expand(value: string) {
  return value.replace(/[a-z]/gi, (c) => {
    const lower = c.toLowerCase()
    const accent = 'åƀçđëƒğħïĵķłɱñöþɋřšŧüṽŵẋýž'[lower.charCodeAt(0) - 97]!
    const result = c === lower ? accent : accent.toUpperCase()
    return 'aeiou'.includes(lower) ? result + result : result
  })
}

export function pseudoLocalize(
  text: string,
  locale: PseudoLocale = 'en-XA',
  ignoreTag = false,
): string {
  if (!isPseudoLocale(locale)) throw new RangeError('Unknown pseudo-locale: ' + locale)
  if (!text) return text
  // Edit source ranges instead of reprinting ICU. This preserves quoting and skeleton syntax.
  const ranges: [number, number][] = []
  function collect(nodes: MessageFormatElement[]) {
    for (const part of nodes) {
      if (part.type === TYPE.literal)
        ranges.push([part.location!.start.offset, part.location!.end.offset])
      else if (part.type === TYPE.tag) collect(part.children)
      else if (part.type === TYPE.select || part.type === TYPE.plural)
        for (const branch of Object.values(part.options)) collect(branch.value)
    }
  }
  collect(parse(text, { captureLocation: true, ignoreTag }))
  let result = '',
    start = 0
  for (const [from, to] of ranges.sort((a, b) => a[0] - b[0])) {
    const literal = text.slice(from, to)
    const changed =
      locale === 'en-XA'
        ? expand(literal)
        : literal.replace(/[a-z]+/gi, (word) => 'ـ' + [...word].reverse().join('') + 'ـ')
    result += text.slice(start, from) + changed
    start = to
  }
  result += text.slice(start)
  return locale === 'en-XA' ? '［' + result + '］' : '\u2067' + result + '\u2069'
}
