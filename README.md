# Fict i18n

[简体中文](README.zh-CN.md) · [Runtime guide](docs/runtime.md) · [Compiler](docs/compiler.md) · [SSR and Kit](docs/server.md) · [Examples](examples)

Internationalization for Fict 0.40. Translate directly in JSX, load messages by route and switch languages without remounting a page. Fict tracks the locale and namespaces a translation actually reads. The build tools turn ICU messages into typed data, keeping the parser out of the browser.

| Choose                                                                      | For                                                                                     |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`@fictjs/i18n`](packages/i18n)                                             | Application provider, reactive readers, rich text, formatting and server rendering      |
| [`@fictjs/i18n/lite`](docs/runtime.md#start-with-the-smallest-api-you-need) | One widget with local text, simple interpolation and a synchronous switch               |
| [`@fictjs/i18n/core`](docs/runtime.md)                                      | Dictionaries, standalone translators, locale matching and fallback without Fict imports |
| [`@fictjs/i18n-tools`](packages/tools)                                      | ICU compilation, type generation, CLI, extraction, pseudolocales and the Vite plugin    |

## Run from this repository

Use Node 22.18 or newer and pnpm 9.1.1. The examples resolve the workspace packages locally.

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm build
pnpm example:vite
```

- [Vite storefront](examples/vite) supports English, Simplified Chinese and Arabic. Change the quantity, type a name and switch languages. Run `pnpm --dir examples/vite static` for a single Chinese build.
- [Streaming SSR](examples/ssr) runs with `pnpm example:ssr`. Try `http://127.0.0.1:4174/?locale=ar&mode=stream`. The demo also accepts `hydrate` and `csr`.
- [Fict Kit](examples/kit) runs with `pnpm example:kit`. Visit `/en`, `/zh-CN` or `/ar` and follow a language link.

To try unpublished changes in another project, use [local tarballs](CONTRIBUTING.md#test-the-packages-locally). Runtime consumers need `@fictjs/runtime@^0.40.0` and modern Intl APIs. The runtime supports Node 18+ and exposes ESM and CommonJS. The ESM build tools require Node 22.18+. The Vite integration targets `^7.3.8 || ^8.4.6`.

## Add to a Fict Vite application

Start from a Fict project with a `#app` element and `jsxImportSource` set to `fict`. Install the [runtime](https://www.npmjs.com/package/@fictjs/i18n) and [build tools](https://www.npmjs.com/package/@fictjs/i18n-tools) from npm.

> **Upgrading from 0.1.0 with npm**
>
> If your project pins both packages to 0.1.0, run `npm install @fictjs/i18n@0.1.1 @fictjs/i18n-tools@0.1.1` in one step. Updating the runtime alone leaves npm trying to resolve the old tools package's `workspace:^` dependency, which causes `EUNSUPPORTEDPROTOCOL`.

```sh
pnpm add @fictjs/i18n
pnpm add -D @fictjs/i18n-tools
pnpm exec fict-i18n init
pnpm exec fict-i18n compile
```

`init` creates `fict-i18n.config.ts`, `locales/en/common.json` and `locales/zh-CN/common.json`. Edit these inputs. `compile` generates `src/i18n.generated`. Put the i18n plugin first in `vite.config.ts`.

```ts
import { defineConfig } from 'vite'
import fict from '@fictjs/vite-plugin'
import i18n from '@fictjs/i18n-tools/vite'

export default defineConfig({
  plugins: [i18n(), fict({ strictGuarantee: true })],
})
```

Use the generated options in `src/main.tsx`. This example runs with the two starter messages.

```tsx
import { $state, onDestroy, render } from 'fict'
import { createI18n, I18nProvider, useI18n } from '@fictjs/i18n'
import { useDocumentLocale } from '@fictjs/i18n/browser'
import { options } from './i18n.generated/catalogs.js'

const app = createI18n({ ...options, locale: 'en' })

function Counter() {
  const { t, locale, pending, setLocale } = useI18n()
  let count = $state(1)
  useDocumentLocale()
  onDestroy(() => app.dispose())
  return (
    <main aria-busy={pending()}>
      <h1>{t('welcome', { name: 'Lin' })}</h1>
      <button onClick={() => count++}>{t('items', { count })}</button>
      <button onClick={() => setLocale(locale() === 'en' ? 'zh-CN' : 'en').catch(console.error)}>
        English / 中文
      </button>
    </main>
  )
}

async function start() {
  await app.load(['common'])
  render(
    () => (
      <I18nProvider value={app}>
        <Counter />
      </I18nProvider>
    ),
    document.querySelector<HTMLElement>('#app')!,
  )
}
void start().catch(console.error)
```

Read `t`, `locale`, `dir` and other readers inside JSX or a reactive expression. To reuse a derived string, use `const title = $memo(() => t('title'))` and read `title()`. Translation calls stay synchronous. Load the active namespaces before rendering. A switch commits once the new language is ready. Failed loads keep the previous language visible.

For a small inline dictionary, see the [provider example](packages/i18n/README.md). Inline strings accept `{name}`. Use the compiler for ICU syntax such as `{count, plural, one {# item} other {# items}}`, named formats and rich slots.

## Development and deployment

- Run `pnpm exec fict-i18n check --strict` to check translations. Use `pnpm exec fict-i18n extract` to collect source text, notes and references for translators.
- Choose [lazy catalogs, single-locale builds or per-message ESM](docs/compiler.md#output-modes). Keep pruning opt-in until you have verified dynamic keys.
- For [SSR and Fict Kit](docs/server.md), create a request-local instance. Hydrate with the server snapshot and release resources after use.
- Read the [migration guide](docs/migration.md), [performance measurements](docs/performance.md) and [contributor workflow](CONTRIBUTING.md).

[MIT license](LICENSE)
