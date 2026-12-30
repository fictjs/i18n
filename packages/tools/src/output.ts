import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { relative, sep, resolve } from 'node:path'
import { localPath, type ResolvedConfig } from './config.js'

export type Artifacts = Map<string, string>
const manifest = '.fict-i18n.json'
export function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

async function stat(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
}

/** Never follow links or remove unrelated user files, even when a generated directory is reused. */
export async function writeArtifacts(config: ResolvedConfig, files: Artifacts, typesOnly = false) {
  const { root, output } = config
  localPath(root, output)
  const checked = new Set<string>()
  async function destination(name: string) {
    if (
      name.split('/').some((part) => !part || part === '.' || part === '..' || part.includes('\\'))
    )
      throw new Error('Invalid artifact name: ' + name)
    const path = localPath(output, name)
    let dir = root
    for (const part of relative(root, path).split(sep).slice(0, -1)) {
      dir = resolve(dir, part)
      if (checked.has(dir)) continue
      const info = await stat(dir)
      if (info && !info.isDirectory())
        throw new Error('Expected a directory without symlinks: ' + dir)
      if (!info) await mkdir(dir)
      checked.add(dir)
    }
    const info = await stat(path)
    if (info && !info.isFile()) throw new Error('Expected a regular file: ' + path)
    return { path, content: info ? await readFile(path, 'utf8') : undefined }
  }
  const index = await destination(manifest)
  const previous: Record<string, string> = Object.create(null)
  if (index.content !== undefined) {
    const state = JSON.parse(index.content)
    if (
      state?.version !== 1 ||
      !state.files ||
      typeof state.files !== 'object' ||
      Array.isArray(state.files)
    )
      throw new Error('Invalid i18n output manifest')
    Object.assign(previous, state.files)
  }
  const current: Record<string, string> = Object.create(null)
  const writes = new Map<string, string>()
  const remove: string[] = []
  const targets = new Set([...Object.keys(previous), ...files.keys()])
  const seen = new Set<string>()
  for (const name of [...targets].sort()) {
    if (name === manifest || seen.has(name.toLowerCase()))
      throw new Error('Conflicting output filename: ' + name)
    seen.add(name.toLowerCase())
    if (typesOnly && !name.endsWith('.d.ts')) {
      if (previous[name]) current[name] = previous[name]
      continue
    }
    const { path, content } = await destination(name)
    const next = files.get(name)
    if (content !== undefined && content !== next && digest(content) !== previous[name])
      throw new Error('Refusing to overwrite or delete a modified file: ' + path)
    if (next === undefined) {
      if (content !== undefined) remove.push(path)
    } else {
      current[name] = digest(next)
      if (content !== next) writes.set(path, next)
    }
  }
  const json = JSON.stringify({ version: 1, files: current }, null, 2) + '\n'
  if (json !== index.content) writes.set(index.path, json)
  // Stage writes first. Keep the manifest last so readers always see complete files.
  const staged = new Map<string, string>()
  try {
    for (const [path, text] of writes) {
      const temp = path + '.' + randomUUID() + '.tmp'
      await writeFile(temp, text, { flag: 'wx' })
      staged.set(path, temp)
    }
    for (const [path, temp] of staged) if (path !== index.path) await rename(temp, path)
    for (const path of remove) await rm(path)
    if (staged.has(index.path)) await rename(staged.get(index.path)!, index.path)
  } finally {
    for (const temp of staged.values()) await rm(temp, { force: true })
  }
  return { written: [...writes.keys()].filter((path) => path !== index.path), removed: remove }
}
