import {
  canonicalLocales,
  createFallbackResolver,
  type Direction,
  type Fallback,
  type Formats,
} from '@fictjs/i18n/core'
import { existsSync, statSync } from 'node:fs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

export type Level = 'off' | 'warn' | 'error'
export interface Config {
  sourceLocale: string
  locales: readonly string[]
  defaultNamespace?: string
  messages?: string
  output?: string
  include?: readonly string[]
  exclude?: readonly string[]
  fallbackLocale?: Fallback
  directions?: Readonly<Record<string, Direction>>
  formats?: Formats
  keep?: readonly string[]
  bundles?: Readonly<Record<string, readonly string[]>>
  compiler?: {
    mode?: 'compact' | 'module' | 'static'
    locale?: string
    treeShaking?: boolean
    ignoreTag?: boolean
    emitJson?: boolean
  }
  validation?: {
    missingKeys?: Level
    unusedKeys?: Level
    unknownKeys?: Level
    extraKeys?: Level
    incompatibleArguments?: Level
  }
}

export function defineConfig<const T extends Config>(config: T): T {
  return config
}
export interface ProjectOptions {
  root?: string
  config?: Config | string
  compiler?: Config['compiler']
}

export function localPath(root: string, name: string) {
  const abs = resolve(root, name)
  const rel = relative(root, abs)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel))
    throw new Error('Expected a path inside the project: ' + name)
  return abs
}

export function resolveConfig(config: Config, root = process.cwd()) {
  const locales = canonicalLocales(config.locales)
  const sourceLocale = config.sourceLocale
  if (!locales.includes(sourceLocale) || locales.some((x, i) => x !== config.locales[i]))
    throw new Error('Use canonical locales including sourceLocale')
  const compiler = {
    mode: 'compact' as const,
    treeShaking: false,
    ignoreTag: false,
    ...config.compiler,
  }
  if (!['compact', 'static', 'module'].includes(compiler.mode))
    throw new Error('Unknown compiler mode: ' + compiler.mode)
  if (compiler.mode === 'static' && !locales.includes(compiler.locale ?? ''))
    throw new Error('Static builds require compiler.locale')
  const messages = (config.messages ?? 'locales/{locale}/{namespace}.json').replace(/^\.\//, '')
  if (
    messages.split('{locale}').length !== 2 ||
    messages.split('{namespace}').length !== 2 ||
    !messages.endsWith('.json') ||
    /[?*[\]\\]/.test(messages) ||
    messages.split('/').includes('..')
  )
    throw new Error('Expected a JSON path with one {locale} and one {namespace}')
  const output = localPath(root, config.output ?? 'src/i18n.generated')
  const source = localPath(root, messages)
  if (source.startsWith(output + sep))
    throw new Error('Catalog directory cannot be inside generated output')
  const validation = {
    missingKeys: 'error',
    unknownKeys: 'error',
    extraKeys: 'warn',
    unusedKeys: 'warn',
    incompatibleArguments: 'error',
    ...config.validation,
  } as const
  for (const level of Object.values(validation))
    if (!['off', 'warn', 'error'].includes(level))
      throw new Error('Invalid validation level: ' + level)
  const defaultNamespace = config.defaultNamespace ?? 'common'
  const names = new Set<string>()
  for (const [bundle, members] of Object.entries(config.bundles ?? {})) {
    if (!isName(bundle) || !members.length) throw new Error('Invalid bundle: ' + bundle)
    for (const ns of members) {
      if (!isName(ns) || names.has(ns))
        throw new Error('Invalid or repeated bundle namespace: ' + ns)
      names.add(ns)
    }
  }
  if (!isName(defaultNamespace)) throw new Error('Invalid default namespace')
  for (const [tag, dir] of Object.entries(config.directions ?? {})) {
    if (!locales.includes(tag) || !['rtl', 'ltr'].includes(dir))
      throw new Error('Invalid direction: ' + tag)
  }
  for (const [group, entries] of Object.entries(config.formats ?? {})) {
    for (const [name, value] of Object.entries(entries)) {
      try {
        if (group === 'number') {
          const scale = (value as { scale?: number }).scale
          if (scale !== undefined && !Number.isFinite(scale)) throw new RangeError('Invalid scale')
          new Intl.NumberFormat(sourceLocale, value as Intl.NumberFormatOptions)
        } else if (['date', 'time', 'dateTime'].includes(group)) {
          new Intl.DateTimeFormat(sourceLocale, value as Intl.DateTimeFormatOptions)
        } else throw new Error('Unknown format group')
      } catch (error) {
        throw new Error('Invalid format ' + group + '.' + name + ': ' + (error as Error).message, {
          cause: error,
        })
      }
    }
  }
  const fallbackLocale = config.fallbackLocale ?? sourceLocale
  createFallbackResolver(fallbackLocale)
  return {
    ...config,
    root: resolve(root),
    sourceLocale,
    locales,
    defaultNamespace,
    messages,
    output,
    validation,
    compiler,
    include: config.include ?? ['src/**/*.{js,jsx,ts,tsx}'],
    exclude: config.exclude ?? [],
    keep: config.keep ?? [],
    fallbackLocale,
  }
}
export type ResolvedConfig = ReturnType<typeof resolveConfig>

export function isName(name: string) {
  return /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(name) && name !== '__proto__'
}

export async function loadConfig(options: ProjectOptions = {}) {
  const root = resolve(options.root ?? process.cwd())
  const resolveProject = (config: Config) =>
    resolveConfig({ ...config, compiler: { ...config.compiler, ...options.compiler } }, root)
  if (typeof options.config === 'object')
    return { config: resolveProject(options.config), file: undefined }
  const file = options.config
    ? resolve(root, options.config)
    : ['ts', 'mjs', 'js']
        .map((ext) => resolve(root, 'fict-i18n.config.' + ext))
        .find((f) => existsSync(f))
  if (!file) throw new Error('Missing fict-i18n.config.ts. Run fict-i18n init.')
  const url = pathToFileURL(file)
  url.searchParams.set('reload', String(statSync(file, { bigint: true }).ctimeNs))
  const mod = await import(url.href)
  return { config: resolveProject(mod.default), file }
}
