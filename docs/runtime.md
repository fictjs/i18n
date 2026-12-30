# Runtime guide

Use one `createI18n` instance per browser application or server request. The instance owns its locale, time zone, formatter cache, pending work and subscriptions. A nested provider can isolate a preview from the rest of the page. Keep one copy of `@fictjs/runtime` in the application and use the same module format across a provider and its consumers.

## Start with the smallest API you need

```ts
import { createDictionary, createTranslator } from '@fictjs/i18n/core'

const label = createDictionary({ actions: { save: 'Save' }, welcome: 'Hello {name}' })
label('actions.save')
label('welcome', { name: 'Lin' })
label.has('welcome')

const translate = createTranslator({ locale: 'en', messages: { button: 'Continue' } })
translate('button')
```

`createDictionary` has no Fict or Intl state. `createTranslator` also accepts the result of `compileCatalog` or `readCatalog`. `createRichTranslator<Node>` returns an array of nodes and strings for custom renderers. These functions are useful for workers, validation and email. Escape output at the boundary of your renderer.

Inline dictionaries accept plain strings and `{name}` placeholders. Dotted paths and nested objects address the same keys. Duplicate paths fail early. Keep object literal types with `defineMessages` for inferred keys and arguments. For ICU syntax, author catalogs or `msg` descriptors and use the [compiler](compiler.md).

A self-contained widget can use a local signal without a shared provider.

```tsx
import { useDictionary } from '@fictjs/i18n/lite'

export function Badge() {
  const { t, dir, locale, setLocale } = useDictionary({
    locale: 'en',
    fallbackLocale: 'en',
    messages: {
      en: { label: 'Hello {name}' },
      ar: { label: 'مرحبًا {name}' },
    },
  })
  return (
    <button dir={dir()} lang={locale()} onClick={() => setLocale('ar')}>
      {t('label', { name: 'Lin' })}
    </button>
  )
}
```

The lite API switches synchronously. It infers keys and argument names from the fallback dictionary, or the initial dictionary if there is no explicit fallback. It supports a single explicit fallback, simple text and interpolation. Use the application API for lazy loading, fallback chains, shared state or compiled messages.

## Fict readers

Use `<I18nProvider value={app}>` above the components that consume the instance. The provider borrows its value. The creator owns `app.dispose()`. A missing provider throws at setup.

```tsx
import { $memo } from 'fict'
import { useI18n, useTranslations } from '@fictjs/i18n'

function Summary() {
  const { t, has, locale, dir, pending } = useI18n()
  const cart = useTranslations('cart')
  const heading = $memo(() => t('title'))
  return (
    <section lang={locale()} dir={dir()} aria-busy={pending()}>
      <h1>{heading()}</h1>
      <span title={t('detail')}>{cart('items', { count: 3 })}</span>
      {has('notice') && <p>{t('notice')}</p>}
    </section>
  )
}
```

This fragment assumes a default namespace with `title`, `detail` and `notice` and a `cart` namespace with `items`. A call such as `const title = t('title')` during setup captures a single value. Read in JSX or put the call inside `$memo` and call the returned reader. The package includes Fict reader metadata for `useI18n`, `useTranslations`, `useLocale`, `useTimeZone`, `useDictionary`, `useNow` and `useFormatter`. The compiler can diagnose stale setup reads with `FICT-R006`.

| Binding                                        | Behavior                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| `useI18n(namespace?)`                          | Returns text and rich readers, locale and format state, and load and switch methods |
| `useTranslations(namespace?)`                  | Returns the scoped `t` reader                                                       |
| `useLocale()`, `useTimeZone()`                 | Return readers. Call them to obtain the current values                              |
| `t(key, values?)`                              | Returns text from the first matching catalog                                        |
| `rich(key, values)`                            | Produces Fict children, with handlers supplied by the application                   |
| `has(key)`                                     | Checks loaded catalogs including fallback without invoking the missing-key callback |
| `locale()`, `dir()`, `timeZone()`, `pending()` | Read the current locale, direction, zone or switch status                           |
| `locales`, `isLocale(s)`, `parseLocale(s)`     | List allowed locales, check exact membership or match a variant                     |
| `load`, `preload`, `setLocale`, `setTimeZone`  | Execute imperative actions on the nearest instance                                  |

A translation tracks the active locale and the catalog slots it actually visits. Changes to another namespace leave the reader alone. A fallback reader also tracks empty higher-priority slots. Installing the missing translation updates that reader. Only a date or time that relies on the instance zone reads the zone signal.

## Loading and switching

```ts
import { createI18n } from '@fictjs/i18n'

const app = createI18n({
  locale: 'en',
  locales: ['en', 'fr'],
  fallbackLocale: 'en',
  defaultNamespace: 'common',
  messages: { en: { save: 'Save' }, fr: { save: 'Enregistrer' } },
  catalogs: {
    en: { menu: () => import('./menu-en.js') },
    fr: { menu: () => import('./menu-fr.js') },
  },
  maxCatalogs: 12,
  onMissingKey: ({ namespace, key }) => '[' + namespace + '.' + key + ']',
})

await app.load(['common', 'menu'])
const menu = app.getTranslator('menu')
await app.preload('fr', ['menu'])
if (await app.setLocale('fr')) console.log(menu('home'))
app.dispose()
```

Each module here has a default export such as `{ home: 'Accueil' }`. The generated `options` object supplies the same catalog structure. `messages` is shorthand for inline data in the default namespace. A loader receives `{ locale, namespace, signal }`. Return a dictionary, a compiled catalog or a promise for one of these. For dynamic imports the default export is unwrapped.

1. Load required namespaces before rendering. Reading text stays synchronous and never starts I/O. `load` activates a namespace. `preload` warms the cache for a future locale.
2. `setLocale` prepares active namespaces and their fallbacks. Pass `{ namespaces: ['common', 'checkout'] }` to replace the active set at a route boundary. Concurrent consumers of the same loader share one request.
3. The latest successful switch commits catalogs, locale and pending state in a batch. While loading, the existing language stays visible. A superseded switch resolves to `false`. A committed switch resolves to `true`. A failure rejects and leaves the previous language active. Handle the rejection in the UI and allow a retry.
4. Pass `{ signal }` to any asynchronous action to cancel it. The underlying signal is aborted when the last consumer releases an unfinished request. `dispose()` cancels outstanding work and unsubscribes from live updates.

`maxCatalogs` bounds evictable lazy entries using least recent use. It defaults to unlimited. Active entries, their required fallbacks, inline data and in-flight work are protected. The active working set can exceed the limit. `isLoaded(locale, ns)` checks one slot. `invalidate(locale, ns)` clears it so a later load uses its original source. `replaceCatalog(locale, ns, data)` installs a checked replacement and invalidates stale work.

### Locale selection

Use canonical BCP 47 tags. `matchLocale('zh-HK', ['zh-Hans', 'zh-Hant'])` selects `zh-Hant`. Matching selects an offered locale. Fallback selects the catalogs consulted for a key. Implicit parents preserve the writing system. Explicit rules can cross scripts if your product permits it.

```ts
import { fallbackChain } from '@fictjs/i18n/core'

const chain = fallbackChain('fr-CA', {
  'fr-CA': ['fr', 'en'],
  default: 'en',
})
```

An explicit rule replaces the implicit parents of its source. Cycles between explicit rules are rejected. `fallbackLocale: false` disables implicit parents. The compiler defaults to the source locale as a final fallback. The bare runtime uses implicit parents until configured otherwise. The matching message's locale controls its plural rules and embedded formats.

`app.getTranslator(ns)` stays current after a switch. `app.translate(ns, key, values)` and `app.rich(ns, key, values)` support programmatic access. `app.has(ns, key)` checks a dynamic key. Missing keys return the key by default. Override with `onMissingKey({ locale, namespace, key, tried })`. Missing required values, invalid types and invalid formats throw. An empty translation is a valid string.

### Remote catalogs

Enable `compiler.emitJson`, serve the generated `data` directory and wire up the loader. Use versioned URLs when deploying translations separately.

```ts
import { createI18n } from '@fictjs/i18n'
import { createHttpLoader } from '@fictjs/i18n/loader'

const load = createHttpLoader({
  url: ({ locale, namespace }) =>
    '/data/' + encodeURIComponent(locale) + '/' + encodeURIComponent(namespace) + '.json',
  retries: 1,
  timeoutMs: 5000,
  maxBytes: 1024 * 1024,
})

const app = createI18n({
  locale: 'en',
  catalogs: { en: { common: load }, fr: { common: load } },
})
await app.load(['common'])
```

The default limit is 2 MiB per response, with a 15 second timeout per attempt and zero retries. Network failures, timeouts, HTTP 408, 429, 500, 502, 503 and 504 can be retried with exponential backoff. `headers` and `fetch` are injectable. The loader decodes UTF-8, checks the byte limit while reading and validates the versioned `fict-i18n/1` structure. Serve compiled JSON through trusted URLs. Keep code and application secrets out of catalogs.

## Rich text and bidirectional content

For a compiled message `"Read <link>the terms</link>"`, the translator can move the link. The application controls the element and its destination.

```tsx
import type { FictNode } from 'fict'
import { Trans } from '@fictjs/i18n/rich'

function TermsLink(props: { children: FictNode }) {
  return <a href="/terms">{props.children}</a>
}

export function Consent() {
  return <Trans id="terms" components={{ link: TermsLink }} />
}
```

Use `values` on `Trans` for ordinary arguments. To return JSX directly, use `rich('terms', { link: (children, { key }) => <a key={key} href="/terms">{children}</a> })`. The key is stable for the namespace, message, tag and occurrence. Keep distinct semantic slots under distinct tag names when translators can reorder them. Render text through Fict children. Keep URL policy and attributes in application code. Never insert the output into an HTML sink.

Set `isolate: true` to wrap interpolated strings with Unicode FSI and PDI. Use `useDocumentLocale()` once near the application root to synchronize `lang` and `dir` on mount and restore previous attributes on teardown. `bindDocumentLocale(app, element?)` provides an imperative disposer. For nested language regions, set `lang={locale()} dir={dir()}` on the local container and use logical CSS properties. If your component library has its own direction provider, forward those same values and alias any conflicting `I18nProvider` import.

## Formatting and clocks

```tsx
import { useFormatter, useNow } from '@fictjs/i18n/format'

export function Price() {
  const format = useFormatter()
  const now = useNow(60000)
  return (
    <p>
      {format.currency(12, 'USD')} · {format.dateTime(now(), { dateStyle: 'medium' })}
    </p>
  )
}
```

`useNow()` reads the initial request timestamp. An interval in milliseconds opts into client ticks after mount. `useFormatter()` follows the provider. Outside a component, `app.getFormatter()` captures the current locale when called. Call it again after switching, or use `createFormatter(locale, options)` for an explicit locale.

The formatter exposes `number`, `currency`, `percent`, `plural`, `dateTime`, `relativeTime`, `list`, `displayName` and `compare`. The default time zone is `UTC`. Set `timeZone` at construction or call `setTimeZone` later. A per-call zone takes priority. Named formats live in `formats.number`, `formats.date`, `formats.time` and `formats.dateTime`. Native Intl objects share a bounded cache of 64 entries per instance by default. Supply `new IntlCache(capacity)` as `cache` when you need explicit ownership.
