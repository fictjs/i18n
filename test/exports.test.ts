import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'

const require = createRequire(import.meta.url)
for (const pkg of ['i18n', 'tools']) {
  const dir = resolve('packages', pkg)
  const manifest = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'))
  test(`${pkg} ships all declared entry points and types`, async () => {
    function check(target: string | object) {
      if (typeof target === 'string') expect(existsSync(resolve(dir, target)), target).toBe(true)
      else Object.values(target).forEach(check)
    }
    check(manifest.exports)
    for (const target of Object.values(manifest.exports) as {
      import: { default: string }
      require: { default: string }
    }[]) {
      if (pkg !== 'i18n') continue
      const esm = await import(pathToFileURL(resolve(dir, target.import.default)).href)
      const cjs = require(resolve(dir, target.require.default))
      expect(Object.keys(cjs).sort()).toEqual(Object.keys(esm).sort())
    }
  })
}
