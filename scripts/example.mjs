import { build, preview } from 'vite'
import { chromium } from 'playwright'
import { join, resolve } from 'node:path'
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

await mkdir('.cache', { recursive: true })
const root = await mkdtemp(resolve('.cache/vite-'))
const browser = await chromium.launch()
try {
  await cp(resolve('examples/vite'), root, {
    recursive: true,
    filter: (path) =>
      !['node_modules', 'dist', 'i18n.generated'].some((name) => path.endsWith('/' + name)),
  })
  for (const mode of ['production', 'static']) {
    const built = await build({ root, mode, logLevel: 'error' })
    execFileSync(
      process.execPath,
      [resolve('node_modules/typescript/bin/tsc'), '-p', root, '--noEmit'],
      { stdio: 'inherit' },
    )
    const js = built.output
      .filter((file) => file.type === 'chunk')
      .map((file) => file.code)
      .join('\n')
    assert.match(js, /随身笔记本/)
    if (mode === 'static') assert.doesNotMatch(js, /Pocket notebook|دفتر جيب/)
    const server = await preview({
      root,
      mode,
      configFile: false,
      build: { outDir: join(root, 'dist', mode === 'static' ? 'static' : 'app') },
      preview: { port: 0, host: '127.0.0.1' },
      logLevel: 'error',
    })
    try {
      const page = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } })
      page.setDefaultTimeout(4500)
      const errors = [],
        chunks = []
      page.on('pageerror', (e) => {
        errors.push(e.message)
        console.error(e)
      })
      page.on('request', (r) => {
        if (r.url().includes('bundle-store')) chunks.push(r.url())
      })
      await page.goto(server.resolvedUrls.local[0])
      const h1 = (text) => page.getByRole('heading', { name: text }).waitFor()
      if (mode === 'production') {
        await h1('Pocket notebook')
        assert.equal(chunks.length, 1)
        await page.locator('input').fill('Dale')
        await page.getByRole('button', { name: 'Add one' }).click()
        await page.getByText('2 notebooks · $24.00').waitFor()
        await page.getByRole('button', { name: '中文' }).click()
        await h1('随身笔记本')
        await page.getByText(/2 本 · .*24.00/).waitFor()
        assert.equal(await page.locator('input').inputValue(), 'Dale')
        await page.getByRole('button', { name: 'العربية' }).click()
        await h1('دفتر جيب')
        assert.equal(await page.getAttribute('html', 'dir'), 'rtl')
        await page.getByText(/دفتران/).waitFor()
        assert.equal(chunks.length, 3)
      } else {
        await h1('随身笔记本')
        assert.equal(chunks.length, 0)
        assert.equal(await page.locator('nav button').count(), 1)
      }
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
      assert.deepEqual(errors, [])
      await page.close()
      console.log('Vite example passed · ' + mode)
    } finally {
      await new Promise((res, rej) => server.httpServer.close((err) => (err ? rej(err) : res())))
    }
  }
} finally {
  await browser.close()
  await rm(root, { recursive: true, force: true })
}
