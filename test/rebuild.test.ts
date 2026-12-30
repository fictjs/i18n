import { expect, it } from 'vitest'
import { join } from 'node:path'
import { rm } from 'node:fs/promises'
import { createProjectCompiler, compileProject } from '../packages/tools/src'
import { fixture } from './fixture'

it('reuses parsed data, isolates caller edits and reevaluates sources after a same-size save', async () => {
  const { root, put, config } = await fixture()
  config.compiler = { treeShaking: true }
  const compile = createProjectCompiler({ root, config })
  const first = await compile()
  const second = await compile()
  expect(first.ok).toBe(true)
  expect(second.written).toEqual([])
  expect(second.usage.references[0]).toBe(first.usage.references[0])
  expect(second.project.catalogs[0]!.entries.get('hello')).toBe(
    first.project.catalogs[0]!.entries.get('hello'),
  )
  second.project.catalogs[0]!.entries.clear()
  second.project.diagnostics.length = 0
  expect((await compile()).files).toEqual(first.files)
  const source = (key: string) =>
    `import {useTranslations} from '@fictjs/i18n';useTranslations()('${key}')`
  await put('src/page.ts', source('hello'))
  await compile()
  await put('src/page.ts', source('other'))
  const bad = await compile()
  expect(bad.ok).toBe(false)
  expect(bad.project.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'unknown-key', key: 'common.other' }),
  )
  await put('src/page.ts', source('more'))
  const fixed = await compile()
  expect(fixed.ok).toBe(true)
  expect(fixed.files).toEqual((await compileProject({ root, config, dryRun: true })).files)
  expect(fixed.catalogs.get('en')!.get('common')!.messages).toEqual({ more: 'Only in English' })
})

it('does not leak source definitions or descriptions into unchanged JSON across builds', async () => {
  const { root, config, put } = await fixture()
  config.locales = ['en']
  const file = await put(
    'src/more.ts',
    `
   import {msg} from '@fictjs/i18n'
   msg({id:'hello',message:'Hello {name}',description:'Welcome'})
   msg({id:'extra',message:'Added in code'})
 `,
  )
  const compile = createProjectCompiler({ root, config })
  const first = await compile()
  const entries = first.project.catalogs[0]!.entries
  expect(entries.get('hello')?.description).toBe('Welcome')
  expect(entries.has('extra')).toBe(true)
  await rm(file)
  const clean = await compile()
  expect(clean.project.catalogs[0]!.entries.get('hello')?.description).toBeUndefined()
  expect(clean.project.catalogs[0]!.entries.has('extra')).toBe(false)
  expect(entries.has('extra')).toBe(true)
  await rm(join(root, 'locales/en/nav.json'))
  expect((await compile()).ok).toBe(false)
  await put('locales/en/nav.json', { home: 'Home' })
  expect((await compile()).ok).toBe(true)
})

it('replays invalid input diagnostics, handles changed parser options and recovers a failed queue', async () => {
  const { root, put, config } = await fixture()
  const compile = createProjectCompiler({ root, config })
  await put('locales/en/nav.json', '{')
  const invalid = await compile()
  expect(invalid.ok).toBe(false)
  expect((await compile()).project.diagnostics).toEqual(invalid.project.diagnostics)
  for (const tag of config.locales)
    await put('locales/' + tag + '/nav.json', { home: '<a>Home</a>' })
  expect((await compile()).project.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'rich-message' }),
  )
  config.compiler = { ignoreTag: true }
  const plain = await compile()
  expect(plain.ok).toBe(true)
  expect(plain.catalogs.get('fr')!.get('nav')!.messages.home).toBe('<a>Home</a>')
  config.locales = []
  await expect(compile()).rejects.toThrow()
  config.locales = ['en', 'fr']
  await put('locales/fr/nav.json', { home: '<a>Menu</a>' })
  const [one, two] = await Promise.all([compile(), compile()])
  expect(one.written).toHaveLength(1)
  expect(two.written).toEqual([])
  expect(one.files).toEqual(two.files)
})
