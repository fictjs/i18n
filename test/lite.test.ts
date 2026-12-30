import { it, expect } from 'vitest'
import { createMemo, createRoot } from 'fict'
import { useDictionary } from '@fictjs/i18n/lite'
import { resolvePackageModuleMetadata } from '@fictjs/compiler/graph-host'
import { resolve } from 'node:path'

it('provides per-widget reader metadata, fallback and locale state', () => {
  const metadata = resolvePackageModuleMetadata('@fictjs/i18n/lite', resolve('Widget.tsx'))
  expect(metadata?.hooks?.useDictionary?.objectProps?.t).toBe('reader')
  createRoot(() => {
    const app = useDictionary({
      locale: 'ar',
      fallbackLocale: 'en',
      messages: {
        en: { title: 'Welcome {name}', hint: 'Start here' },
        ar: { title: 'مرحباً {name}' },
      },
    })
    const title = createMemo(() => app.t('title', { name: 'Sam' }))
    expect(app.has('hint')).toBe(true)
    expect(app.t('hint')).toBe('Start here')
    expect(app.dir()).toBe('rtl')
    expect(title()).toBe('مرحباً Sam')
    app.setLocale('en')
    expect(title()).toBe('Welcome Sam')
    expect(app.locale()).toBe('en')
    expect(app.locales).toEqual(['en', 'ar'])
    expect(app.dir()).toBe('ltr')
    expect(() => app.setLocale('xx' as 'ar')).toThrow()
    expect(() => useDictionary({ locale: 'en-us', messages: { 'en-us': {} } })).toThrow('canonical')
  }).dispose()
})
