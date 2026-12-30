import { expect, it } from 'vitest'
import {
  extractSource,
  analyzeUsage,
  parseCatalog,
  resolveConfig,
  type Project,
} from '../packages/tools/src'

const input = `
  import { useI18n as i, useTranslations } from '@fictjs/i18n'
  import { Trans as T } from '@fictjs/i18n/rich'
  import * as lib from '@fictjs/i18n'
  import { useTranslations as other } from 'other'
  const ns='account' as const
  const {t:label,rich,has} = i(ns)
  const t=useTranslations()
  function nested(t:Function){t('shadow')}
  function Component(){
    const key='name',api=lib.useI18n('home')
    const title=api.t
    t('yes')
    label(key)
    rich('legal')
    has('button.' + 'save')
    title('page')
    api['t']('test')
    other()('irrelevant')
    return <><T namespace='foo' id={'link'} /><T id="signUp" /></>
  }`
it('follows imported Fict symbols and lexical aliases without matching shadowed or foreign names', () => {
  const refs = extractSource('App.tsx', input)
  expect(refs.map((r) => [r.namespace, r.key, r.kind])).toEqual([
    ['common', 'yes', 'text'],
    ['account', 'name', 'text'],
    ['account', 'legal', 'rich'],
    ['account', 'button.save', 'has'],
    ['home', 'page', 'text'],
    ['home', 'test', 'text'],
    ['foo', 'link', 'rich'],
    ['common', 'signUp', 'rich'],
  ])
  expect(refs[0]).toMatchObject({ file: 'App.tsx', line: 13, column: 5 })
})
it('tracks direct instances and dynamic calls with prefixes', () => {
  const refs = extractSource(
    'App.ts',
    `
    import { createI18n, useI18n, useTranslations } from '@fictjs/i18n'
    const app=createI18n({})
    app.translate('nav','title')
    app.getTranslator()('ok')
    const {t}=useI18n('home')
    t(\`error.\${code}\`)
    useI18n('common').t('status.'+key)
    useTranslations(unknown)('id')
    useTranslations()(value)
  `,
    'nav',
  )
  expect(refs.map((r) => [r.namespace, r.key, r.prefix])).toEqual([
    ['nav', 'title', undefined],
    ['nav', 'ok', undefined],
    ['home', null, 'error.'],
    ['common', null, 'status.'],
    [null, 'id', undefined],
    ['nav', null, undefined],
  ])
})
it('marks escaped functions, exported aliases and opaque component props conservatively', () => {
  for (const line of [
    'invoke(t)',
    'const x={t}',
    'export {t}',
    'const alias=t.bind(null)',
    'export const t2=t',
    'const Form = ()=><Comp label={t}/>',
    'let alias=t',
  ]) {
    const refs = extractSource(
      'abc.tsx',
      `import {useTranslations} from '@fictjs/i18n'
    const t=useTranslations('menu')
    ` + line,
    )
    expect(refs, line).toMatchObject([{ namespace: 'menu', key: null, kind: 'escape' }])
  }
})
function project(): Project {
  const p: Project = {
    catalogs: [],
    diagnostics: [],
    config: resolveConfig({
      sourceLocale: 'en',
      locales: ['en'],
      keep: ['common.public*'],
      compiler: { treeShaking: true },
    }),
  }
  parseCatalog(
    p,
    'en',
    'common',
    'en.json',
    JSON.stringify({
      menu: '',
      publicKey: '',
      extra: '',
      error: { bad: '', missing: '' },
      terms: '<bold>terms</bold>',
    }),
  )
  return p
}
it('preserves dynamic families, keep rules and every key when no calls can be identified', () => {
  const p = project()
  const refs = extractSource(
    'App.ts',
    `import {useTranslations} from '@fictjs/i18n'
    const t=useTranslations()
    t('error.'+code)
    t('unknown')
    t('terms')`,
  )
  const { used } = analyzeUsage(p, refs)
  expect([...used.get('common')!]).toEqual(['error.bad', 'error.missing', 'terms', 'publicKey'])
  expect(p.diagnostics.map((d) => d.code)).toEqual([
    'unknown-key',
    'rich-message',
    'unused-key',
    'unused-key',
  ])
  const empty = project()
  expect(analyzeUsage(empty, []).used.get('common')?.size).toBe(6)
  expect(empty.diagnostics[0]?.code).toBe('skipped-pruning')
})

it('keeps all catalogs when the instance or a factory escapes the current file', () => {
  const header = `import {createI18n,useTranslations,I18nProvider as Provider} from '@fictjs/i18n'
    const i = createI18n({}); useTranslations()('menu');`
  for (const line of [
    'export const app=createI18n({})',
    'export {i}',
    'later(i)',
    'const tools = {i}',
    'const page = ()=><Component value={i}/>',
    'export const make = useTranslations',
    'export {useI18n as useT} from "@fictjs/i18n"',
    'export * from "@fictjs/i18n"',
    'import * as lib from "@fictjs/i18n"; export {lib}',
  ]) {
    const refs = extractSource('src/app.tsx', header + line)
    expect(refs, line).toContainEqual(expect.objectContaining({ kind: 'escape', namespace: null }))
    expect(analyzeUsage(project(), refs).used.get('common')?.size).toBe(6)
  }
  for (const line of [
    'const page = ()=><Provider value={i}/>',
    'const page = ()=><Provider value={createI18n({})}/>',
    'export type { I18n } from "@fictjs/i18n"',
    'export { type I18n, I18nProvider } from "@fictjs/i18n"',
    'export {useI18n} from "other"',
  ]) {
    const refs = extractSource('src/app.tsx', header + line)
    expect(refs, line).toHaveLength(1)
    expect([...analyzeUsage(project(), refs).used.get('common')!]).toEqual(['menu', 'publicKey'])
  }
})

it('recognizes direct calls to Trans with static and spread props', () => {
  const refs = extractSource(
    'page.ts',
    `
    import {Trans as Show} from '@fictjs/i18n/rich'
    Show({id:'link',namespace:'legal',components:{a}})
    Show({id:'link', ...props})
    Show(props)
  `,
  )
  expect(refs.map((r) => [r.namespace, r.key, r.kind])).toEqual([
    ['legal', 'link', 'rich'],
    [null, null, 'rich'],
    [null, null, 'rich'],
  ])
})
