import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { readFile, mkdir, rm } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import fict from '@fictjs/vite-plugin'
import { chromium, firefox, webkit } from 'playwright'

const dir = resolve('.cache/browser')
const root = resolve('examples/ssr')
await rm(dir, { recursive: true, force: true })
await mkdir(dir, { recursive: true })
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
const { page: html, catalogs } = await import(pathToFileURL(resolve(dir, 'server.mjs')).href)
const script = await readFile(resolve(dir, 'app.js'), 'utf8')
assert.ok(
  !script.includes('Incompatible uses of argument'),
  'client must not bundle the ICU compiler',
)

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch()
  try {
    for (const mode of ['csr', 'hydrate', 'stream']) {
      const page = await browser.newPage({ locale: 'es-ES', timezoneId: 'America/Los_Angeles' })
      page.setDefaultTimeout(4500)
      const errors = []
      const urls = []
      page.on('pageerror', (e) => {
        errors.push(e.message)
        console.error(e)
      })
      const content = await html('az-Arab', mode)
      const date = content.match(/<time>(.*?)<\/time>/)?.[1].replace(/<!--.*?-->/g, '')
      await page.route('**/*', async (route) => {
        const { pathname } = new URL(route.request().url())
        urls.push(pathname)
        if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: content })
        if (pathname === '/app.js')
          return route.fulfill({ contentType: 'text/javascript', body: script })
        if (pathname.startsWith('/locales/')) {
          const lang = pathname.slice(9, -5)
          return route.fulfill({ json: catalogs[lang].common })
        }
        return route.fulfill({ status: 404 })
      })
      await page.goto('http://fict-i18n.test/')
      await page.locator('html[data-ready="true"]').waitFor()
      if (mode !== 'csr') assert.equal(await page.textContent('time'), date)
      assert.equal(await page.textContent('h1'), 'Cart')
      assert.deepEqual(
        urls.filter((p) => p.startsWith('/locales/')),
        [],
      )
      await page.locator('#add').click()
      await page.locator('input').fill('keep me')
      await page.evaluate(() => {
        const field = document.querySelector('input')
        field.setSelectionRange(1, 4)
        window.saved = [field, ...document.querySelectorAll('a')]
        document.querySelector('#zh').click()
      })
      await page.locator('main[lang="zh-CN"]').waitFor()
      assert.deepEqual(
        await page.evaluate(() => {
          const [field, ...links] = window.saved
          return [
            field === document.querySelector('input'),
            field.value,
            document.activeElement === field,
            field.selectionStart,
            field.selectionEnd,
            field.getAttribute('aria-label'),
            ...links.map((a, i) => a === document.querySelectorAll('a')[i]),
            document.querySelector('#add').textContent,
          ]
        }),
        [true, 'keep me', true, 1, 4, '姓名', true, true, '2 件商品'],
      )
      for (const id of ['#slots', '#rich']) assert.equal(await page.textContent(id), '条款，请阅读')
      for (const [index, lang] of [
        [0, 'ar'],
        [1, 'en'],
      ]) {
        await page.evaluate(
          ([i, id]) => {
            window.saved[i + 1].focus()
            document.getElementById(id).click()
          },
          [index, lang],
        )
        await page.locator('main[lang="' + lang + '"]').waitFor()
        assert.equal(await page.getAttribute('main', 'dir'), lang === 'ar' ? 'rtl' : 'ltr')
        assert.equal(await page.getAttribute('html', 'lang'), lang)
        assert.equal(await page.getAttribute('html', 'dir'), lang === 'ar' ? 'rtl' : 'ltr')
        assert.equal(
          await page.evaluate((i) => window.saved[i + 1] === document.activeElement, index),
          true,
        )
      }
      assert.equal(await page.textContent('#add'), '2 items')
      assert.deepEqual(
        urls.filter((p) => p.startsWith('/locales/')),
        ['/locales/zh-CN.json', '/locales/ar.json', '/locales/en.json'],
      )
      await page.evaluate(() => window.dispatchEvent(new Event('unmount')))
      assert.equal(await page.textContent('#app'), '')
      assert.deepEqual(errors, [])
      console.log(engine.name(), browser.version(), mode, 'passed')
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
