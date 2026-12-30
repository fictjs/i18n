import { emitMetadata } from './metadata.mjs'
import { execFileSync } from 'node:child_process'
import { chmodSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
for (const name of ['i18n', 'tools']) {
  const dir = join(root, 'packages', name)
  const dist = join(dir, 'dist')
  rmSync(dist, { force: true, recursive: true })
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', dir], {
    stdio: 'inherit',
  })
  if (name === 'tools') {
    chmodSync(join(dist, 'cli.js'), 0o755)
    continue
  }
  emitMetadata(dir, 'index', 'hooks')
  emitMetadata(dir, 'format', 'format-hooks')
  emitMetadata(dir, 'lite', 'lite')

  // Mirror the ESM module graph so every entry shares one context per format.
  for (const file of readdirSync(dist, { recursive: true })) {
    if (!/\.(js|d\.ts)$/.test(file)) continue
    const path = join(dist, file)
    const src = readFileSync(path, 'utf8').replace(/(['"])(\.{1,2}\/[^'"]+)\.js\1/g, '$1$2.cjs$1')
    if (file.endsWith('.js')) {
      writeFileSync(
        path.slice(0, -3) + '.cjs',
        transformSync(src, { format: 'cjs', target: 'es2022' }).code,
      )
    } else {
      writeFileSync(path.slice(0, -3) + '.cts', src)
    }
  }
}
