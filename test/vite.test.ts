import { expect, it } from 'vitest'
import { build } from 'vite'
import { fixture } from './fixture'
import { i18n } from '../packages/tools/src/vite'

it('erases literal source descriptors in production and excludes unreachable translations', async () => {
  const { root, config, put } = await fixture()
  const entry = await put(
    'src/page.ts',
    `
    import {msg as define, createI18n} from '@fictjs/i18n'
    import {options} from './i18n.generated/catalogs.js'
    const instance=createI18n({...options,locale:'fr'})
    const label=define({id:'important',message:'SOURCE_ONLY',description:'TRANSLATOR_ONLY'})
    export const title=instance.getTranslator()(label)
  `,
  )
  await put('locales/fr/common.json', {
    hello: 'Bonjour {name}',
    more: 'Encore',
    unused: 'Jamais',
    important: 'TEXTE_FRANÇAIS',
  })
  config.compiler = { mode: 'static', locale: 'fr' }
  const result = await build({
    root,
    configFile: false,
    plugins: [i18n({ config })],
    logLevel: 'silent',
    build: {
      write: false,
      target: 'es2022',
      lib: { entry, formats: ['es'] },
      rollupOptions: { external: ['@fictjs/i18n'] },
    },
  })
  const output = Array.isArray(result) ? result[0]! : result
  if (!('output' in output)) throw new Error('No bundle')
  const js = output.output.map((item) => (item.type === 'chunk' ? item.code : '')).join('')
  expect(js).toContain('TEXTE_FRANÇAIS')
  expect(js).not.toMatch(/SOURCE_ONLY|TRANSLATOR_ONLY|import.meta.hot/)
})
it('fails the production build for a malformed catalog before application transforms', async () => {
  const { root, config, put } = await fixture()
  await put('locales/en/common.json', '{')
  await expect(
    build({
      root,
      configFile: false,
      plugins: [i18n({ config })],
      logLevel: 'silent',
      build: { write: false },
    }),
  ).rejects.toThrow('invalid-json')
})
