import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createServer, build, createLogger } from 'vite'
import fict from '@fictjs/vite-plugin'
import { i18n } from '@fictjs/i18n-tools/vite'
import { chromium } from 'playwright'

await mkdir('.cache', { recursive: true })
const root = await mkdtemp(resolve('.cache/hmr-'))
const errors = []
const log = createLogger('error')
log.error = (message) => {
  errors.push(message)
  if (!message.includes('invalid-json')) console.error(message)
}
const config = { sourceLocale: 'en', locales: ['en', 'fr'] }
const settings = () => ({
  root,
  configFile: false,
  cacheDir: join(root, 'node_modules/.vite'),
  customLogger: log,
  plugins: [i18n({ config }), fict({ strictGuarantee: true })],
})
const write = (name, text) => writeFile(join(root, name), text)
async function catalog(tag, hello) {
  const dir = join('locales', tag)
  await mkdir(join(root, dir), { recursive: true })
  await write(join(dir, 'common.json'), hello ? JSON.stringify({ hello }) : '{')
}
let server, browser
try {
  await mkdir(join(root, 'src'))
  await write(
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { jsx: 'react-jsx', jsxImportSource: 'fict' } }),
  )
  await write(
    'index.html',
    '<div id="app"></div><script type="module" src="/src/main.tsx"></script>',
  )
  await write(
    'src/main.tsx',
    `
    import {render} from 'fict'
    import {createI18n,I18nProvider,useI18n} from '@fictjs/i18n'
    import {options} from './i18n.generated/catalogs.js'
    const app=createI18n({...options,locale:'en'})
    function View(){
      const {t,setLocale}=useI18n()
      return <main><h1>{t('hello')}</h1><input/><button onClick={()=>setLocale('fr')}>Switch</button></main>
    }
    app.load(['common']).then(()=>render(()=><I18nProvider value={app}><View/></I18nProvider>,document.getElementById('app')!))
  `,
  )
  await catalog('en', 'Hello')
  await catalog('fr', 'Bonjour')
  server = await createServer({
    ...settings(),
    server: {
      port: 0,
      host: '127.0.0.1',
      // Each edit is a distinct save. Chokidar otherwise coalesces changes within 50 ms.
      watch: { awaitWriteFinish: { stabilityThreshold: 75, pollInterval: 10 } },
    },
  })
  await server.listen()
  browser = await chromium.launch()
  const page = await browser.newPage()
  if (process.env.DEBUG) {
    page.on('websocket', (sock) =>
      sock.on('framereceived', (m) => console.log('WS', String(m.payload).slice(0, 250))),
    )
    page.on('console', (m) => console.log('log', m.text().slice(0, 200)))
    server.watcher.on('all', (e, f) => console.log('Event', e, f.slice(root.length)))
  }
  const pageErrors = []
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
    console.error(error)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('invalid-json')) console.error(msg.text())
  })
  page.setDefaultTimeout(7500)
  await page.goto(server.resolvedUrls.local[0])
  const heading = (text) => page.getByRole('heading', { name: text, exact: true }).waitFor()
  await heading('Hello')
  const ssr = async () => {
    const mod = await server.ssrLoadModule('/src/i18n.generated/catalogs.js')
    return (await mod.catalogs.en.common()).messages.hello
  }
  assert.equal(await ssr(), 'Hello')
  await page.locator('input').fill('Keep this')
  await page.evaluate(() => {
    window.field = document.querySelector('input')
  })
  await catalog('en', 'Good morning')
  await heading('Good morning')
  await Promise.all([
    page.waitForEvent('console', {
      predicate: (event) => event.type() === 'error' && event.text().includes('invalid-json'),
    }),
    catalog('en', null),
  ])
  await heading('Good morning')
  await catalog('en', 'Welcome')
  await heading('Welcome')
  assert.equal(await page.evaluate(() => window.field === document.activeElement), true)
  assert.equal(await ssr(), 'Welcome')
  await catalog('fr', 'Salut')
  await page.getByRole('button').click()
  await heading('Salut')
  await catalog('fr', 'Bonsoir')
  await heading('Bonsoir')
  assert.equal(await page.locator('input').inputValue(), 'Keep this')
  assert.equal(await page.evaluate(() => window.field === document.querySelector('input')), true)
  await page.reload()
  await heading('Welcome')
  assert.deepEqual(pageErrors, [])
  assert.ok(errors.some((message) => message.includes('invalid-json')))
  await browser.close()
  await server.close()
  server = undefined
  browser = undefined
  await rm(join(root, 'src/i18n.generated'), { recursive: true, force: true })
  const built = await build({ ...settings(), build: { write: false } })
  const code = built.output
    .filter((f) => f.type === 'chunk')
    .map((f) => f.code)
    .join('\n')
  assert.match(code, /Bonsoir/)
  assert.doesNotMatch(code, /import\.meta\.hot|subscribeCatalogs=publish|@formatjs|fict-i18n:/)
  console.log(
    'Vite HMR passed · current and deferred catalogs, error recovery, DOM identity, production build',
  )
} finally {
  await browser?.close()
  await server?.close()
  await rm(root, { recursive: true, force: true })
}
