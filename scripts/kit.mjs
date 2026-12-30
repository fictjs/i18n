import { once } from 'node:events'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const host = '127.0.0.1'
const portServer = createServer().listen(0, host)
await once(portServer, 'listening')
const port = portServer.address().port
await new Promise((resolve) => portServer.close(resolve))
const base = 'http://' + host + ':' + port
const child = spawn(process.execPath, ['dist/index.js'], {
  cwd: resolve('examples/kit'),
  env: { ...process.env, PORT: String(port), HOST: host, ORIGIN: base },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser
try {
  const output = await Promise.race([
    once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) }).then(([data]) =>
      String(data),
    ),
    once(child, 'exit').then(() => {
      throw Error('Kit exited before startup')
    }),
  ])
  assert.match(output, /Node server running/)
  for (const [headers, locale] of [
    [{ 'accept-language': 'zh-HK;q=0.2,ar;q=0.9' }, 'ar'],
    [{ cookie: 'locale=zh-CN', 'accept-language': 'ar' }, 'zh-CN'],
  ]) {
    const redirect = await fetch(base + '/?view=grid', { redirect: 'manual', headers })
    assert.equal(redirect.status, 307)
    assert.equal(redirect.headers.get('location'), '/' + locale + '?view=grid')
    assert.match(redirect.headers.get('vary'), /Cookie/)
  }
  const titles = { en: 'Field notes', 'zh-CN': '田野笔记', ar: 'ملاحظات ميدانية' }
  const tags = Object.keys(titles)
  await Promise.all(
    Array.from({ length: 18 }, async (_, i) => {
      const lang = tags[i % tags.length]
      const res = await fetch(base + '/' + lang, {
        headers: { 'accept-language': 'en', cookie: 'locale=ar' },
      })
      const html = await res.text()
      assert.equal(res.status, 200, html)
      assert.equal(res.headers.get('content-language'), lang)
      assert.ok(
        html.includes('<html lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '">'),
      )
      assert.ok(html.includes('hreflang="x-default"'))
      assert.ok(
        html.replace(/<!--.*?-->/g, '').includes('<h1>' + titles[lang] + '</h1>'),
        html.slice(-1400),
      )
      for (const other of tags) if (lang !== other) assert.ok(!html.includes(titles[other]))
    }),
  )
  assert.equal((await fetch(base + '/unknown')).status, 404)
  browser = await chromium.launch()
  const page = await browser.newPage({ locale: 'ar' })
  page.setDefaultTimeout(5500)
  const errors = [],
    requests = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) console.log('Browser:', msg.text().slice(0, 250))
  })
  page.on('request', (request) => requests.push(new URL(request.url()).pathname))
  await page.goto(base + '/en', { waitUntil: 'networkidle' })
  await page.evaluate(() => {
    window.start = performance.timeOrigin
  })
  assert.equal(await page.textContent('h1'), titles.en)
  assert.equal(requests.filter((path) => path.startsWith('/_fict/data/')).length, 0)
  for (const [name, lang] of [
    ['العربية', 'ar'],
    ['中文', 'zh-CN'],
    ['English', 'en'],
  ]) {
    await page.getByRole('link', { name }).click()
    await page.getByRole('heading', { name: titles[lang] }).waitFor()
    assert.equal(await page.getAttribute('html', 'lang'), lang)
    assert.equal(await page.getAttribute('html', 'dir'), lang === 'ar' ? 'rtl' : 'ltr')
    assert.ok(
      await page.evaluate(() => window.start === performance.timeOrigin),
      'Kit should navigate without a page reload',
    )
  }
  assert.ok(requests.some((path) => path.startsWith('/_fict/data/')))
  assert.deepEqual(errors, [])
  console.log(
    'Kit passed · redirects, 18 concurrent SSR requests, hydration and localized client navigation',
  )
} finally {
  await browser?.close()
  if (child.exitCode === null) {
    child.kill()
    await once(child, 'exit')
  }
}
