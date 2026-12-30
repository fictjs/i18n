import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright'
import { serve } from './ssr.mjs'

const { url, renderPage, script, close } = await serve()
try {
  const chunks = await Array.fromAsync(renderPage('en', 'stream'))
  assert.match(chunks[0], /<div id="app">$/)
  assert.ok(chunks.slice(1, -1).some((chunk) => chunk instanceof Uint8Array))
  assert.match(chunks.at(-1), /"results":\{"[a-z0-9-]+":/)
  assert.equal((await fetch(url + '?locale=unknown')).status, 404)
  assert.equal((await fetch(url + 'locales/constructor.json')).status, 404)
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

        page.on('request', (req) => urls.push(new URL(req.url()).pathname))
        const response = await page.goto(url + '?locale=az-Arab&mode=' + mode)
        assert.equal(response.status(), 200)
        assert.equal(response.headers()['content-language'], 'az-Arab')
        const content = await response.text()
        const date = content.match(/<time>(.*?)<\/time>/)?.[1].replace(/<!--.*?-->/g, '')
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
        for (const id of ['#slots', '#rich'])
          assert.equal(await page.textContent(id), '条款，请阅读')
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
} finally {
  await close()
}
