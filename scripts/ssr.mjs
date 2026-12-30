import { createServer } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { build } from 'vite'
import fict from '@fictjs/vite-plugin'

async function buildDemo(dir) {
  const root = resolve('examples/ssr')
  for (const server of [false, true]) {
    const entry = resolve(root, server ? 'server.tsx' : 'client.tsx')
    await build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [fict({ strictGuarantee: true })],
      build: {
        outDir: dir,
        emptyOutDir: false,
        minify: true,
        ssr: server ? entry : false,
        lib: { entry, formats: ['es'], fileName: () => (server ? 'server.mjs' : 'app.js') },
        rollupOptions: {
          output: { entryFileNames: server ? 'server.mjs' : 'app.js' },
          external: server ? [/^@fictjs\//, /^fict(\/|$)/] : [],
        },
      },
    })
  }
  const { renderPage, catalogs } = await import(pathToFileURL(resolve(dir, 'server.mjs')).href)
  const script = await readFile(resolve(dir, 'app.js'), 'utf8')

  return { renderPage, catalogs, script }
}

export async function serve(port = 0) {
  await mkdir('.cache', { recursive: true })
  const dir = await mkdtemp(resolve('.cache/ssr-'))
  const { renderPage, catalogs, script } = await buildDemo(dir).finally(() =>
    rm(dir, { recursive: true, force: true }),
  )
  const server = createServer(async (req, res) => {
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost')
      if (pathname === '/app.js') {
        res.setHeader('Content-Type', 'text/javascript')
        res.end(script)
        return
      }
      const tag = pathname.match(/^\/locales\/([a-zA-Z0-9-]+)\.json$/)?.[1]
      if (tag && Object.hasOwn(catalogs, tag)) {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(catalogs[tag].common))
        return
      }
      const locale = searchParams.get('locale') ?? 'en'
      const mode = searchParams.get('mode') ?? 'stream'
      if (
        pathname !== '/' ||
        !Object.hasOwn(catalogs, locale) ||
        !['csr', 'hydrate', 'stream'].includes(mode)
      ) {
        res.writeHead(404).end()
        return
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Content-Language', locale)
      await pipeline(renderPage(locale, mode), res)
    } catch (error) {
      if (req.aborted || error.code === 'ERR_STREAM_PREMATURE_CLOSE') return
      console.error(error)
      if (!res.headersSent && !res.destroyed) res.writeHead(500).end()
      else res.destroy()
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/',
    renderPage,
    script,
    close: () => server[Symbol.asyncDispose](),
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.env.PORT ?? 4174))
  console.log('Fict SSR demo at', url + '?locale=zh-CN&mode=stream')
}
