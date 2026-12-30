import { render, $state, onDestroy, type FictNode } from 'fict'
import { createI18n, I18nProvider, useI18n } from '@fictjs/i18n'
import { detectBrowserLocale, useDocumentLocale } from '@fictjs/i18n/browser'
import { useFormatter } from '@fictjs/i18n/format'
import { Trans } from '@fictjs/i18n/rich'
import { options, locales } from './i18n.generated/catalogs.js'
import './style.css'

const labels: Record<string, string> = { en: 'English', 'zh-CN': '中文', ar: 'العربية' }
const app = createI18n({ ...options, locale: detectBrowserLocale(locales) ?? locales[0] })

function Delivery(props: { children: FictNode }) {
  return <a href="#delivery">{props.children}</a>
}

function Store() {
  const { t, locale, setLocale, pending } = useI18n()
  const { t: cart } = useI18n('cart')
  const format = useFormatter()
  let quantity = $state(1)
  useDocumentLocale()
  onDestroy(() => app.dispose())
  return (
    <main>
      <header>
        <strong lang="en">Field notes</strong>
        <nav aria-label={t('language')} aria-busy={pending()}>
          {locales.map((lang) => (
            <button
              key={lang}
              lang={lang}
              aria-pressed={locale() === lang}
              onClick={() => setLocale(lang)}
            >
              {labels[lang]}
            </button>
          ))}
        </nav>
      </header>
      <div class="spread">
        <div class="paper" aria-hidden="true">
          <div lang="en" dir="ltr">
            FIELD
            <br />
            NOTES<small>Nº 04 · 96 pp</small>
          </div>
        </div>
        <section>
          <span class="eyebrow">{t('category')}</span>
          <h1>{t('title')}</h1>
          <p>{t('detail')}</p>
          <label for="name">{cart('recipient')}</label>
          <input id="name" autoComplete="given-name" placeholder={cart('hint')} />
          <div class="order">
            <div class="stepper">
              <button
                aria-label={cart('decrease')}
                disabled={quantity === 1}
                onClick={() => quantity--}
              >
                −
              </button>
              <output>{format.number(quantity)}</output>
              <button aria-label={cart('increase')} onClick={() => quantity++}>
                +
              </button>
            </div>
            <strong aria-live="polite">
              {cart('items', { count: quantity })} · {format.currency(quantity * 12, 'USD')}
            </strong>
          </div>
          <p id="delivery">
            <Trans namespace="cart" id="delivery" components={{ link: Delivery }} />
          </p>
        </section>
      </div>
    </main>
  )
}

async function start() {
  await app.load(['common', 'cart'])
  render(
    () => (
      <I18nProvider value={app}>
        <Store />
      </I18nProvider>
    ),
    document.querySelector<HTMLElement>('#app')!,
  )
}
void start()
