import { hydrate, render } from 'fict'
import { I18nProvider, type CatalogLoader } from '@fictjs/i18n'
import { hydrateI18n } from '@fictjs/i18n/server'
import { readCatalog } from '@fictjs/i18n/core'
import { App } from './app.js'

const load: CatalogLoader = async ({ locale, signal }) => {
  const response = await fetch('/locales/' + encodeURIComponent(locale) + '.json', { signal })
  if (!response.ok) throw Error('Unable to fetch ' + locale)
  return readCatalog(await response.json())
}
const i18n = hydrateI18n(document.querySelector('#locale')!.textContent, {
  catalogs: Object.fromEntries(
    ['en', 'zh-CN', 'ar', 'az-Arab'].map((tag) => [tag, { common: load }]),
  ),
})
const host = document.querySelector<HTMLElement>('#app')!
const view = () => (
  <I18nProvider value={i18n}>
    <App />
  </I18nProvider>
)
const stop = host.hasChildNodes()
  ? hydrate(view, host, { strictHydration: true })
  : render(view, host)
i18n.finishHydration()
document.documentElement.dataset.ready = 'true'
window.addEventListener(
  'unmount',
  () => {
    stop()
    i18n.dispose()
  },
  { once: true },
)
