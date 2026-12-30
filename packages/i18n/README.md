# @fictjs/i18n

Internationalization for Fict 0.40. The runtime exposes ESM, CommonJS and TypeScript declarations. It uses the application's `@fictjs/runtime` instance and the platform's `Intl` APIs.

Install the runtime in an existing Fict app.

```sh
npm install @fictjs/i18n
```

```tsx
import { createI18n, I18nProvider, useI18n } from '@fictjs/i18n'

const app = createI18n({
  locale: 'en',
  messages: {
    en: { greet: 'Hello {name}' },
    'zh-CN': { greet: '你好，{name}' },
  },
})

function Greeting() {
  const { t, setLocale } = useI18n()
  return <button onClick={() => setLocale('zh-CN')}>{t('greet', { name: 'Lin' })}</button>
}

export function App() {
  return (
    <I18nProvider value={app}>
      <Greeting />
    </I18nProvider>
  )
}
```

This example owns a single browser application. Call `app.dispose()` when that application closes. For server rendering, create one instance per request with `createServerI18n` from `@fictjs/i18n/server`.

Inline objects accept text and simple placeholders. Add [@fictjs/i18n-tools](https://github.com/fictjs/i18n/tree/main/packages/tools) as a development dependency for ICU plurals, selectors, rich tags, generated types and lazy resources. Load required namespaces before rendering. Read translations in JSX or inside `$memo`.

| Import                 | Use                                                                |
| ---------------------- | ------------------------------------------------------------------ |
| `@fictjs/i18n`         | Application instance, provider and translation readers             |
| `@fictjs/i18n/core`    | Framework-independent dictionaries, translators and locale helpers |
| `@fictjs/i18n/lite`    | Local reactive dictionaries for small widgets                      |
| `@fictjs/i18n/format`  | Numbers, dates, relative time, lists and a request clock           |
| `@fictjs/i18n/rich`    | `Trans` with application-owned components                          |
| `@fictjs/i18n/browser` | Browser preferences and document language binding                  |
| `@fictjs/i18n/loader`  | Bounded HTTP loading of compiled JSON                              |
| `@fictjs/i18n/server`  | Routing, negotiation, snapshots and hydration                      |
| `@fictjs/i18n/kit`     | Route loaders and providers for Fict Kit                           |

[Guide](https://github.com/fictjs/i18n#readme) · [Examples](https://github.com/fictjs/i18n/tree/main/examples) · [MIT](https://github.com/fictjs/i18n/blob/main/LICENSE)
