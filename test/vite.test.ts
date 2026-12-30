import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { build, createServer, type ViteDevServer } from 'vite'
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

// Vite can start listening and emit "ready" while Chokidar is still discovering nested files.
async function waitForWatchedFiles(server: ViteDevServer, ...files: string[]) {
  await vi.waitFor(() => {
    const watched = server.watcher.getWatched()
    for (const file of files) {
      const path = join(server.config.root, file)
      expect(watched[dirname(path)], file).toContain(basename(path))
    }
  })
}

it('publishes only changed data and reloads when the generated import map changes', async () => {
  const { root, config, put } = await fixture()
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [i18n({ config })],
    server: {
      host: '127.0.0.1',
      port: 0,
      // Chokidar can coalesce separate saves of nav.json within 50 ms.
      watch: { awaitWriteFinish: { stabilityThreshold: 75, pollInterval: 10 } },
    },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    await server.listen()
    const send = vi.spyOn(server.environments.client!.hot, 'send')
    const url = '/src/i18n.generated/catalogs.js'
    const transformed = await server.transformRequest(url)
    expect(transformed?.code).toContain('subscribeCatalogs')
    const fetchCatalog = async () => {
      const mod = await server.ssrLoadModule(url)
      return (await mod.catalogs.en.nav()).messages.home
    }
    expect(await fetchCatalog()).toBe('Home')
    await waitForWatchedFiles(server, 'locales/en/nav.json', 'locales/fr/nav.json')
    await put('locales/en/nav.json', { home: 'Inbox' })
    const sent = () => send.mock.calls.map(([payload]) => payload)
    await vi.waitFor(
      () =>
        expect(sent()).toContainEqual(
          expect.objectContaining({
            type: 'custom',
            data: [expect.objectContaining({ locale: 'en', namespace: 'nav' })],
          }),
        ),
      { timeout: 4000 },
    )
    expect(await fetchCatalog()).toBe('Inbox')
    await put('locales/en/nav.json', '{')
    await vi.waitFor(
      () =>
        expect(sent()).toContainEqual(
          expect.objectContaining({
            event: expect.stringContaining(':error'),
            data: expect.stringContaining('invalid-json'),
          }),
        ),
      { timeout: 4000 },
    )
    expect(await fetchCatalog()).toBe('Inbox')
    await put('locales/en/nav.json', { home: 'Welcome' })
    await vi.waitFor(async () => expect(await fetchCatalog()).toBe('Welcome'), { timeout: 4000 })
    expect(sent()).not.toContainEqual(expect.objectContaining({ type: 'full-reload' }))
    await put('locales/fr/nav.json', { home: 'Accueil', extra: 'Nouvelle clé' })
    await vi.waitFor(
      () => expect(sent()).toContainEqual(expect.objectContaining({ type: 'full-reload' })),
      { timeout: 4000 },
    )
  } finally {
    await server.close()
  }
}, 16000)

it('keeps direct per-message modules visible to the normal Vite watcher', async () => {
  const { root, config, put } = await fixture()
  config.compiler = { mode: 'module' }
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [i18n({ config })],
    server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    await server.listen()
    const url = '/src/i18n.generated/messages/fr/nav.js'
    const get = async () => (await server.ssrLoadModule(url)).home()
    expect(await get()).toBe('Accueil')
    await waitForWatchedFiles(server, 'locales/fr/nav.json', url)
    await put('locales/fr/nav.json', { home: 'Menu' })
    await vi.waitFor(async () => expect(await get()).toBe('Menu'), { timeout: 5000 })
  } finally {
    await server.close()
  }
}, 10000)

it('drains queued catalog writes and ignores late updates after Vite closes', async () => {
  const { root, config, put } = await fixture()
  const plugin = i18n({ config })
  const update = plugin.hotUpdate
  if (typeof update !== 'function') throw new Error('Expected a hotUpdate handler')
  let replay!: () => unknown
  const started = new Promise<void>((resolve) => {
    plugin.hotUpdate = function (context) {
      const pending = update.call(this, context)
      if (this.environment.name === 'client' && context.file.endsWith('/fr/nav.json')) {
        replay = () => update.call(this, context)
        resolve()
      }
      return pending
    }
  })
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [plugin],
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    await waitForWatchedFiles(server, 'locales/fr/nav.json')
    await put('locales/fr/nav.json', { home: 'Menu' })
    await started
  } finally {
    await server.close()
  }
  const chunk = join(root, 'src/i18n.generated/chunks/fr/bundle-main.js')
  const output = await readFile(chunk, 'utf8')
  expect(output).toContain('Menu')
  await put('locales/fr/nav.json', { home: 'Late' })
  await replay()
  expect(await readFile(chunk, 'utf8')).toBe(output)
})
