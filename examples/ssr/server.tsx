import { renderToString, renderToStream } from '@fictjs/ssr'
import { I18nProvider } from '@fictjs/i18n'
import { createServerI18n, serializeSnapshot } from '@fictjs/i18n/server'
import { App } from './app.js'
import { catalogs } from './messages.js'

export async function* renderPage(locale: string, mode: 'csr' | 'hydrate' | 'stream') {
  const i18n = createServerI18n({ locale, catalogs, now: Date.UTC(2024, 6, 15) })
  try {
    await i18n.load(['common'])
    const view = () => (
      <I18nProvider value={i18n}>
        <App />
      </I18nProvider>
    )
    const title = i18n.getTranslator()('title').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    yield `<!doctype html><html lang="${i18n.locale()}" dir="${i18n.dir()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
   <body><div id="app">`
    if (mode === 'stream') {
      const reader = renderToStream(view, {
        mode: 'shell',
        fullDocument: false,
        includeContainer: false,
      }).getReader()
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          yield chunk.value
        }
      } finally {
        await reader.cancel()
        reader.releaseLock()
      }
    } else if (mode === 'hydrate') {
      yield renderToString(view)
    }

    // Capture Intl results after all shell chunks have reached the renderer.
    const data = serializeSnapshot(i18n.snapshot(['common']))
    yield `</div><script id="locale" type="application/json">${data}</script>
   <script type="module" src="/app.js"></script></body></html>`
  } finally {
    i18n.dispose()
  }
}
export { catalogs }
