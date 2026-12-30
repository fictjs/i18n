import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it, onTestFinished } from 'vitest'
import { type Project, resolveConfig, generateTypes, parseCatalog } from '../packages/tools/src'
import { writeArtifacts } from '../packages/tools/src/output'

it('loads generated namespace declarations transitively from the public ESM import', async () => {
  const directory = resolve('.cache')
  await mkdir(directory, { recursive: true })
  const root = await mkdtemp(join(directory, 'types-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const config = resolveConfig(
    {
      sourceLocale: 'en',
      locales: ['en', 'zh-Hant'],
      defaultNamespace: 'main',
      output: 'generated',
    },
    root,
  )
  const project: Project = { config, catalogs: [], diagnostics: [] }
  parseCatalog(
    project,
    'en',
    'main',
    'en.json',
    JSON.stringify({
      title: 'Title',
      invite: 'Click <link>{name}</link>',
      date: 'Arriving {when,date}',
    }),
  )
  parseCatalog(
    project,
    'en',
    'cart',
    'cart.json',
    JSON.stringify({ nested: { total: '{count, plural, one {# item} other {# items}}' } }),
  )
  expect(project.diagnostics).toEqual([])
  await writeArtifacts(config, generateTypes(project), true)
  const entry = join(root, 'client.ts')
  await writeFile(
    entry,
    `
  import {useI18n, createI18n, type Locale} from '@fictjs/i18n'
  import {Trans} from '@fictjs/i18n/rich'
  import {options} from './generated/catalogs.js'
  createI18n({...options,locale:'en'})
  const {t,rich,locale,setLocale}=useI18n()
  const lang:Locale=locale()
  setLocale('zh-Hant')
  t('title')
  t('date',{when:new Date()})
  useI18n('cart').t('nested.total',{count:3})
  rich('invite',{name:'x',link:children=>children})
  Trans({id:'invite',values:{name:'x'},components:{link:props=>props.children}})
  // @ts-expect-error Generated locale union
  setLocale('zh-Hans')
  // @ts-expect-error Missing slot
  rich('invite',{name:'x'})
  // @ts-expect-error Rich messages are not text
  t('invite')
  // @ts-expect-error Different namespace
  useI18n('cart').t('title')
  // @ts-expect-error Wrong parameter
  useI18n('cart').t('nested.total',{count:'3'})
  // @ts-expect-error Invalid date
  t('date',{when:'today'})
  // @ts-expect-error Unknown namespace
  useI18n('missing')
  `,
  )
  const program = ts.createProgram([entry], {
    noEmit: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    strict: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  })
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
  ).toEqual([])
}, 15000)

it('keeps the configured default even when the project uses only named namespaces', async () => {
  const directory = resolve('.cache')
  await mkdir(directory, { recursive: true })
  const root = await mkdtemp(join(directory, 'named-types-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const config = resolveConfig({ sourceLocale: 'en', locales: ['en'], output: 'generated' }, root)
  const project: Project = { config, catalogs: [], diagnostics: [] }
  parseCatalog(project, 'en', 'nav', 'nav.json', '{"title":"Title"}')
  await writeArtifacts(config, generateTypes(project), true)
  const entry = join(root, 'client.ts')
  await writeFile(
    entry,
    `
    import {createI18n,useI18n} from '@fictjs/i18n'
    import {Trans} from '@fictjs/i18n/rich'
    import {options} from './generated/catalogs.js'
    const app=createI18n({...options,locale:'en'})
    app.getTranslator('nav')('title')
    // @ts-expect-error No default text
    useI18n().t('title')
    // @ts-expect-error No rich messages registered
    Trans({namespace:'nav',id:'title',components:{}})
    const name: 'common'=app.defaultNamespace
    // @ts-expect-error Changing the default would give getTranslator() the wrong key type
    createI18n({...options,locale:'en',defaultNamespace:'nav'})
  `,
  )
  const program = ts.createProgram([entry], {
    noEmit: true,
    strict: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  })
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
  ).toEqual([])
}, 15000)
