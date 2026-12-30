import { defineRouting } from '@fictjs/i18n/server'
import { locales, sourceLocale } from './i18n.generated/catalogs.js'

export const routing = defineRouting({ locales, defaultLocale: sourceLocale })
