import type { LoadEvent } from '@fictjs/kit/server'
import { useRouteData } from '@fictjs/kit/router'
import { Link } from '@fictjs/router'
import { useI18n } from '@fictjs/i18n'
import { loadRouteI18n, RouteI18nProvider } from '@fictjs/i18n/kit'
import { useDocumentLocale } from '@fictjs/i18n/browser'
import { options } from '../i18n.generated/catalogs.js'
import { routing } from '../routing.js'

export async function load(event: LoadEvent) {
  const locale = routing.split(event.url.pathname).locale
  if (!locale) {
    event.setStatus(404)
    return null
  }
  return { i18n: await loadRouteI18n(event, { ...options, locale }) }
}

function Welcome() {
  const { t, locale, dir } = useI18n()
  useDocumentLocale()
  return (
    <main lang={locale()} dir={dir()}>
      <nav aria-label={t('switcher')}>
        <Link to={routing.href('/', 'en')}>English</Link>
        <Link to={routing.href('/', 'zh-CN')}>中文</Link>
        <Link to={routing.href('/', 'ar')}>العربية</Link>
      </nav>
      <h1>{t('title')}</h1>
      <p>{t('greeting', { name: 'Sam' })}</p>
    </main>
  )
}

export default function Page() {
  const data = useRouteData<Awaited<ReturnType<typeof load>>>()
  return (
    <RouteI18nProvider snapshot={data()?.i18n}>
      <Welcome />
    </RouteI18nProvider>
  )
}
