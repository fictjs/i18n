// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { createSignal, reactive } from 'fict/advanced'
import { jsx } from 'fict/jsx-runtime'
import { render } from 'fict'
import { useI18n } from '@fictjs/i18n'
import { useDocumentLocale } from '@fictjs/i18n/browser'
import { type I18nSnapshot } from '@fictjs/i18n/server'
import { loadRouteI18n, RouteI18nProvider } from '@fictjs/i18n/kit'

const messages = { en: { title: 'Hello' }, ar: { title: 'أهلا' } }
function prepare(locale: string) {
  const setHeaders = vi.fn()
  return loadRouteI18n(
    { request: new Request('https://example.org/'), setHeaders },
    { locale, messages },
    ['common'],
    (i) => {
      i.getFormatter().number(100)
    },
  ).then((result) => {
    expect(setHeaders).toHaveBeenCalledWith({ 'content-language': locale })
    expect(Object.keys(result.results)).toHaveLength(1)
    return result
  })
}

it('moves an existing route between snapshots and disposes the old context', async () => {
  const state = createSignal<I18nSnapshot | undefined>(undefined)
  const host = document.createElement('div')
  const done = vi.fn()
  const View = () => {
    const { t } = useI18n()
    useDocumentLocale(host)
    return jsx('p', { children: reactive(() => t('title')) })
  }
  const stop = render(
    () =>
      jsx(RouteI18nProvider, {
        get snapshot() {
          return state()
        },
        options: { subscribeCatalogs: () => done },
        fallback: '…',
        children: jsx(View, {}),
      }),
    host,
  )
  expect(host.textContent).toBe('…')
  state(await prepare('en'))
  await Promise.resolve()
  expect(host.textContent).toBe('Hello')
  expect(host.lang).toBe('en')
  const paragraph = host.querySelector('p')
  state(await prepare('ar'))
  await Promise.resolve()
  expect(host.textContent).toBe('أهلا')
  expect(host.dir).toBe('rtl')
  expect(host.querySelector('p')).toBe(paragraph)
  expect(done).toHaveBeenCalledOnce()
  stop()
  expect(done).toHaveBeenCalledTimes(2)
})
it('releases request resources if the load event aborts or preparation fails', async () => {
  const dispose = vi.fn()
  const event = {
    request: new Request('https://example.org/', { signal: AbortSignal.abort() }),
    setHeaders: vi.fn(),
  }
  const options = { locale: 'en', messages, subscribeCatalogs: () => dispose }
  await expect(loadRouteI18n(event, options)).rejects.toMatchObject({ name: 'AbortError' })
  await expect(
    loadRouteI18n(
      { ...event, request: new Request(event.request.url) },
      options,
      ['common'],
      () => {
        throw new Error('conflict')
      },
    ),
  ).rejects.toThrow('conflict')
  expect(dispose).toHaveBeenCalledTimes(2)
  expect(event.setHeaders).not.toHaveBeenCalled()
})
