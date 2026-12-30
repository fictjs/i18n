import { mkdtemp, mkdir, writeFile, rm, readFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, onTestFinished } from 'vitest'
import { resolveConfig } from '../packages/tools/src'
import { writeArtifacts } from '../packages/tools/src/output'

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'fict-artifacts-'))
  onTestFinished(() => rm(root, { force: true, recursive: true }))
  return resolveConfig({ sourceLocale: 'en', locales: ['en'], output: 'gen' }, root)
}

it('updates only changed files while leaving unrelated assets and runtime code intact on typegen', async () => {
  const config = await setup()
  const files = new Map([
    ['en/common.js', 'code'],
    ['index.d.ts', 'type'],
  ])
  const js = join(config.output, 'en/common.js')
  const user = join(config.output, 'extra.js')
  expect((await writeArtifacts(config, files)).written).toHaveLength(2)
  await writeFile(user, 'keep')
  expect(await writeArtifacts(config, files)).toEqual({ written: [], removed: [] })
  await writeArtifacts(config, new Map([['index.d.ts', 'new']]), true)
  expect(await readFile(js, 'utf8')).toBe('code')
  expect((await writeArtifacts(config, new Map())).removed).toContain(js)
  expect(await readFile(user, 'utf8')).toBe('keep')
})
it('preflights all changes, refusing to clobber manual edits or follow links', async () => {
  const c = await setup()
  const f = join(c.output, 'z.js')
  const a = join(c.output, 'a.js')
  await writeArtifacts(
    c,
    new Map([
      ['a.js', 'first'],
      ['z.js', 'last'],
    ]),
  )
  await writeFile(f, 'edited')
  await expect(writeArtifacts(c, new Map([['a.js', 'new']]))).rejects.toThrow('modified file')
  expect(await readFile(a, 'utf8')).toBe('first')
  await expect(writeArtifacts(c, new Map([['../escape', 'a']]))).rejects.toThrow('Invalid artifact')
  const other = join(c.root, 'other')
  await mkdir(other)
  await symlink(other, join(c.output, 'x'), 'dir')
  await expect(writeArtifacts(c, new Map([['x/a.js', 'code']]))).rejects.toThrow('symlinks')
  await symlink(f, join(c.output, 'alias.js'), 'file')
  await expect(writeArtifacts(c, new Map([['alias.js', 'edited']]))).rejects.toThrow('regular file')
})
