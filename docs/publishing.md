# Publishing Fict i18n

[Publish to npm](../.github/workflows/npm-publish.yml) ships `@fictjs/i18n` and `@fictjs/i18n-tools` together. The private workspace and examples are excluded. The workflow never edits versions or creates tags.

| GitHub action                                            | npm behavior                                                                                |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Run **Publish to npm** manually                          | Build, test, run `npm publish --dry-run` and upload the tarballs. No publishing permission. |
| Publish a release such as `v0.1.1`                       | Publish both packages with the `latest` tag.                                                |
| Publish a prerelease such as `v0.2.0-rc.1`               | Publish both packages with the `next` tag. Select **Set as a pre-release** on GitHub.       |
| Push a commit or tag, save a draft or edit release notes | No npm release.                                                                             |

## Configure npm once per package

1. Land `.github/workflows/npm-publish.yml` on `main` and run the workflow manually on the intended commit. Inspect the two archives from the run. A preview can run before registration and will warn about missing package names or login credentials.
2. Confirm both package names exist on the public npm registry and that you control them. For new names, see [first-time registration](#first-time-registration).
3. In **Settings → Trusted Publisher → GitHub Actions** for **each** package, enter the following [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) settings.

   | Field                | Value                                                                                                              |
   | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
   | Organization or user | `fictjs`                                                                                                           |
   | Repository           | `i18n`                                                                                                             |
   | Workflow filename    | `npm-publish.yml`                                                                                                  |
   | Environment name     | Leave empty                                                                                                        |
   | Allowed actions      | Enable `npm publish`. The default stage-only permission is insufficient. The workflow does not use `npm dist-tag`. |

4. Complete the first successful publish within npm's two-day validation window. If the configuration expires, recreate it. A manual preview cannot validate OIDC.

No npm token or GitHub environment is needed. Only the publish job can request an OIDC token. It runs on a GitHub-hosted runner with Node 24 and checks for npm 11.5.1 or newer. Restrict who can create release tags and modify the workflow and release scripts.

### First-time registration

For each missing name, a maintainer with write access to `@fictjs` can use [npm staged publishing](https://docs.npmjs.com/staged-publishing/) with npm 11.15+ and Node 22.14+. Staging a new name creates a **public** `0.0.0-stage` placeholder. The [staged version is reserved](https://docs.npmjs.com/cli/v11/commands/npm-stage/), so use a separate bootstrap version to keep the intended release version free.

The following optional command **writes to npm**. Run it only for missing names while signed in to the correct account. Change `name` to `@fictjs/i18n-tools` for the other package.

```sh
name=@fictjs/i18n
registration=$(mktemp -d) &&
  printf '{"name":"%s","version":"0.0.0-bootstrap.0","repository":{"type":"git","url":"git+https://github.com/fictjs/i18n.git"}}\n' "$name" > "$registration/package.json" &&
  npm stage publish "$registration" --registry=https://registry.npmjs.org/ --access public --tag bootstrap --ignore-scripts
```

Leave the bootstrap stage unapproved. Check that both package pages are visible, then configure both Trusted Publishers. Once the real release succeeds, reject the unused bootstrap stage from npm.

## Release a version

1. Set the **same** version in [the runtime](../packages/i18n/package.json) and [the tools](../packages/tools/package.json). Keep `workspace:^` in the tools manifest. Use canonical SemVer without build metadata.
2. Commit and push the version changes, then check [CI](../.github/workflows/ci.yml) and the manual preview for the intended commit.
3. Create a GitHub Release at that commit. Use the exact tag `v` followed by the version, and match the prerelease checkbox to the version. Publishing the release starts the workflow.
4. Check both packages on npm for the expected version, tag and provenance. For a prerelease, substitute `next` for `latest` below.

```sh
npm view @fictjs/i18n@latest version dist.integrity dist.attestations
npm view @fictjs/i18n-tools@latest version dist.integrity dist.attestations dependencies
```

Publish the two verified archives through the workflow. Running `npm publish` or `npm stage publish` from a workspace directory bypasses pnpm's conversion of `workspace:^` to a public semver range. The source packages guard against this with `prepublishOnly`. pnpm strips this hook when it creates the release archives.

## Preview locally

Use Node 24 and pnpm 9.1.1 in a clean checkout. The temporary directory must be empty.

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm check
pnpm coverage
pnpm size
pnpm exec playwright install chromium
archives=$(mktemp -d)
pnpm release:pack "$archives"
VITE_VERSION=7.3.8 pnpm test:pack "$archives"
VITE_VERSION=8.4.6 pnpm test:pack "$archives"
node scripts/publish.mjs --dry-run "$archives"
```

## Recover a failed release

The prepare job packs once with pnpm, validates the rewritten dependency and tests those archives. The publish job downloads the same artifact by ID, checks its digest and compares both packages against the registry before writing. It publishes the runtime first and waits for the expected npm tag and SHA-512 integrity before publishing the tools. The public registry cannot confirm your Trusted Publisher permissions in advance.

npm can accept a package and spend several minutes [scanning it before publication](https://github.blog/changelog/2026-07-28-npm-publish-time-malware-scanning-and-dual-use-metadata/). The workflow allows 20 minutes per package for verification, including retries of transient registry reads. Each upload runs once. If verification times out after npm accepted a publish, wait until the version and tag are public and compare `dist.integrity` with the workflow's SHA-512 before retrying.

Fix any configuration errors and **re-run failed jobs** on the same GitHub Actions run. The archives are retained for seven days. If they expire, re-run all jobs at the same commit. Identical versions with matching integrity and tags are skipped. A different tarball, an unexpected tag or a newer version on the target channel stops the release. Investigate a tag discrepancy on npm before retrying. Ship changed bytes under a new version.
