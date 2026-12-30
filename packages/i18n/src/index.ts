export * from './core.js'
export {
  createI18n,
  type I18n,
  type I18nOptions,
  type LoadOptions,
  type SwitchOptions,
  type CatalogUpdate,
} from './instance.js'
export type {
  Catalogs,
  CatalogLoader,
  CatalogSource,
  LoadContext,
  LoadedCatalogs,
} from './registry.js'
export {
  useI18n,
  useTranslations,
  useLocale,
  useTimeZone,
  I18nContext,
  I18nProvider,
  type I18nProviderProps,
  type I18nBinding,
} from './hooks.js'
export type {
  AppCatalog,
  AppRichCatalog,
  AppLocales,
  AppDefaults,
  Namespace,
  Locale,
  DefaultNamespace,
  Translate,
  RichTranslate,
  ScopedTranslate,
  ScopedRichTranslate,
  MessageKey,
} from './contracts.js'
export { msg, type MessageDescriptor } from './msg.js'
