import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Keep the publish runner independent of the workspace dependency tree.
const packages = [
  { dir: 'packages/i18n', name: '@fictjs/i18n' },
  { dir: 'packages/tools', name: '@fictjs/i18n-tools' },
]

export function validateVersion(version) {
  // npm strips build metadata. Reject it so a Git tag always identifies one npm version.
  assert.equal(typeof version, 'string')
  const match = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(version)
  assert.ok(match && version.length <= 256, 'Expected a canonical npm version')
  const core = match[1].split('.')
  const pre = match[2]?.split('.') ?? []
  assert.ok(
    core.every((n) => Number.isSafeInteger(Number(n))),
    'Version component too large',
  )
  assert.ok(![...core, ...pre].some((n) => /^0\d+$/.test(n)), 'Invalid leading zero')
  return { core, pre }
}

export function releasePlan(manifests, event) {
  const version = manifests[0].version
  validateVersion(version)
  const prerelease = version.includes('-')
  if (event !== undefined) {
    assert.equal(event.action, 'published')
    assert.equal(event.release.tag_name, 'v' + version, 'Release tag must match both packages')
    assert.equal(
      event.release.prerelease,
      prerelease,
      'GitHub prerelease flag must match the version',
    )
  }

  const entries = packages.map(({ dir, name }, index) => {
    const manifest = manifests[index]
    assert.equal(manifest.name, name)
    assert.equal(manifest.version, version, 'Release both packages at the same version')
    assert.ok(!manifest.private, name + ' must be public')
    assert.deepEqual(manifest.publishConfig, { access: 'public' })
    assert.equal(manifest.repository.url, 'git+https://github.com/fictjs/i18n.git')
    assert.equal(manifest.repository.directory, dir)
    const filename = name.slice(1).replace('/', '-') + '-' + version + '.tgz'
    return { dir, name, filename, manifest }
  })
  assert.equal(manifests[1].dependencies['@fictjs/i18n'], 'workspace:^')
  return { version, tag: prerelease ? 'next' : 'latest', entries }
}

export function readRelease(directory, { pack = false } = {}) {
  const event =
    process.env.GITHUB_EVENT_NAME === 'release'
      ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
      : undefined
  const manifests = packages.map(({ dir }) =>
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')),
  )
  const { version, tag, entries } = releasePlan(manifests, event)
  const destination = resolve(directory)
  if (pack) {
    mkdirSync(destination, { recursive: true })
    assert.deepEqual(readdirSync(destination), [], 'Pack into an empty release directory')
    for (const { dir } of entries) {
      execFileSync('pnpm', ['pack', '--pack-destination', destination], {
        cwd: dir,
        stdio: 'inherit',
      })
    }
  }

  assert.deepEqual(readdirSync(destination).sort(), entries.map((entry) => entry.filename).sort())
  const archives = entries.map(({ name, filename, manifest }) => {
    const file = join(destination, filename)
    const packed = execFileSync('tar', ['-xOf', file, 'package/package.json'], { encoding: 'utf8' })
    // pnpm strips the source-only lifecycle guard and rewrites the tools dependency.
    delete manifest.scripts.prepublishOnly
    if (name === '@fictjs/i18n-tools') manifest.dependencies['@fictjs/i18n'] = '^' + version
    assert.doesNotMatch(packed, /workspace:/)
    assert.deepEqual(JSON.parse(packed), manifest)
    const paths = execFileSync('tar', ['-tf', file], { encoding: 'utf8' }).split('\n')
    for (const entry of [manifest.main, manifest.types, ...Object.values(manifest.bin ?? {})]) {
      assert.ok(
        paths.includes('package/' + entry.replace(/^\.\//, '')),
        'Missing ' + entry + ' in ' + name,
      )
    }
    const integrity = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')
    console.log(name + '@' + version, tag, integrity)
    return { name, file, integrity }
  })
  const digest = createHash('sha256')
    .update(archives.map((a) => a.integrity).join('\n'))
    .digest('hex')
  return { version, tag, archives, digest }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 3, 'Usage: pnpm release:pack <empty-directory>')
  const { digest } = readRelease(process.argv[2], { pack: true })
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, 'digest=' + digest + '\n')
}
