import { expect, it, vi } from 'vitest'
import {
  createTranslator,
  createRichTranslator,
  readCatalog,
  defineMessages,
  CATALOG_FORMAT,
} from '../packages/i18n/src/core'

it('supports inline catalogs, preserving empty strings, zero, false and markup as text', () => {
  const messages = defineMessages({
    title: 'Title',
    ui: { greeting: 'Hi { name } ({name})' },
    x: '{n}',
    blank: '',
  })
  const t = createTranslator({ locale: 'en', messages })
  expect(t('title')).toBe('Title')
  expect(t('ui.greeting', { name: '<script>' })).toBe('Hi <script> (<script>)')
  expect(t('x', { n: 0 })).toBe('0')
  expect(t('x', { n: false })).toBe('false')
  expect(t('blank')).toBe('')
  const isolated = createTranslator({ locale: 'ar', messages, isolate: true })
  expect(isolated('x', { n: 'A' })).toBe('\u2068A\u2069')
})
const messages = readCatalog({
  format: CATALOG_FORMAT,
  messages: {
    plural: [['n', 2, { '=0': 'empty', one: 'just you', other: [0, ' others'] }, 1]],
    select: [['role', 1, { user: 'User', other: 'Unknown' }]],
    rich: [['link', 7, ['name: ', ['name']]], ' & ', ['link', 7, 'again']],
    date: [['date', 5, 'medium']],
    welcome: ['Hello ', ['name']],
  },
})
it('uses exact selectors first, subtracts offsets for plural operands and ignores inherited selectors', () => {
  const t = createTranslator({ locale: 'en', messages })
  expect(t('plural', { n: 0 })).toBe('empty')
  expect(t('plural', { n: 2 })).toBe('just you')
  expect(t('plural', { n: 6 })).toBe('5 others')
  expect(t('select', { role: 'constructor' })).toBe('Unknown')
  expect(t('select', { role: 'user' })).toBe('User')
  expect(t('date', { date: new Date(0) })).toBe('Jan 1, 1970')
  expect(() => t('welcome', Object.create({ name: 'inherited' }))).toThrow(/Missing/)
  expect(() => t('plural', { n: '5' })).toThrow(/number/)
  expect(() => t('rich', { link: '<a>' })).toThrow(/rich/)
  expect(t('constructor')).toBe('constructor')
  expect(t('unknown')).toBe('unknown')
})
it('exposes stable semantic keys to slot callbacks without interpreting HTML', () => {
  const onMissingKey = vi.fn(() => 'replacement')
  const rich = createRichTranslator<{ text: string; key: string }>({
    locale: 'fr',
    messages,
    onMissingKey,
  })
  const render = () =>
    rich('rich', { link: (children, { key }) => ({ text: children.join(''), key }), name: 'Jane' })
  expect(render()).toEqual(render())
  expect(render()).toEqual([
    { text: 'name: Jane', key: '["common","rich"]#link:0' },
    ' & ',
    { text: 'again', key: '["common","rich"]#link:1' },
  ])
  expect(rich('absent')).toEqual(['replacement'])
  expect(onMissingKey).toHaveBeenCalledWith({
    locale: 'fr',
    namespace: 'common',
    key: 'absent',
    tried: ['fr'],
  })
})
