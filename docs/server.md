# Server rendering and Fict Kit

The server helpers work with standard `Request` objects and the Fict SSR renderer. The snapshot contains serializable data. The application owns the request lifecycle, HTML shell, transport and cache policy.

## Select the locale once

```ts
import { defineRouting } from '@fictjs/i18n/server'

export const routing = defineRouting({
  locales: ['en', 'zh-CN', 'ar'],
  defaultLocale: 'en',
  prefix: 'always',
  cookie: 'locale',
})

const locale = routing.resolve(new Request('https://example.org/ar/cart'))
const html = routing.attributes(locale)
const chineseLink = routing.href('/en/cart?step=1#name', 'zh-CN')
const links = routing.alternates('/cart')
```

`resolve(request, preference?)` tries the locale path segment, an explicit preference such as a signed-in user's setting, the configured cookie, weighted `Accept-Language` and the default locale, in that order. Disable cookies with `cookie: false`. A malformed range is ignored. Use `negotiateLocale(header, locales)` for the single header or `resolveLocale(request, options, preference)` for a one-off lookup.

`split(path)` recognizes only the configured locale prefixes. `href(path, locale)` replaces an existing prefix, retaining the query and fragment. Supply an application-owned absolute path beginning with a single slash. `prefix: 'always'` prefixes every language. `'as-needed'` omits the default prefix. `'never'` disables path matching and returns no alternates. With unprefixed URLs, update the stored preference when a user deliberately selects the default language.

Use `attributes(locale)` for `lang` and `dir` on the initial HTML element. `alternates(path)` returns relative paths and an `x-default` entry when prefixes are enabled. Use the canonical public origin to create absolute alternate URLs. When a response depends on request headers, include the matching `Vary` fields, such as `Accept-Language` and `Cookie`. Use private caching for personalized output. Prefer a redirect from a neutral URL to a locale-specific URL if pages are cached by path. Guard routes, methods, assets and framework endpoints before redirecting.

## Server flow

```tsx
import { renderToString } from '@fictjs/ssr'
import { I18nProvider } from '@fictjs/i18n'
import { createServerI18n, serializeSnapshot } from '@fictjs/i18n/server'
import { options } from './i18n.generated/catalogs.js'
import { App } from './app.js'
import { routing } from './routing.js'

export async function page(request: Request) {
  const locale = routing.resolve(request)
  const i18n = createServerI18n({ ...options, locale, timeZone: 'UTC' })
  try {
    await i18n.load(['common'], { signal: request.signal })
    const body = renderToString(() => (
      <I18nProvider value={i18n}>
        <App />
      </I18nProvider>
    ))
    const state = serializeSnapshot(i18n.snapshot())
    return new Response(
      `<!doctype html><html lang="${locale}" dir="${i18n.dir()}">
      <body><div id="app">${body}</div>
      <script type="application/json" id="locale">${state}</script>
      <script type="module" src="/client.js"></script></body></html>`,
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Language': locale,
          'Cache-Control': 'private, no-store',
        },
      },
    )
  } finally {
    i18n.dispose()
  }
}
```

Use the same configured locales as the generated catalogs. Never share a mutable application or a server formatter cache between requests. A server instance can reuse immutable catalog sources. Pass the incoming signal through to loads and release the instance in a `finally` block.

The default `snapshot()` includes the namespaces consulted during rendering and their loaded fallback catalogs. It transfers entire selected namespaces. Pass `snapshot(['common', 'cart'])` for an explicit set, especially when preloading client-only components. It records the locale, allowed locales, fallback chain, direction, time zone, initial time, default namespace and captured Intl results. Put only public data in resources sent to a browser.

Use `serializeSnapshot` when embedding JSON as the text of a `script[type="application/json"]` element. It escapes `<` and Unicode line separators. It is specific to this HTML context. Read via `textContent`. `readSnapshot` checks the version and shapes, including the catalog representation. Keep the rest of your HTML escaped according to its own context.

## Client flow

```tsx
import { hydrate } from 'fict'
import { I18nProvider } from '@fictjs/i18n'
import { hydrateI18n } from '@fictjs/i18n/server'
import { options } from './i18n.generated/catalogs.js'
import { App } from './app.js'

const data = document.querySelector('#locale')!.textContent
const app = hydrateI18n(data, options)
const stop = hydrate(
  () => (
    <I18nProvider value={app}>
      <App />
    </I18nProvider>
  ),
  document.querySelector<HTMLElement>('#app')!,
  { strictHydration: true },
)
app.finishHydration()

export function dispose() {
  stop()
  app.dispose()
}
```

The first render uses the server's locale, clock and selected resources synchronously. Pass the same formats, fallback policy, string isolation setting and catalog sources for later switches. Delay browser preference detection until hydration completes. `finishHydration()` disconnects the initial output replay. It is safe to call it again.

Server and browser Intl data can differ. By default the request stores strings returned by the instance's formatting operations, including the plural categories used in messages. This gives the client the same first result for matching calls. Sorting comparisons are excluded. Application code that directly calls `Intl` or `Date.now()` bypasses this mechanism. Use `useFormatter` and `useNow` in components. The default cap is 1,024 distinct results per request. Exceeding it throws. Choose a measured `maxResults` or set `captureIntl: false` when platform agreement is guaranteed. Treat display strings in the snapshot as public page content.

For streaming, await the required resources before flushing the shell, forward the renderer's byte chunks and append the snapshot after the last translated chunk. Keep the request instance alive through that step and release it on completion or cancellation. The [streaming example](../examples/ssr/server.tsx) uses Fict shell mode. Its [HTTP server](../scripts/ssr.mjs) supports `?locale=ar&mode=stream`, `mode=hydrate` and `mode=csr`. This example uses standard hydration. It does not implement resumable islands or late translation patches for independently streamed boundaries.

## Fict Kit routes

The [Kit example](../examples/kit) uses a locale-prefixed route, a request hook and the Node adapter. It keeps the URL as the source of truth.

1. [The request hook](../examples/kit/src/hooks.server.ts) negotiates only the neutral root, skips Kit data endpoints and sets HTML language attributes and alternate links. This example buffers HTML to adapt a fixed template. Use the streaming flow above when the application owns the shell.
2. [The route loader](../examples/kit/src/routes/%5Blang%5D.tsx) validates the URL and calls `loadRouteI18n(event, { ...options, locale }, ['common'])`. The helper forwards `event.request.signal`, sets `Content-Language`, returns a plain snapshot and always disposes the request instance.
3. Render `<RouteI18nProvider snapshot={data()?.i18n}>` around the view. Pass `fallback` for initial missing data. The provider retains the last valid snapshot while the next one is pending. It switches context when route data changes and disposes old instances. Pass `options` for named formats, custom fallback rules or later client-side loads.
4. Navigate with Kit links built by `routing.href`. `useDocumentLocale()` updates the document on client transitions. A direct `setLocale` call only changes that instance and leaves the URL unchanged.

The Kit loader takes its snapshot before the page is rendered. Use the optional fourth `prepare(instance)` argument to evaluate any critical formatted outputs or translations that must replay identically across platforms. It can be asynchronous. Keep the prepared inputs and component inputs consistent. For automatic capture of every formatted output, take a snapshot after rendering with the lower-level server flow.
