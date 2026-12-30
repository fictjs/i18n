import {
  createContext,
  useContextAccessor,
  untrack,
  type FictNode,
  type Context,
} from '@fictjs/runtime'
import { jsx } from '@fictjs/runtime/jsx-runtime'
import type { I18n, SwitchOptions, LoadOptions } from './instance.js'
import type { Direction } from './locale.js'
import type { RichValues, Values } from './translator.js'
import type {
  DefaultNamespace,
  Namespace,
  Translate,
  RichTranslate,
  Locale,
  MessageKey,
} from './contracts.js'

export const I18nContext: Context<I18n | undefined> = createContext<I18n | undefined>(undefined)
export interface I18nProviderProps {
  value: I18n
  children?: FictNode
}

export function I18nProvider(props: I18nProviderProps): FictNode {
  return jsx(I18nContext.Provider, {
    get value() {
      return props.value
    },
    get children() {
      return props.children
    },
  })
}

export interface I18nBinding<N extends string> {
  t: Translate<N>
  rich: RichTranslate<N>
  has: (key: MessageKey<N>) => boolean
  locale: () => Locale
  dir: () => Direction
  readonly locales: readonly Locale[]
  timeZone: () => string
  pending: () => boolean
  isLocale: (value: string) => value is Locale
  parseLocale: (value: string) => Locale | undefined
  setLocale: (locale: Locale, options?: SwitchOptions) => Promise<boolean>
  setTimeZone: (zone: string) => void
  load: (namespaces: readonly Namespace[], options?: LoadOptions) => Promise<void>
  preload: (tag: Locale, namespaces: readonly Namespace[], options?: LoadOptions) => Promise<void>
}

export function ensure(value: I18n | undefined): asserts value is I18n {
  if (!value) throw new Error('Missing <I18nProvider value={i18n}>')
}

export function useI18n(): I18nBinding<DefaultNamespace>
export function useI18n<N extends Namespace>(namespace: N): I18nBinding<N>
export function useI18n(namespace?: string) {
  const get = useContextAccessor(I18nContext)
  ensure(untrack(() => get()))
  const t = (key: string, values?: Values) =>
    get()!.translate(namespace ?? get()!.defaultNamespace, key, values)
  const rich = (key: string, values?: RichValues<FictNode>) =>
    get()!.rich(namespace ?? get()!.defaultNamespace, key, values)
  const has = (key: string) => get()!.has(namespace ?? get()!.defaultNamespace, key)
  const locale = () => get()!.locale()
  const dir = () => get()!.dir()
  const timeZone = () => get()!.timeZone()
  const pending = () => get()!.pending()
  const setLocale = (next: string, options?: SwitchOptions) =>
    untrack(() => get()!.setLocale(next, options))
  const setTimeZone = (zone: string) => untrack(() => get()!.setTimeZone(zone))
  const load = (names: readonly string[], options?: LoadOptions) =>
    untrack(() => get()!.load(names, options))
  const preload = (next: string, names: readonly string[], options?: LoadOptions) =>
    untrack(() => get()!.preload(next, names, options))
  return {
    t,
    rich,
    has,
    locale,
    dir,
    timeZone,
    pending,
    setLocale,
    setTimeZone,
    load,
    preload,
    get locales() {
      return get()!.locales
    },
    isLocale: (value: string): value is Locale => untrack(() => get()!.isLocale(value)),
    parseLocale: (value: string) => untrack(() => get()!.parseLocale(value)),
  }
}

export function useTranslations(): Translate<DefaultNamespace>
export function useTranslations<N extends Namespace>(namespace: N): Translate<N>
export function useTranslations(namespace?: string) {
  const get = useContextAccessor(I18nContext)
  ensure(untrack(() => get()))
  return (key: string, values?: Values) =>
    get()!.translate(namespace ?? get()!.defaultNamespace, key, values)
}

export function useLocale() {
  const get = useContextAccessor(I18nContext)
  ensure(untrack(() => get()))
  return () => get()!.locale() as Locale
}

export function useTimeZone() {
  const get = useContextAccessor(I18nContext)
  ensure(untrack(() => get()))
  return () => get()!.timeZone()
}
