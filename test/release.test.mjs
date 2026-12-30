import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { devNull } from 'node:os'
import { test } from 'node:test'
import { releasePlan, validateVersion } from '../scripts/release.mjs'
import { newer, publishRelease, verifyPublisher } from '../scripts/publish.mjs'

function manifests(version) {
  return ['i18n', 'tools'].map((dir) => ({
    ...JSON.parse(readFileSync('packages/' + dir + '/package.json', 'utf8')),
    version,
  }))
}

function published(tag, prerelease = false) {
  return { action: 'published', release: { tag_name: tag, prerelease } }
}

test('npm refuses a direct source-directory publish before contacting the registry', () => {
  for (const cwd of ['packages/i18n', 'packages/tools']) {
    const result = spawnSync(
      'npm',
      [
        'publish',
        '--dry-run',
        '--offline',
        '--ignore-scripts=false',
        '--userconfig',
        devNull,
        '--registry=http://127.0.0.1:1/',
      ],
      { cwd, encoding: 'utf8' },
    )
    assert.equal(result.status, 1, cwd)
    assert.match(
      result.stdout + result.stderr,
      /Publish the verified tarballs through a GitHub Release/,
    )
  }
})

test('a single release tag names both packages in dependency order', () => {
  const release = releasePlan(manifests('0.1.0'), published('v0.1.0'))
  assert.equal(release.tag, 'latest')
  assert.deepEqual(
    release.entries.map((p) => p.filename),
    ['fictjs-i18n-0.1.0.tgz', 'fictjs-i18n-tools-0.1.0.tgz'],
  )
  assert.equal(releasePlan(manifests('1.0.0-rc.1'), published('v1.0.0-rc.1', true)).tag, 'next')
})

test('GitHub release metadata must agree with the manifests', () => {
  for (const event of [
    published('0.1.0'),
    published('v0.1.1'),
    published('v0.1.0', true),
    { ...published('v0.1.0'), action: 'edited' },
  ])
    assert.throws(() => releasePlan(manifests('0.1.0'), event))
  assert.throws(() => releasePlan(manifests('1.0.0-beta.2'), published('v1.0.0-beta.2')))
})

test('reject noncanonical or ambiguous versions', () => {
  for (const version of [
    'v1.0.0',
    '1.0',
    '1.02.3',
    '1.0.0-rc.01',
    '1.0.0-rc..2',
    '1.0.0+build',
    '1.2.3\n',
    '1.2.3/other',
    '9007199254740992.2.3',
  ])
    assert.throws(() => validateVersion(version), version)
  validateVersion('1.0.0-0a.0.x-y')
})

test('reject a private, renamed, misdirected or mismatched package before packing', () => {
  for (const change of [
    { version: '0.2.0' },
    { private: true },
    { name: '@other/i18n-tools' },
    { repository: { url: 'git+https://github.com/other/i18n.git' } },
    { publishConfig: { access: 'public', registry: 'https://example.com' } },
    { dependencies: { '@fictjs/i18n': '*' } },
  ]) {
    const source = manifests('0.1.0')
    Object.assign(source[1], change)
    assert.throws(() => releasePlan(source))
  }
})

test('compare semver precedence when protecting a dist-tag from rollback', () => {
  const order = [
    '0.0.0-stage',
    '0.0.0',
    '0.9.0',
    '0.10.0',
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.beta',
    '1.0.0-beta',
    '1.0.0-beta.2',
    '1.0.0-beta.11',
    '1.0.0-rc.1',
    '1.0.0',
  ]
  for (const [i, a] of order.entries())
    for (const [j, b] of order.entries()) assert.equal(newer(a, b), i > j, a + ' > ' + b)
})

const release = {
  version: '0.1.0',
  digest: 'tested-digest',
  tag: 'latest',
  archives: [
    { name: '@fictjs/i18n', file: 'runtime.tgz', integrity: 'sha512-runtime' },
    { name: '@fictjs/i18n-tools', file: 'tools.tgz', integrity: 'sha512-tools' },
  ],
}
const [runtime, tools] = release.archives

test('publishing requires the expected release, tested artifacts and GitHub OIDC', () => {
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'fictjs/i18n',
    GITHUB_EVENT_NAME: 'release',
    GITHUB_REF: 'refs/tags/v0.1.0',
    EXPECTED_DIGEST: release.digest,
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.com',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'example',
  }
  verifyPublisher(release, env)
  for (const [key, value] of Object.entries({
    GITHUB_ACTIONS: 'false',
    GITHUB_REPOSITORY: 'fork/i18n',
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: 'refs/heads/main',
    EXPECTED_DIGEST: 'tampered',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: '',
    ACTIONS_ID_TOKEN_REQUEST_URL: '',
    NODE_AUTH_TOKEN: 'example',
    NPM_TOKEN: 'example',
    NPM_ID_TOKEN: 'example',
  }))
    assert.throws(() => verifyPublisher(release, { ...env, [key]: value }), key)
})

function metadata(archive, latest = '0.1.0') {
  return {
    'dist-tags': { latest },
    versions: archive ? { '0.1.0': { dist: { integrity: archive.integrity } } } : {},
  }
}

const registered = metadata(null, '0.0.0-stage')

function registry(get) {
  const writes = []
  let elapsed = 0
  return {
    writes,
    dryRun: false,
    get,
    publish: (file, tag, dryRun) => writes.push({ file, tag, dryRun }),
    now: () => elapsed,
    wait: (ms) => {
      elapsed += ms
    },
  }
}

test('preflight stops before publishing the runtime on any tools conflict', async () => {
  for (const [data, problem] of [
    [null, /Register both/],
    [metadata(runtime), /Different tarball/],
    [metadata(tools, '0.0.1'), /expected latest/],
    [metadata(null, '0.2.0'), /Refusing/],
    [Object.assign(new Error('HTTP 503'), { status: 503 }), /HTTP 503/],
  ]) {
    const npm = registry((name) => {
      if (name === runtime.name) return registered
      if (data instanceof Error) throw data
      return data
    })
    await assert.rejects(publishRelease(release, npm), problem)
    assert.deepEqual(npm.writes, [])
    assert.equal(npm.now(), 0)
  }
})

test('only dry runs can preview unregistered packages', async () => {
  const npm = registry(() => null)
  await publishRelease(
    { ...release, tag: 'next', version: '0.1.0-beta.1' },
    { ...npm, dryRun: true },
  )
  assert.deepEqual(npm.writes, [
    { file: runtime.file, tag: 'next', dryRun: true },
    { file: tools.file, tag: 'next', dryRun: true },
  ])
})

test('verify registry visibility and integrity in dependency order', async () => {
  const responses = [
    [runtime, registered],
    [tools, registered],
    [runtime, registered],
    [runtime, metadata(runtime)],
    [tools, metadata(tools)],
  ]
  const npm = registry((name) => {
    const [expected, data] = responses.shift()
    assert.equal(name, expected.name)
    if (name === runtime.name && npm.writes.length) assert.equal(npm.writes.length, 1)
    return data
  })
  await publishRelease(release, npm)
  assert.equal(responses.length, 0)
  assert.deepEqual(npm.writes, [
    { file: runtime.file, tag: 'latest', dryRun: false },
    { file: tools.file, tag: 'latest', dryRun: false },
  ])
})

test('wait for several minutes of npm processing separately for each package', async () => {
  const processingTime = 15 * 60_000
  const npm = registry((name) => {
    const archive = name === runtime.name ? runtime : tools
    const published = npm.writes.find((write) => write.file === archive.file)
    if (!published || npm.now() - published.at < processingTime) return registered
    return metadata(archive)
  })
  npm.publish = (file) => npm.writes.push({ file, at: npm.now() })
  await publishRelease(release, npm)
  assert.deepEqual(
    npm.writes.map((write) => write.file),
    [runtime.file, tools.file],
  )
  assert.ok(npm.writes[1].at >= processingTime)
  assert.ok(npm.now() - npm.writes[1].at >= processingTime)
})

test('retry only transient registry reads after a publish without resubmitting', async () => {
  const errors = [
    new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }),
    new DOMException('Request timed out', 'TimeoutError'),
    Object.assign(new Error('HTTP 429'), { status: 429 }),
    Object.assign(new Error('HTTP 503'), { status: 503 }),
  ]
  const npm = registry((name) => {
    if (!npm.writes.length) return registered
    if (errors.length) throw errors.shift()
    return metadata(name === runtime.name ? runtime : tools)
  })
  await publishRelease(release, npm)
  assert.equal(errors.length, 0)
  assert.ok(npm.now() > 0)
  assert.deepEqual(
    npm.writes.map((w) => w.file),
    [runtime.file, tools.file],
  )
})

test('include network time and persistent read failures in the verification deadline', async () => {
  const npm = registry((name, timeout) => {
    if (!npm.writes.length) return registered
    assert.equal(name, runtime.name)
    assert.ok(timeout > 0 && timeout <= 15_000)
    npm.wait(Math.min(11_000, timeout))
    throw new DOMException('Request timed out', 'TimeoutError')
  })
  await assert.rejects(publishRelease(release, npm), /Timed out verifying/)
  assert.equal(npm.now(), 20 * 60_000)
  assert.equal(npm.writes.length, 1)
})

test('stop immediately on a permanent registry error after a publish', async () => {
  const npm = registry(() => {
    if (!npm.writes.length) return registered
    throw Object.assign(new Error('HTTP 403'), { status: 403 })
  })
  await assert.rejects(publishRelease(release, npm), /HTTP 403/)
  assert.equal(npm.now(), 0)
  assert.equal(npm.writes.length, 1)
})

test('never publish dependent tools if the runtime is unavailable or corrupted', async () => {
  for (const data of [registered, metadata(tools)]) {
    const npm = registry(() => (npm.writes.length ? data : registered))
    const unavailable = data === registered
    await assert.rejects(
      publishRelease(release, npm),
      unavailable ? /Timed out/ : /Different tarball/,
    )
    assert.equal(npm.now(), unavailable ? 20 * 60_000 : 0)
    assert.deepEqual(
      npm.writes.map((w) => w.file),
      [runtime.file],
    )
  }
})

test('a retry skips only matching published artifacts and completes a partial release', async () => {
  let ready = false
  const npm = registry((name) => {
    if (name === runtime.name) return metadata(runtime)
    return ready || npm.writes.length ? metadata(tools) : registered
  })
  await publishRelease(release, npm)
  assert.deepEqual(
    npm.writes.map((w) => w.file),
    [tools.file],
  )
  ready = true
  npm.writes.length = 0
  await publishRelease(release, npm)
  assert.deepEqual(npm.writes, [])
})
