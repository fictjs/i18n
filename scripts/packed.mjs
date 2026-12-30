import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { realpath, cp, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { readRelease } from './release.mjs'

const root = await realpath(await mkdtemp(join(tmpdir(), 'fict-i18n-consumer-')))
const vite = process.env.VITE_VERSION ?? '8.4.6'
const ts = process.env.TYPESCRIPT_VERSION ?? '5.9.3'
const env = { ...process.env }
delete env.NODE_PATH
// npm reads project and user configuration itself. Do not duplicate pnpm's
// inherited settings as CLI options in the independent consumer.
for (const key of Object.keys(env))
  if (/^npm_config_(allow_scripts|auto_install_peers|strict_peer_dependencies)$/i.test(key))
    delete env[key]
const run = (cmd, args, cwd = root) =>
  execFileSync(cmd, args, { cwd, env, stdio: 'inherit', timeout: 240000 })
const write = (file, text) => writeFile(join(root, file), text)
const bin = (name, ...args) => run(join(root, 'node_modules', '.bin', name), args)
try {
  assert.ok(process.argv.length <= 3, 'Usage: pnpm test:pack [release-directory]')
  const directory = process.argv[2]
  const { archives } = readRelease(directory ?? root, { pack: directory === undefined })
  await write(
    'package.json',
    JSON.stringify({ name: 'packed-consumer', private: true, type: 'module' }),
  )
  const install = (...dependencies) =>
    run('npm', [
      'install',
      '--strict-peer-deps',
      '--ignore-scripts',
      '--no-fund',
      '--no-audit',
      '--prefer-offline',
      '--fetch-retries=2',
      ...dependencies,
    ])
  install(...archives.map(({ file }) => file), '@fictjs/runtime@0.40.0')
  for (const name of ['vite', 'fict'])
    await assert.rejects(access(join(root, 'node_modules', name)), { code: 'ENOENT' })
  const starter = join(root, 'starter')
  bin('fict-i18n', 'init', '--root', starter)
  bin('fict-i18n', 'compile', '--root', starter)
  await write(
    'starter/standalone.mjs',
    `
import assert from 'node:assert/strict'
import { createI18n } from '@fictjs/i18n'
import { options } from './src/i18n.generated/catalogs.js'
const app = createI18n({ ...options, locale: 'en' })
await app.load(['common'])
const t = app.getTranslator()
assert.equal(t('items', { count: 1 }), '1 item')
await app.setLocale('zh-CN')
assert.equal(t('items', { count: 2 }), '共 2 项')
app.dispose()
`,
  )
  run(process.execPath, ['starter/standalone.mjs'])
  console.log('Standalone CLI and generated translations passed without Vite')
  install(
    'fict@0.40.0',
    '@fictjs/vite-plugin@0.40.0',
    '@fictjs/compiler@0.40.0',
    '@fictjs/ssr@0.40.0',
    'vite@' + vite,
    'typescript@' + ts,
    '@types/node@22.20.8',
  )
  const runtimePaths = execFileSync('npm', ['ls', '--all', '--parseable', '@fictjs/runtime'], {
    cwd: root,
    env,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
  assert.deepEqual(runtimePaths, [join(root, 'node_modules/@fictjs/runtime')])
  for (const pkg of ['i18n', 'i18n-tools']) {
    const dir = join(root, 'node_modules/@fictjs', pkg)
    const json = await readFile(join(dir, 'package.json'), 'utf8')
    assert.doesNotMatch(json, /workspace:/)
    await access(join(dir, 'LICENSE'))
    await access(join(dir, 'README.md'))
  }
  await write(
    'smoke.mjs',
    `
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {compileCatalog} from '@fictjs/i18n-tools'
import {resolvePackageModuleMetadata} from '@fictjs/compiler/graph-host'
const require=createRequire(import.meta.url)
const paths=['','/core','/rich','/browser','/server','/kit','/format','/lite','/loader']
for(const suffix of paths){
  const specifier='@fictjs/i18n'+suffix
  const esm=await import(specifier)
  const cjs=require(specifier)
  assert.deepEqual(Object.keys(cjs).sort(),Object.keys(esm).sort())
  if(!suffix||suffix==='/core'){
    for(const api of [esm,cjs]){
      const t=api.createTranslator({locale:'fr',messages:compileCatalog({items:'{n,plural,one {un} other {#}}'})})
      assert.equal(t('items',{n:0}),'un')
    }
  }
}
const meta=resolvePackageModuleMetadata('@fictjs/i18n',resolve('src/main.tsx'))
assert.equal(meta.hooks.useI18n.objectProps.t,'reader')
`,
  )
  run(process.execPath, ['smoke.mjs'])
  for (const file of ['src', 'locales', 'index.html', 'vite.config.ts', 'fict-i18n.config.ts']) {
    await cp(resolve('examples/vite', file), join(root, file), {
      recursive: true,
      filter: (path) => !path.endsWith('i18n.generated'),
    })
  }
  await write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        module: 'ESNext',
        moduleResolution: 'Bundler',
        target: 'ES2022',
        jsx: 'react-jsx',
        jsxImportSource: 'fict',
        strict: true,
        noEmit: true,
        types: ['node', 'vite/client'],
        skipLibCheck: false,
      },
      include: ['src', '*.ts'],
    }),
  )
  bin('fict-i18n', 'check', '--strict')
  bin('fict-i18n', 'compile')
  bin('tsc', '--noEmit')
  await write(
    'consumer.cts',
    `
import lib = require('@fictjs/i18n')
import ssr = require('@fictjs/i18n/server')
const t=lib.createTranslator({locale:'en',messages:{welcome:'Hi {name}'}})
t('welcome',{name:'A'})
// @ts-expect-error Missing interpolation
t('welcome')
ssr.createServerI18n({locale:'en'}).dispose()
`,
  )
  bin('tsc', '--noEmit', '--module', 'nodenext', '--target', 'es2022', '--strict', 'consumer.cts')
  bin('vite', 'build')
  await write('servers.mjs', "export {preview,createServer} from 'vite'")
  const { preview, createServer } = await import(pathToFileURL(join(root, 'servers.mjs')).href)
  const browser = await chromium.launch()
  try {
    const opts = { host: '127.0.0.1', port: 0 }
    const snippets = async (name) => {
      const source = await readFile(resolve(name), 'utf8')
      return Object.fromEntries(
        Array.from(source.matchAll(/^```(tsx?)\n([\s\S]*?)^```$/gm), (m) => [m[1], m[2]]),
      )
    }
    const start = await snippets('README.md')
    assert.deepEqual(await snippets('README.zh-CN.md'), start)
    await cp(join(root, 'tsconfig.json'), join(starter, 'tsconfig.json'))
    await write(
      'starter/index.html',
      '<div id="app"></div><script type="module" src="/src/main.tsx"></script>',
    )
    await write('starter/vite.config.ts', start.ts)
    await write('starter/src/main.tsx', start.tsx)
    bin('fict-i18n', 'check', '--root', starter, '--strict')
    bin('tsc', '--noEmit', '-p', starter)
    bin('vite', 'build', starter)
    const demo = await preview({
      root: starter,
      configFile: false,
      preview: opts,
      logLevel: 'error',
    })
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(8000)
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.goto(demo.resolvedUrls.local[0])
      await page.getByRole('heading', { name: 'Welcome, Lin!' }).waitFor()
      await page.getByRole('button', { name: '1 item' }).click()
      await page.getByRole('button', { name: '2 items' }).waitFor()
      await page.getByRole('button', { name: 'English / 中文' }).click()
      await page.getByRole('heading', { name: '欢迎，Lin！' }).waitFor()
      await page.getByRole('button', { name: '共 2 项' }).waitFor()
      assert.equal(await page.getAttribute('html', 'lang'), 'zh-CN')
      assert.deepEqual(errors, [])
      await page.close()
      console.log(
        'README starter passed · generated catalogs, types, production counter and locale switch',
      )
    } finally {
      await new Promise((resolve) => demo.httpServer.close(resolve))
    }
    for (const production of [true, false]) {
      const server = production
        ? await preview({ root, preview: opts, logLevel: 'error' })
        : await createServer({ root, server: opts, logLevel: 'error' })
      if (!production) await server.listen()
      try {
        const page = await browser.newPage({ locale: 'en-US' })
        page.setDefaultTimeout(8000)
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        await page.goto(server.resolvedUrls.local[0])
        await page.getByRole('heading', { name: 'Pocket notebook' }).waitFor()
        await page.locator('input').fill('Keep me')
        await page.getByRole('button', { name: 'Add one' }).click()
        await page.getByRole('button', { name: '中文' }).click()
        await page.getByText(/2 本 · .*24.00/).waitFor()
        if (!production) {
          const file = 'locales/zh-CN/common.json'
          const dict = JSON.parse(await readFile(join(root, file), 'utf8'))
          await write(file, JSON.stringify({ ...dict, title: '修改后' }))
          await page.getByRole('heading', { name: '修改后' }).waitFor()
        }
        assert.equal(await page.locator('input').inputValue(), 'Keep me')
        assert.deepEqual(errors, [])
        await page.close()
      } finally {
        if (production) await new Promise((resolve) => server.httpServer.close(resolve))
        else await server.close()
      }
    }
  } finally {
    await browser.close()
  }
  console.log(
    'Packed consumer passed · Node ' +
      process.versions.node +
      ', TS ' +
      ts +
      ', Vite ' +
      vite +
      ', single Fict runtime',
  )
} finally {
  await rm(root, { recursive: true, force: true })
}
