import { expect, it } from 'vitest'
import { msg } from '@fictjs/i18n'
import { compileProject } from '../packages/tools/src'
import { fixture } from './fixture'

it('extracts source-only messages, descriptions, aliases and rich slots', async () => {
  const { root, put } = await fixture()
  await put(
    'src/page.ts',
    `
    import {msg as m,useTranslations} from '@fictjs/i18n'
    const t=useTranslations('inbox')
    t(m({namespace:'inbox',id:'count',message:'{n,plural,one {one} other {#}}',description:'Unread count'}),{n:1})
    export const terms=m({id:'terms',message:'<a>Read</a>'})
  `,
  )
  const result = await compileProject({
    root,
    config: {
      locales: ['en', 'en-XA'],
      sourceLocale: 'en',
      messages: 'translations/{locale}/{namespace}.json',
      compiler: { treeShaking: true },
    },
  })
  expect(result.project.diagnostics).toEqual([])
  expect(
    result.project.catalogs.find((c) => c.namespace === 'inbox')?.entries.get('count'),
  ).toMatchObject({
    args: { n: 'number' },
    description: 'Unread count',
    file: 'src/page.ts',
    line: 4,
  })
  expect(result.files.get('types/common.d.ts')).toContain('RichHandler')
  expect(result.catalogs.get('en-XA')?.get('inbox')?.messages.count).toBeDefined()
  expect(msg({ id: 'terms', message: '<a>Read</a>' })).toBe('terms')
})
it('reports invalid, ambiguous or dynamic definitions without emitting code', async () => {
  const { root, put, config } = await fixture()
  await put(
    'src/page.ts',
    `
    import {msg} from '@fictjs/i18n'
    msg({id:'hello',message:'different'})
    msg({id:'x',message:fn()})
    msg({id:'x',message:'{n,plural,one {one}}'})
    msg({namespace:'../foo',id:'x',message:'test'})
  `,
  )
  const result = await compileProject({ root, config })
  expect(result.ok).toBe(false)
  expect(result.project.diagnostics.map((d) => d.code)).toEqual(
    expect.arrayContaining(['conflicting-definition', 'invalid-definition', 'invalid-icu']),
  )
  expect(result.files.size).toBe(0)
})
