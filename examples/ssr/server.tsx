import { renderToString, renderToStream } from '@fictjs/ssr'
import { I18nProvider } from '@fictjs/i18n'
import { createServerI18n, serializeSnapshot } from '@fictjs/i18n/server'
import { App } from './app.js'
import { catalogs } from './messages.js'

export async function page(locale: string, mode: 'csr' | 'hydrate' | 'stream') {
  const i18n = createServerI18n({ locale, catalogs, now: Date.UTC(2024, 6, 15) })
  try {
    await i18n.load(['common'])
    const view = () => (
      <I18nProvider value={i18n}>
        <App />
      </I18nProvider>
    )
    const body =
      mode === 'csr'
        ? ''
        : mode === 'stream'
          ? await new Response(
              renderToStream(view, { mode: 'shell', fullDocument: false, includeContainer: false }),
            ).text()
          : renderToString(view)
    const data = serializeSnapshot(i18n.snapshot(['common']))
    return `<!doctype html><html lang="${i18n.locale()}" dir="${i18n.dir()}"><head><meta charset="utf-8"><title>Cart</title></head>
   <body><div id="app">${body}</div><script id="locale" type="application/json">${data}</script>
   <script type="module" src="/app.js"></script></body></html>`
  } finally {
    i18n.dispose()
  }
}
export { catalogs }
