import { build } from 'esbuild'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'
import { compileProject, messageExportName } from '../packages/tools/src'
import { fixture } from './fixture'
it('escapes reserved exports without ambiguity', () => {
  const names = ['hi', 'x.1', 'x$2e$1', 'then', 'default', '0', '🦅', '__proto__']
  expect(new Set(names.map(messageExportName)).size).toBe(names.length)
  expect(messageExportName('hi')).toBe('hi')
  expect(messageExportName('then')).not.toBe('then')
})
it('lets a real bundler remove unreferenced messages, interpreter code and all Fict dependencies', async () => {
  const { root, config, put } = await fixture()
  config.compiler = { mode: 'module' }
  const entry = {
    hello: 'Hi {name}',
    more: 'Do not include',
    items: '{count,plural,one {one} other {# items}}',
    terms: 'A <link>test</link>',
    then: 'importable',
    'foo.bar': 'nested',
  }
  for (const locale of config.locales) await put('locales/' + locale + '/common.json', entry)
  const result = await compileProject({ root, config })
  expect(result.ok).toBe(true)
  const file = join(result.project.config.output, 'messages/en/common.js')
  const mod = await import(/* @vite-ignore */ pathToFileURL(file).href)
  expect(mod.hello({ name: 'Bo' })).toBe('Hi Bo')
  expect(() => mod.hello({})).toThrow('Invalid translation value')
  expect(mod.items({ count: 1 })).toBe('one')
  expect(mod.items({ count: 20 })).toBe('20 items')
  expect(mod.terms({ link: (x: string[]) => x.join('').toUpperCase() })).toEqual(['A ', 'TEST'])
  expect(mod[messageExportName('foo.bar')]()).toBe('nested')
  const bundle = await build({
    stdin: { contents: 'export {hello} from "./common.js"', resolveDir: join(file, '..') },
    write: false,
    bundle: true,
    minify: true,
    format: 'esm',
  })
  const js = bundle.outputFiles[0]!.text
  expect(js).toContain('Hi ')
  expect(js).not.toMatch(/Do not include|items|Intl|fictjs/)
  expect(js.length).toBeLessThan(450)
})
