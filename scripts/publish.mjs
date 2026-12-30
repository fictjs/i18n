import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { devNull } from 'node:os'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { readRelease, validateVersion } from './release.mjs'

const registry = 'https://registry.npmjs.org/'
const requestTimeoutMs = 15_000
const pollIntervalMs = 15_000
const verificationTimeoutMs = 20 * 60_000

// Compare validated SemVer identifiers without installing dependencies in the OIDC job.
export function newer(a, b) {
  const left = validateVersion(a)
  const right = validateVersion(b)
  for (let i = 0; i < 3; i++) {
    if (left.core[i] !== right.core[i]) return Number(left.core[i]) > Number(right.core[i])
  }
  if (!left.pre.length || !right.pre.length) return left.pre.length < right.pre.length
  for (let i = 0; i < Math.min(left.pre.length, right.pre.length); i++) {
    const x = left.pre[i]
    const y = right.pre[i]
    if (x === y) continue
    const xNumeric = /^\d+$/.test(x)
    const yNumeric = /^\d+$/.test(y)
    if (xNumeric !== yNumeric) return yNumeric
    return xNumeric ? BigInt(x) > BigInt(y) : x > y
  }
  return left.pre.length > right.pre.length
}

export function verifyPublisher({ version, digest }, env) {
  assert.equal(env.GITHUB_ACTIONS, 'true')
  assert.equal(env.GITHUB_REPOSITORY, 'fictjs/i18n')
  assert.equal(env.GITHUB_EVENT_NAME, 'release')
  assert.equal(env.GITHUB_REF, 'refs/tags/v' + version)
  assert.equal(env.EXPECTED_DIGEST, digest, 'Release archives differ from the tested artifacts')
  assert.ok(
    env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
    'Missing GitHub OIDC permission',
  )
  assert.ok(!env.NODE_AUTH_TOKEN && !env.NPM_TOKEN && !env.NPM_ID_TOKEN, 'Use GitHub OIDC only')
}

async function lookup(name, timeoutMs = requestTimeoutMs) {
  const response = await fetch(new URL(name.replace('/', '%2f'), registry), {
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
    redirect: 'error',
  })
  if (response.status === 404) return null
  if (!response.ok) {
    const error = new Error('Cannot check ' + name + ' on npm (HTTP ' + response.status + ')')
    throw Object.assign(error, { status: response.status })
  }
  const data = await response.json()
  assert.equal(data.name, name)
  return data
}

function inspect({ name, integrity }, { version, tag }, data) {
  const current = data['dist-tags'][tag]
  if (current && newer(current, version)) {
    throw new Error(
      'Refusing to move ' + name + '@' + tag + ' back from ' + current + ' to ' + version,
    )
  }
  const published = data.versions[version]
  if (!published) return false
  assert.equal(
    published.dist.integrity,
    integrity,
    'Different tarball already published for ' + name + '@' + version,
  )
  return current === version
}

function retryableRead(error) {
  return (
    error.name === 'TimeoutError' ||
    (error instanceof TypeError && error.message === 'fetch failed') ||
    error.status === 408 ||
    error.status === 429 ||
    (error.status >= 500 && error.status < 600)
  )
}

// npm can accept a publish and process it for minutes before it appears on the registry.
// Retry only verification reads. Preflight, publish and integrity errors always stop the job.
async function verifyOnRegistry(
  archive,
  release,
  { get, wait, log, now = () => performance.now() },
) {
  const { name } = archive
  const { version, tag } = release
  const deadline = now() + verificationTimeoutMs
  let nextNotice = 0
  let time = now()
  while (time < deadline) {
    let data
    try {
      data = await get(name, Math.min(requestTimeoutMs, Math.ceil(deadline - time)))
    } catch (error) {
      if (!retryableRead(error)) throw error
      log?.('Temporary npm read error for', name, error.message)
    }
    if (data && inspect(archive, release, data)) return
    time = now()
    if (time >= deadline) break
    if (time >= nextNotice) {
      log?.('Waiting for npm to list', name, version, tag)
      nextNotice = time + 60_000
    }
    await wait(Math.min(pollIntervalMs, deadline - time))
    time = now()
  }
  throw new Error(
    `Timed out verifying ${name}@${version}. Check npm visibility before re-running failed jobs.`,
  )
}

export async function publishRelease(release, npm) {
  const { dryRun, get, publish, log } = npm
  const { version, tag, archives } = release
  const pending = []
  // Check both packages before the first write. A rerun can resume a partial release.
  for (const archive of archives) {
    const { name } = archive
    const data = await get(name)
    if (!data) {
      const message =
        name + ' not found on npm. Register both packages and configure Trusted Publishing first.'
      if (!dryRun) throw new Error(message)
      log?.(message)
    } else if (inspect(archive, release, data)) {
      log?.('Already published', name, version, tag)
      continue
    } else if (data.versions[version]) {
      throw new Error(
        name + '@' + version + ' exists but does not have the expected ' + tag + ' tag',
      )
    }
    pending.push(archive)
  }

  for (const archive of pending) {
    await publish(archive.file, tag, dryRun)
    if (dryRun) continue
    await verifyOnRegistry(archive, release, npm)
    log?.('Verified on npm', archive.name, version, tag)
  }
}

function publish(file, tag, dryRun) {
  execFileSync(
    'npm',
    [
      'publish',
      file,
      '--registry',
      registry,
      '--userconfig',
      devNull,
      '--access',
      'public',
      '--ignore-scripts',
      '--tag',
      tag,
      dryRun ? '--dry-run' : '--provenance',
    ],
    { cwd: dirname(file), stdio: 'inherit' },
  )
}

if (import.meta.main) {
  const [mode, directory] = process.argv.slice(2)
  assert.ok(
    process.argv.length === 4 && ['--dry-run', '--publish'].includes(mode),
    'Usage: node scripts/publish.mjs (--dry-run|--publish) <release-directory>',
  )
  const release = readRelease(directory)
  const dryRun = mode === '--dry-run'
  if (!dryRun) {
    verifyPublisher(release, process.env)
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    assert.equal(head, process.env.GITHUB_SHA, 'Expected the tagged release commit')
    const npm = execFileSync('npm', ['--version'], { cwd: directory, encoding: 'utf8' }).trim()
    assert.ok(!newer('11.5.1', npm), 'Trusted Publishing requires npm 11.5.1 or later')
  }
  await publishRelease(release, { dryRun, get: lookup, publish, wait: delay, log: console.log })
}
