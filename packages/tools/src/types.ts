import type { Project, Entry } from './catalogs.js'
import type { ResolvedConfig } from './config.js'
import type { ArgumentKind } from './compiler.js'
import type { Artifacts } from './output.js'

const types: Record<ArgumentKind, string> = {
  string: 'string | number | bigint | boolean',
  select: 'string | number | boolean',
  number: 'number',
  date: 'number | Date',
  tag: 'import("@fictjs/i18n").RichHandler<import("@fictjs/runtime").FictNode>',
}
export function parameters(entry: Entry) {
  const params = Object.entries(entry.args).map(
    ([name, kind]) => JSON.stringify(name) + ': ' + types[kind],
  )
  return params.length ? '{ ' + params.join('; ') + ' }' : 'undefined'
}
export function buildLocales(config: ResolvedConfig) {
  return config.compiler.mode === 'static' ? [config.compiler.locale!] : config.locales
}

/** Flat namespace interfaces keep completion and assignability local to the selected dictionary. */
export function generateTypes(project: Project): Artifacts {
  const { config } = project
  const files: Artifacts = new Map()
  const locales = buildLocales(config)
  const plain: string[] = [],
    tagged: string[] = []
  for (const { locale, namespace, entries } of project.catalogs) {
    if (locale !== config.sourceLocale) continue
    const text: string[] = [],
      rich: string[] = []
    for (const [key, entry] of entries) {
      const group = Object.values(entry.args).includes('tag') ? rich : text
      group.push('  ' + JSON.stringify(key) + ': ' + parameters(entry))
    }
    files.set(
      'types/' + namespace + '.d.ts',
      [
        'export interface Messages {',
        ...text,
        '}',
        'export interface RichMessages {',
        ...rich,
        '}',
        '',
      ].join('\n'),
    )
    const prop =
      '    ' +
      JSON.stringify(namespace) +
      ': import(' +
      JSON.stringify('./types/' + namespace + '.js') +
      ').'
    plain.push(prop + 'Messages')
    if (rich.length) tagged.push(prop + 'RichMessages')
  }
  files.set(
    'types.d.ts',
    [
      'import type {} from "@fictjs/i18n"',
      'declare module "@fictjs/i18n" {',
      '  interface AppCatalog {',
      ...plain,
      '  }',
      '  interface AppRichCatalog {',
      ...tagged,
      '  }',
      '  interface AppLocales {',
      ...locales.map((tag) => '    ' + JSON.stringify(tag) + ': true'),
      '  }',
      '  interface AppDefaults { namespace: ' + JSON.stringify(config.defaultNamespace) + ' }',
      '}',
      '',
    ].join('\n'),
  )
  files.set(
    'catalogs.d.ts',
    [
      'import type {} from "./types.js"',
      'import type {Catalogs, Direction, I18nOptions} from "@fictjs/i18n"',
      'export declare const locales: readonly ' + JSON.stringify(locales),
      'export declare const directions: Readonly<Record<typeof locales[number], Direction>>',
      'export declare const defaultNamespace: ' + JSON.stringify(config.defaultNamespace),
      'export declare const sourceLocale: ' + JSON.stringify(config.sourceLocale),
      'export declare const catalogs: Catalogs',
      'export declare const options: Pick<I18nOptions, "fallbackLocale" | "formats"> & {',
      '  locales: typeof locales, directions: typeof directions, defaultNamespace: typeof defaultNamespace, catalogs: Catalogs',
      '}',
      'export default catalogs',
      '',
    ].join('\n'),
  )
  return files
}
