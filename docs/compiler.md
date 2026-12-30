# Catalogs, code generation and Vite

Use Node 22.18 or newer for `@fictjs/i18n-tools`. The CLI and programmatic API share one compiler. The runtime needs only the generated data and platform Intl support.

## Files and commands

Run `pnpm exec fict-i18n init` in the application root. It creates a config and two JSON files. It refuses to overwrite existing inputs. A project can also start from its own files or source descriptors.

```text
fict-i18n.config.ts
locales/
  en/common.json
  en/cart.json
  zh-CN/common.json
  zh-CN/cart.json
src/
  main.tsx
  i18n.generated/
    catalogs.js
    catalogs.d.ts
    types.d.ts
    types/
    chunks/
    .fict-i18n.json
```

| Command                                 | Purpose                                                             |
| --------------------------------------- | ------------------------------------------------------------------- |
| `fict-i18n check --strict`              | Report diagnostics and fail on warnings, without emitting files     |
| `fict-i18n extract > translations.json` | Export source messages, arguments, descriptions, locations and uses |
| `fict-i18n typegen`                     | Write declarations while retaining previous runtime outputs         |
| `fict-i18n compile`                     | Build the runtime data and declarations                             |
| `fict-i18n compile --locale zh-CN`      | Build an application with one selectable locale                     |
| `fict-i18n watch`                       | Compile initially and on changes until SIGINT or SIGTERM            |
| `fict-i18n pseudo --locale ar-XB`       | Print an RTL test dictionary to stdout                              |

Use `--root app` to change the project root. `--config` selects a file relative to that root. `--json` requests machine-readable results. `extract` and `pseudo` already emit JSON. `--strict` fails a compile before writing any files when diagnostics include warnings. In CI, run the compiler before TypeScript reads generated imports.

Keep the output directory dedicated to this compiler. Each build checks the previous manifest, stages updates and replaces only changed files. Stale files owned by the manifest are removed. Modified or unrelated files are protected. Regenerate a clean output directory by moving it aside first if manual edits need to be recovered. Ignore generated files in version control if CI generates them.

## Configuration

```ts
import { defineConfig } from '@fictjs/i18n-tools'

export default defineConfig({
  sourceLocale: 'en',
  locales: ['en', 'zh-CN', 'ar', 'en-XA', 'ar-XB'],
  defaultNamespace: 'common',
  messages: 'locales/{locale}/{namespace}.json',
  output: 'src/i18n.generated',
  include: ['src/**/*.{js,jsx,ts,tsx}'],
  exclude: ['src/**/*.test.ts'],
  fallbackLocale: 'en',
  directions: { ar: 'rtl' },
  formats: {
    number: { money: { style: 'currency', currency: 'USD' } },
    date: { shipment: { month: 'short', day: 'numeric' } },
  },
  bundles: { store: ['common', 'cart'] },
  keep: ['common.errors.*', 'cart.receipt'],
  compiler: { mode: 'compact', treeShaking: true, emitJson: true },
  validation: { missingKeys: 'warn', unusedKeys: 'warn' },
})
```

Only `sourceLocale` and `locales` are required. Use canonical, unique locale tags and include the source locale. The CLI looks for `fict-i18n.config.ts`, `.mjs` or `.js` in that order. Node imports the trusted config directly. Use erasable TypeScript syntax in a `.ts` config. The tool does not transpile application code to evaluate settings.

- The default catalog path is `locales/{locale}/{namespace}.json`. Use one occurrence of each placeholder, with JSON files inside the project. The default namespace is `common`.
- The default output is `src/i18n.generated`. Use a different directory per build if multiple locale builds run concurrently.
- `fallbackLocale` defaults to the source locale. Per-locale lists and explicit fallback maps are also supported. The compiler still checks translation completeness. Use `missingKeys: 'warn'` or `'off'` for deliberately partial locales.
- `bundles` groups namespaces in a shared dynamic import per language. Declare each namespace in at most one bundle. A complete catalog skips downloading fallback catalogs for the same namespace. An incomplete catalog can request them in parallel.
- Add `en-XA` or `ar-XB` to generate missing pseudolocale files in memory. Explicit pseudolocale catalogs take precedence per namespace. Use them to check expansion, clipping and direction. Test real languages as well.
- `compiler.emitJson` also writes `data/{locale}/{namespace}.json` for the [HTTP loader](runtime.md#remote-catalogs). Copy those files to a public data path in your deployment pipeline.

## Author messages

```json
{
  "title": "Cart",
  "greeting": "Hello {name}",
  "total": "{amount, number, money}",
  "due": "Arrives {when, date, shipment}",
  "count": "{count, plural, =0 {Empty} one {# item} other {# items}}",
  "position": "{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}",
  "owner": "{kind, select, team {Team} other {Personal}}",
  "legal": "Read <terms>the terms</terms> before checkout"
}
```

JSON values are strings or nested objects. Nested paths flatten to dotted keys. The compiler uses the FormatJS ICU MessageFormat parser. It supports nested select, cardinal and ordinal plural, exact integer matches, offsets, `#`, numbers, dates, times, supported skeletons and paired rich tags. Use ICU apostrophe quoting for literal syntax. Each selector needs an `other` clause. The built-in number styles are `integer` and `percent`. Date and time support `short`, `medium`, `long` and `full`. Set `compiler.ignoreTag: true` for text containing literal tags.

Keep complete sentences together. Translators can change order, plural categories and punctuation. Preserve argument names and the tag contract. A target may simplify a number or selector to a plain interpolation. Plain interpolation is unformatted. Use `{count, number}` for locale-specific digits. Tag attributes and event handlers belong in application components.

### Source descriptors

```tsx
import { msg, useTranslations } from '@fictjs/i18n'

export function Inbox() {
  const t = useTranslations('inbox')
  return (
    <h1>
      {t(
        msg({
          id: 'unread',
          namespace: 'inbox',
          message: '{count, plural, one {# unread message} other {# unread messages}}',
          description: 'Heading above the unread list',
        }),
        { count: 3 },
      )}
    </h1>
  )
}
```

`msg` returns a stable ID. Use a literal object with literal string fields. `id` and `message` are required. `namespace` defaults to the configured default and must match the reader. The compiler merges descriptors with the source locale, checks conflicts and generates the same declarations as for JSON. Put the translations in `locales/fr/inbox.json` and other target locales. Extraction retains translator notes. The Vite plugin erases recognized descriptors from application code. A custom bundler must provide its own erasure if the source strings must stay out of the bundle.

## Output modes

| `compiler.mode`        | Generated code                                                                      | Suitable for                                  |
| ---------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------- |
| `compact`, the default | Typed catalog map plus dynamic imports of versioned data                            | Reactive applications with language switching |
| `static`               | Inline data for `compiler.locale` and only the reachable fallback keys              | A separate deployment per locale              |
| `module`               | Compact output plus per-message ESM functions in `messages/{locale}/{namespace}.js` | Direct imports and bundler tree shaking       |

Import `options` from `./i18n.generated/catalogs.js` and use `createI18n({ ...options, locale })`. The generated module also exports `locales`, `sourceLocale`, `defaultNamespace`, `directions` and `catalogs`. In a static build `locales[0]` is the selected language. The source locale can be different. Fallback messages retain their own plural grammar.

With `module` mode, import individual functions when the locale is fixed at that call site.

```ts
import { greeting } from './i18n.generated/messages/en/common.js'

const line = greeting({ name: 'Lin' })
```

These functions have no provider or live locale binding. Direct text and scalar interpolation compile to simple functions. Rich and ICU messages lazily allocate a translator with a shared, bounded Intl cache. Use `messageExportName(key)` from the tools package to look up identifiers for dotted, Unicode or reserved export names. Tree shaking of this output is the bundler's responsibility.

### Type checking and pruning

The generated `catalogs.d.ts` pulls in `types.d.ts`. Each source namespace has flat interfaces for plain and rich messages. TypeScript uses module augmentation for `AppCatalog`, `AppRichCatalog`, `AppLocales` and `AppDefaults`. Include a single project's generated declarations per TypeScript program. When using only generated message modules, include the generated declarations explicitly if the app also uses hooks.

`compiler.treeShaking` defaults to `false`. Opt in for the catalog map after reviewing `extract`. The scanner follows named and namespace imports from Fict i18n, local aliases, scoped readers, direct instance calls and `Trans` props. It uses the TypeScript binder, respects lexical shadowing and does not execute source files. The default scan covers JS, JSX, TS and TSX in `src`.

- Literal keys retain the exact message. A dynamic key such as `t('errors.' + code)` retains the family.
- Opaque reads retain their possible namespace. Escaping instances and forwarded factories can keep all keys. When the scanner finds no references it keeps all messages and warns if pruning is enabled.
- For wrappers, external plugins, runtime IDs and code outside the scan, list full `namespace.key` strings or prefixes ending in `*` in `keep`. The scanner is file-local. Avoid enabling pruning until integration tests exercise those paths.

Validation levels are `error`, `warn` and `off`. Missing translations, unknown keys and incompatible arguments default to errors. Extra and unused keys default to warnings. Malformed JSON, duplicate paths, invalid ICU, unknown formats, conflicting descriptors and using a rich message with `t` block output. Use `tsc` for call-site argument and slot types.

## Vite and programmatic compilation

```ts
import { defineConfig } from 'vite'
import fict from '@fictjs/vite-plugin'
import i18n from '@fictjs/i18n-tools/vite'

export default defineConfig({
  plugins: [i18n(), fict({ strictGuarantee: true })],
})
```

The plugin emits the initial files before app imports resolve. Keep the generated `options` object intact to receive live updates. In development, editing a translation patches subscribed instances and invalidates server modules. Invalid catalogs leave the last successful output in place. Config and import map changes request a reload. Per-message ESM files use normal Vite invalidation. Set `hmr: false` to disable custom live updates. Use a single writer for an output directory.

```ts
import { createProjectCompiler, formatDiagnostic } from '@fictjs/i18n-tools'

const compile = createProjectCompiler({ root: process.cwd(), strict: true })
const result = await compile()
for (const diagnostic of result.project.diagnostics) console.log(formatDiagnostic(diagnostic))
if (!result.ok) process.exitCode = 1
```

`compileProject` is a one-shot build. `inspectProject` checks inputs without generating files. `dryRun: true` computes outputs without writing. `createProjectCompiler` serializes repeated requests and reuses immutable parsed input data while rechecking file contents. It releases deleted inputs and resets parsing on config changes. `watchProject(options, report)` returns a promise for an async disposer. `analyzeMessage`, `compileMessage`, `compileCatalog`, `extractSource` and `pseudoLocalize` support smaller integrations.
