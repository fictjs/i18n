import { expect, it } from 'vitest'
import { IntlMessageFormat } from 'intl-messageformat'
import { analyzeMessage, compileCatalog, compileMessage } from '../packages/tools/src/index'
import { createTranslator, createRichTranslator, type Values } from '../packages/i18n/src/core'

it('compiles constants and ICU into a compact serializable catalog', () => {
  expect(compileMessage('Welcome')).toBe('Welcome')
  expect(compileMessage('')).toBe('')
  expect(compileMessage('Hello {name}!')).toEqual(['Hello ', ['name'], '!'])
  expect(compileMessage('{count, plural, one {one} other {# items}}')).toEqual([
    ['count', 2, { one: 'one', other: [0, ' items'] }],
  ])
  const info = analyzeMessage(
    '{name}: {n, plural, one {<link>{price, number, money}</link>} other {{when, date}}}',
  )
  expect(info.args).toEqual({
    name: 'string',
    n: 'number',
    link: 'tag',
    price: 'number',
    when: 'date',
  })
  expect(info.styles).toEqual([{ group: 'number', name: 'money' }])
  expect(analyzeMessage('{count} {count, number}').args).toEqual({ count: 'number' })
})

it('rejects invalid grammar, missing other, unknown plural categories and argument conflicts', () => {
  for (const msg of [
    '{unclosed',
    '{n, plural, one {#}}',
    '{a, select, x {X}}',
    '{n, plural, typo {1} other {#}}',
    '{n, plural, 2foo {1} other {#}}',
    '<link>',
    '<a href="url">x</a>',
    '{x,number} {x,date}',
  ]) {
    expect(() => compileCatalog({ nested: { bad: msg } })).toThrow(/nested.bad/)
  }
})

it('evaluates nested tags, pound, ordinals, custom formats and escaping', () => {
  const messages = compileCatalog({
    terms: '{n, plural, one {<b>One</b>} other {<b><link># items</link></b>}}',
    price: '{total, number, money}',
    position: '{place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
    quote: "It''s '{'ok'}' {name}",
  })
  const opts = {
    messages,
    locale: 'en',
    formats: { number: { money: { style: 'currency' as const, currency: 'USD' } } },
  }
  const rich = createRichTranslator<string>(opts)
  expect(
    rich('terms', {
      n: 3,
      b: (x) => '**' + x.join('') + '**',
      link: (x) => '[' + x.join('') + ']',
    }).join(''),
  ).toBe('**[3 items]**')
  const t = createTranslator(opts)
  expect(t('position', { place: 23 })).toBe('23rd')
  expect(t('price', { total: 8 })).toBe('$8.00')
  expect(t('quote', { name: 'A' })).toBe("It's {ok} A")
})

const cases: [string, Values[]][] = [
  [
    '{n, plural, =0 {none} zero {zero} one {# one} two {# two} few {# few} many {# many} other {# other}}',
    [0, 1, 2, 3, 5, 11, 13, 21, 101, 1.5, -2].map((n) => ({ n })),
  ],
  [
    '{n, plural, offset:1 =1 {you} one {you plus one} other {you plus #}}',
    [1, 2, 3, 6, 1000].map((n) => ({ n })),
  ],
  [
    '{n, selectordinal, one {1} two {2} few {3} other {#th}}',
    [1, 2, 3, 4, 11, 12, 13, 14, 22, 33].map((n) => ({ n })),
  ],
  [
    '{x, select, a {{n, plural, one {one} other {# things}}} other {{x}}}',
    [
      { x: 'a', n: 12 },
      { x: '__proto__', n: 2 },
    ],
  ],
  [
    '{n, number, ::currency/USD} + {n, number, percent} + {n, number, integer}',
    [{ n: 4.5 }, { n: 0 }],
  ],
  ['{n, number, ::percent scale/100}', [{ n: 0.132 }]],
  ['{x, date, long} {x, time, medium} {x, date, ::yyyyMMdd}', [{ x: Date.UTC(2001, 1, 24, 13) }]],
  ["A '{'test'}' and '' {name}!", [{ name: 'test' }]],
]
it.each(['en', 'zh-CN', 'ja', 'ar-EG', 'fr', 'pl', 'ru', 'hi', 'tr', 'pt-BR'])(
  'matches FormatJS after JSON transport in %s',
  (locale) => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    for (const [text, values] of cases) {
      const messages = JSON.parse(
        JSON.stringify(compileCatalog({ text }, { locale })),
      ) as ReturnType<typeof compileCatalog>
      const t = createTranslator({ messages, locale, timeZone })
      const reference = new IntlMessageFormat(text, locale)
      for (const value of values)
        expect(t('text', value), text + ' ' + JSON.stringify(value)).toEqual(
          reference.format(value),
        )
    }
  },
)
