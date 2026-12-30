# Contributing

Use Node 22.18+ and pnpm 9.1.1. The workspace defaults to Node 24. Install from the project root.

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm check
pnpm coverage
pnpm size
```

`pnpm check` builds both packages, checks implementation and consumer types, smoke-tests the runtime, tests release safeguards, runs ESLint and Prettier, then runs Vitest. Build before running individual scripts so that the package exports and Fict metadata exist. Run `pnpm test:types:ts53` to check the runtime declarations with TypeScript 5.3.3 in addition to the workspace compiler. `pnpm test` rebuilds before Vitest. Coverage resolves public imports to source and runs separate project and runtime thresholds. Use `pnpm format` to format changes.

## Layout

- [packages/i18n](packages/i18n) contains the runtime, compiler reader contracts and optional entry points. Keep build-only dependencies out of this package. The core entry must stay independent of Fict and the DOM.
- [packages/tools](packages/tools) owns source scanning, validation, generation, the executable and the optional Vite plugin. Start with `compileProject` for one build. `createProjectCompiler` owns reusable input parsing for development.
- [scripts/build.mjs](scripts/build.mjs) emits ESM and declarations for both packages and mirrors the runtime graph for CommonJS. [Metadata generation](scripts/metadata.mjs) compares the installed Fict compiler output with the checked-in reader contracts before emitting compatible metadata.
- [test](test) covers behavior, compiler output and diagnostics. [test-dts](test-dts) exercises public declaration files and intentional type errors. Keep new regressions close to their responsible module.

## End-to-end checks

```sh
pnpm exec playwright install chromium firefox webkit
pnpm test:browser
pnpm test:hmr
pnpm test:example
pnpm test:kit
pnpm test:pack
VITE_VERSION=7.3.8 pnpm test:pack
```

On a Linux CI image use `playwright install --with-deps`. The browser suite uses local HTTP servers. It checks client rendering, strict hydration, streamed HTML, request counts, focus, selection and rich children in Chromium, Firefox and WebKit. The other suites use Chromium for Vite development, production, single-language output, Kit navigation and independent consumers. Package tests require network access or a populated npm cache.

The [CI workflow](.github/workflows/ci.yml) checks Node 22.18, 24 and 26 and includes a separate runtime-only check on Node 18. Run [the performance scripts](docs/performance.md) when changing the interpreter, catalog storage, generated types or bundling.

## Test the packages locally

Run these commands from a built checkout. Use pnpm to pack the tools workspace dependency as a normal semver dependency. Both archives are needed in an external application before a registry release.

```sh
pnpm build
archives=$(mktemp -d)
pnpm release:pack "$archives"
```

Install the two tarballs together in a disposable Fict 0.40 project. Adjust the directory and file versions to your checkout.

```sh
npm install --strict-peer-deps /path/to/fictjs-i18n-0.1.1.tgz /path/to/fictjs-i18n-tools-0.1.1.tgz
npm ls @fictjs/runtime
npx --no-install fict-i18n --help
```

`pnpm test:pack "$archives"` tests the prepared files. Omit the directory to pack fresh copies. The test automates the external install, confirms one Fict runtime, checks package files, matches ESM and CommonJS exports, compiles consumer types and exercises real applications. Keep the two quick-start examples in the English and Chinese READMEs synchronized. The consumer test reads their Vite config and TSX directly.

## Publishing

Follow the [npm release guide](docs/publishing.md) for first-time registration, Trusted Publisher settings, previews and recovery. The **Publish to npm** workflow performs a dry run when started manually. Publishing a GitHub Release triggers publication of the runtime and then the tools.
