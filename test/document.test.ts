// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { createI18n, I18nProvider } from '@fictjs/i18n'
import { bindDocumentLocale, detectBrowserLocale, useDocumentLocale } from '@fictjs/i18n/browser'
import { jsx } from 'fict/jsx-runtime'
import { render } from 'fict'

it('selects a supported browser locale only on request', () => {
  expect(detectBrowserLocale(['zh-Hant', 'fr', 'en'], ['invalid--tag', 'zh-HK', 'en'])).toBe(
    'zh-Hant',
  )
  expect(detectBrowserLocale(['en'], ['fr'])).toBeUndefined()
})
it('restores the original document attributes while respecting outside edits', async () => {
  const app = createI18n({ locale: 'fr', locales: ['fr', 'ar'] })
  const root = document.documentElement
  root.lang = 'en'
  const stop = bindDocumentLocale(app)
  expect(root.lang).toBe('fr')
  expect(root.dir).toBe('ltr')
  await app.setLocale('ar')
  expect(root.dir).toBe('rtl')
  expect(root.lang).toBe('ar')
  root.lang = 'ja'
  stop()
  expect(root.lang).toBe('ja')
  expect(root.hasAttribute('dir')).toBe(false)
  await app.setLocale('fr')
  expect(root.lang).toBe('ja')
})
it('mounts and releases a scoped binding with the Fict component', async () => {
  const app = createI18n({ locale: 'en', locales: ['en', 'he'] })
  const target = document.createElement('div')
  const child = () => {
    useDocumentLocale(target)
    return 'view'
  }
  const stop = render(() => jsx(I18nProvider, { value: app, children: jsx(child, {}) }), target)
  expect(target.lang).toBe('en')
  await app.setLocale('he')
  expect(target.dir).toBe('rtl')
  stop()
  expect(target.lang).toBe('')
  expect(target.dir).toBe('')
})
