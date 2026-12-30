# @fictjs/i18n-tools

Build-time tools for [Fict i18n](https://github.com/fictjs/i18n). Use Node 22.18 or newer. The compiler is ESM and the Vite integration is optional.

In an existing Fict app with `@fictjs/i18n` installed, add this package as a development dependency. If a lockfile pins version 0.1.0, update to 0.1.1 or later to resolve the `workspace:^` installation error.

```sh
npm install --save-dev @fictjs/i18n-tools
npx fict-i18n init
npx fict-i18n compile
npx fict-i18n check
```

`init` creates `fict-i18n.config.ts` and English and Chinese catalogs. `compile` emits typed lazy imports under `src/i18n.generated`. Use the generated `options` when constructing your application.

```ts
import { createI18n } from '@fictjs/i18n'
import { options } from './i18n.generated/catalogs.js'

const app = createI18n({ ...options, locale: 'en' })
await app.load(['common'])
app.getTranslator()('items', { count: 2 })
app.dispose()
```

Register the plugin before Fict to compile on startup, replace static `msg` descriptors with their IDs and update active catalogs during development.

```ts
import { defineConfig } from 'vite'
import fict from '@fictjs/vite-plugin'
import i18n from '@fictjs/i18n-tools/vite'

export default defineConfig({
  plugins: [i18n(), fict({ strictGuarantee: true })],
})
```

For a custom build pipeline, call `compileProject` once or reuse the function returned by `createProjectCompiler`. Check `result.ok` and `result.project.diagnostics`. Use `fict-i18n --help` for extraction, watch mode, validation, type generation and pseudolocalization.

[Compiler guide](https://github.com/fictjs/i18n/blob/main/docs/compiler.md) · [Example](https://github.com/fictjs/i18n/tree/main/examples/vite) · [MIT](https://github.com/fictjs/i18n/blob/main/LICENSE)
