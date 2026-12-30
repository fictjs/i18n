import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { releasePlan, validateVersion } from '../scripts/release.mjs'

function manifests(version) {
  return ['i18n', 'tools'].map((dir) => ({
    ...JSON.parse(readFileSync('packages/' + dir + '/package.json', 'utf8')),
    version,
  }))
}

function published(tag, prerelease = false) {
  return { action: 'published', release: { tag_name: tag, prerelease } }
}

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
