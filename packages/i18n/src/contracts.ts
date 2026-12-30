import type { FictNode } from '@fictjs/runtime'
import type { Values, RichValues } from './translator.js'

// Public augmentation points. The generator writes only flat entries per namespace.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppCatalog {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppRichCatalog {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppLocales {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppDefaults {}

type Strings<T> = Extract<keyof T, string>
type Registered = Strings<AppCatalog> | Strings<AppRichCatalog>
export type Namespace = [Registered] extends [never] ? string : Registered
export type Locale = [keyof AppLocales] extends [never] ? string : Strings<AppLocales>
export type DefaultNamespace = AppDefaults extends { namespace: infer N extends string }
  ? N
  : 'common'
type Plain<N extends string> = N extends keyof AppCatalog ? AppCatalog[N] : never
type Tagged<N extends string> = N extends keyof AppRichCatalog ? AppRichCatalog[N] : never
type Call<Table, Result> = <Key extends Strings<Table>>(
  key: Key,
  ...args: Table[Key] extends undefined ? [] : [values: Table[Key]]
) => Result
type UnknownCall = (key: string, values?: Values) => string
export type Translate<N extends string> = [Registered] extends [never]
  ? UnknownCall
  : [Plain<N>] extends [never]
    ? (key: never) => never
    : Call<Plain<N>, string>
export type RichTranslate<N extends string> = [Registered] extends [never]
  ? (key: string, values?: RichValues<FictNode>) => FictNode
  : [Tagged<N>] extends [never]
    ? (key: never) => never
    : Call<Tagged<N>, FictNode>

export type MessageKey<N extends string> = [Registered] extends [never]
  ? string
  : | ([Plain<N>] extends [never] ? never : Strings<Plain<N>>)
    | ([Tagged<N>] extends [never] ? never : Strings<Tagged<N>>)

type ScopedCall<Table, Result> = <N extends Strings<Table>, K extends Strings<Table[N]>>(
  namespace: N,
  key: K,
  ...args: Table[N][K] extends undefined ? [] : [values: Table[N][K]]
) => Result

export type ScopedTranslate = [Registered] extends [never]
  ? (namespace: string, key: string, values?: Values) => string
  : ScopedCall<AppCatalog, string>
export type ScopedRichTranslate = [Registered] extends [never]
  ? (namespace: string, key: string, values?: RichValues<FictNode>) => FictNode
  : ScopedCall<AppRichCatalog, FictNode>
