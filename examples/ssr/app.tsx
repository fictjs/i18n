import { $memo, $state, type FictNode } from 'fict'
import { useI18n } from '@fictjs/i18n'
import { useFormatter, useNow } from '@fictjs/i18n/format'
import { useDocumentLocale } from '@fictjs/i18n/browser'
import { Trans } from '@fictjs/i18n/rich'

function Terms(props: { children: FictNode }) {
  return <a href="/terms">{props.children}</a>
}

export function App() {
  const { t, rich, locale, dir, setLocale, pending } = useI18n()
  useDocumentLocale()
  const format = useFormatter()
  const now = useNow()
  const heading = $memo(() => t('title'))
  let count = $state(1)
  return (
    <main lang={locale()} dir={dir()}>
      <h1>{heading()}</h1>
      <input aria-label={t('name')} placeholder={t('name')} />
      <button id="add" onClick={() => count++}>
        {t('items', { count })}
      </button>
      <time>{format.dateTime(now(), { dateStyle: 'short' })}</time>
      <p id="slots">
        <Trans id="terms" components={{ link: Terms }} />
      </p>
      <p id="rich">
        {rich('terms', {
          link: (children, { key }) => (
            <a key={key} href="/terms">
              {children}
            </a>
          ),
        })}
      </p>
      <nav aria-busy={pending()}>
        <button id="zh" onClick={() => setLocale('zh-CN')}>
          中文
        </button>
        <button id="en" onClick={() => setLocale('en')}>
          English
        </button>
        <button id="ar" onClick={() => setLocale('ar')}>
          العربية
        </button>
      </nav>
    </main>
  )
}
