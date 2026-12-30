import { useI18n, useTranslations, createTranslator, type RichHandler } from '@fictjs/i18n'
import type { FictNode } from 'fict'

declare module '@fictjs/i18n' {
  interface AppLocales {
    en: true
    fr: true
  }
  interface AppCatalog {
    common: { label: undefined }
    cart: { items: { count: number }; empty: undefined }
  }
  interface AppRichCatalog {
    common: { terms: { link: RichHandler<FictNode> } }
  }
}

const { t, setLocale, isLocale } = useI18n('cart')
t('items', { count: 1 })
t('empty')
useTranslations()('label')
useI18n().rich('terms', { link: (children, { key }) => [key, children] })
const lang: string = 'en'
if (isLocale(lang)) void setLocale(lang)
// @ts-expect-error Unsupported language
void setLocale('xx')
// @ts-expect-error Tag handlers belong to rich()
useI18n().t('terms')
// @ts-expect-error Missing tag handler
useI18n().rich('terms', {})
// @ts-expect-error Unknown namespace
useI18n('admin')
// @ts-expect-error Key is in a different namespace
t('label')
// @ts-expect-error Missing argument
t('items')
// @ts-expect-error Wrong argument type
t('items', { count: '1' })
// @ts-expect-error Extra parameter
t('empty', {})
const inline = createTranslator({ locale: 'en', messages: { group: { hello: 'Hello {name}' } } })
inline('group.hello', { name: 'Kim' })
// @ts-expect-error Inline keys are also checked
inline('missing')
// @ts-expect-error Inline interpolation infers names
inline('group.hello', { id: 1 })

import { Trans } from '@fictjs/i18n/rich'
Trans({ id: 'terms', components: { link: ({ children }) => children } })
// @ts-expect-error Missing required link slot
Trans({ id: 'terms', components: {} })
// @ts-expect-error Unknown rich key
Trans({ id: 'unknown', components: {} })

import { useDictionary } from '@fictjs/i18n/lite'
const lite = useDictionary({
  locale: 'en',
  messages: { en: { title: 'Hi {name}' }, zh: { title: '你好 {name}' } },
})
lite.t('title', { name: 'Sam' })
lite.setLocale('zh')
// @ts-expect-error Widget locales come from local messages
lite.setLocale('fr')
// @ts-expect-error Required inline value
lite.t('title')
// @ts-expect-error Unknown inline key
lite.t('absent')

import { createServerI18n } from '@fictjs/i18n/server'
const server = createServerI18n({ locale: 'en' })
server.getTranslator('cart')('items', { count: 2 })
server.translate('cart', 'items', { count: 1 })
server.getTranslator()('label')
server.rich('common', 'terms', { link: (children) => children })
if (server.isLocale(lang)) void server.setLocale(lang)
// @ts-expect-error Missing values in programmatic calls
server.translate('cart', 'items')
// @ts-expect-error Unknown namespace
server.getTranslator('other')
// @ts-expect-error Incorrect value type
server.getTranslator('cart')('items', { count: '1' })
// @ts-expect-error Rich slots belong to rich()
server.translate('common', 'terms')
// @ts-expect-error Unknown locale
server.setLocale('es')
// @ts-expect-error Unknown resource namespace
server.load(['missing'])

import { loadRouteI18n, type RouteLoadEvent } from '@fictjs/i18n/kit'
declare const event: RouteLoadEvent
server.snapshot(server.getUsedNamespaces())
server.snapshot(['common', 'cart'])
server.exportCatalogs(['cart'])
loadRouteI18n(event, { locale: 'fr' }, ['cart'])
// @ts-expect-error Unknown namespace in the server payload
server.snapshot(['typo'])
// @ts-expect-error Unknown exported namespace
server.exportCatalogs(['typo'])
// @ts-expect-error Unknown route namespace
loadRouteI18n(event, { locale: 'fr' }, ['typo'])
