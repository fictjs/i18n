import { expect, it } from 'vitest'
import { analyzeMessage, compileProject, pseudoLocalize } from '../packages/tools/src'
import { fixture } from './fixture'
it.each(['ar-XB', 'en-XA'] as const)('transforms only text tokens for %s', (locale) => {
  const text =
    "🕒 I'm <link>here {person}</link> '{x}' {n,plural,one {# item} other {# items}} {v,number,::currency/USD} {at,date,::yyMd}"
  const next = pseudoLocalize(text, locale)
  expect(next).not.toContain('here')
  expect(next).toContain('{v,number,::currency/USD}')
  expect(next).toContain('{at,date,::yyMd}')
  expect(analyzeMessage(next).args).toEqual(analyzeMessage(text).args)
  expect(pseudoLocalize('', locale)).toBe('')
})
it('fills only absent pseudo-catalogs and generates explicit RTL metadata', async () => {
  const { root, config, put } = await fixture()
  config.locales = ['en', 'en-XA', 'ar-XB']
  await put('locales/ar-XB/nav.json', { home: 'custom' })
  const r = await compileProject({ root, config, dryRun: true })
  expect(r.project.diagnostics.filter((d) => d.level === 'error')).toEqual([])
  expect(r.files.get('catalogs.js')).toContain('"ar-XB":"rtl"')
  expect(r.catalogs.get('ar-XB')!.get('nav')!.messages.home).toBe('custom')
  expect(r.catalogs.get('en-XA')!.get('nav')!.messages.home).toEqual(pseudoLocalize('Home'))
})
