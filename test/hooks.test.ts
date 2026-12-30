import { it, expect } from 'vitest'
import { resolve } from 'node:path'
import { renderToString } from '@fictjs/ssr'
import { jsx } from 'fict/jsx-runtime'
import { transformSync } from '@fictjs/compiler'
import { resolvePackageModuleMetadata } from '@fictjs/compiler/graph-host'
import {
  useI18n,
  useLocale,
  useTimeZone,
  useTranslations,
  I18nProvider,
  createI18n,
} from '@fictjs/i18n'

it('resolves Fict reader metadata across a real package boundary', () => {
  const filename = resolve('test/Consumer.tsx')
  const request = '@fictjs/i18n'
  const metadata = resolvePackageModuleMetadata(request, filename)
  expect(metadata?.version).toBe(3)
  expect(metadata?.hooks?.useI18n?.objectProps?.t).toBe('reader')
  expect(metadata?.hooks?.useI18n?.objectProps?.setLocale).toBeUndefined()
  const compile = (body: string) =>
    transformSync({
      filename,
      language: 'tsx',
      metadata: [
        {
          request,
          resolvedId: resolve('packages/i18n/dist/index.js'),
          status: 'resolved',
          metadata: metadata!,
          fingerprint: 'test',
        },
      ],
      code: `import { $memo } from 'fict'
    import { useI18n,useTranslations } from '@fictjs/i18n'
    export function App(){${body}}`,
    })
  for (const hook of ['const {t}=useI18n()', 'const t=useTranslations()']) {
    const stale = compile(hook + ';const label=t("title");return <h1>{label}</h1>')
    expect(stale.diagnostics.map((d) => d.code)).toContain('FICT-R006')
    const live = compile(
      hook + ';const label=$memo(()=>t("title"));return <h1 title={t("title")}>{label}</h1>',
    )
    expect(live.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(live.code).toContain('() => t("title")')
    expect(live.code).toContain('bindAttribute(')
  }
})

it('provides scoped readers to server views and fails clearly outside the provider', () => {
  const en = createI18n({ locale: 'en', messages: { en: { title: 'A' } } })
  const fr = createI18n({
    locale: 'fr',
    messages: { fr: { title: 'B' } },
    timeZone: 'Europe/Paris',
  })
  function Label() {
    const { t, locale, dir, has, pending, parseLocale, locales } = useI18n()
    const direct = useTranslations()
    const zone = useTimeZone()
    const tag = useLocale()
    expect(tag()).toBe(locale())
    expect(t('title')).toBe(direct('title'))
    expect(parseLocale(tag())).toBe(locales[0])
    expect(pending()).toBe(false)
    expect(has('title')).toBe(true)
    return jsx('p', { children: locale() + ' ' + dir() + ' ' + t('title') + ' ' + zone() })
  }
  const html = renderToString(() =>
    jsx(I18nProvider, {
      value: en,
      children: [
        jsx(Label, {}),
        jsx(I18nProvider, { value: fr, children: jsx(Label, {}) }),
        jsx(Label, {}),
      ],
    }),
  )
  expect(html.replace(/<!--.*?-->/g, '')).toBe(
    '<p>en ltr A UTC</p><p>fr ltr B Europe/Paris</p><p>en ltr A UTC</p>',
  )
  expect(() => useI18n()).toThrow(/I18nProvider/)
})

it('keeps getter arguments callable when symlinked JS is compiled again by Vite', async () => {
  const { readFileSync } = await import('node:fs')
  for (const file of ['hooks', 'format-hooks', 'rich', 'kit', 'browser']) {
    const filename = resolve('packages/i18n/dist/' + file + '.js')
    const diagnostic = transformSync({ filename, code: readFileSync(filename, 'utf8') })
    expect(diagnostic.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(diagnostic.code).not.toContain('untrack(get())')
    expect(diagnostic.code).toMatch(/untrack\(\(\) => get\(\)\)/)
  }
})

it('exposes stable imperative calls and rich slots from the active namespace', async () => {
  const { compileCatalog } = await import('@fictjs/i18n-tools')
  const app = createI18n({
    locale: 'en',
    catalogs: {
      en: { page: compileCatalog({ link: '<a>English</a>' }) },
      de: { page: () => compileCatalog({ link: '<a>Deutsch</a>' }) },
    },
  })
  let api!: import('@fictjs/i18n').I18nBinding<'page'>
  function View() {
    api = useI18n('page')
    return api.rich('link', { a: (children) => children })
  }
  const html = renderToString(() => jsx(I18nProvider, { value: app, children: jsx(View, {}) }))
  expect(html).toContain('English')
  expect(api.isLocale('en')).toBe(true)
  expect(api.isLocale('fr')).toBe(false)
  api.setTimeZone('Asia/Tokyo')
  expect(app.timeZone()).toBe('Asia/Tokyo')
  await api.load(['page'])
  await api.preload('de', ['page'])
  expect(app.isLoaded('de', 'page')).toBe(true)
  await api.setLocale('de')
  expect(app.locale()).toBe('de')
})

it('rejects missing context for all public readers', async () => {
  const { useFormatter, useNow } = await import('@fictjs/i18n/format')
  for (const fn of [useTranslations, useLocale, useTimeZone, useFormatter, useNow])
    expect(() => fn()).toThrow('I18nProvider')
})
