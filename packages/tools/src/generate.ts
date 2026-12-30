import { literal } from './literal.js'
import { generateModules } from './modules.js'
import {
  CATALOG_FORMAT,
  directionOf,
  fallbackChain,
  readCatalog,
  type CompiledCatalog,
  type Message,
} from '@fictjs/i18n/core'
import { ParsedInputs } from './inputs.js'
import { readInputs, type Project } from './catalogs.js'
import { loadConfig, type ProjectOptions } from './config.js'
import { scanProject, type Usage } from './extract.js'
import { writeArtifacts, type Artifacts } from './output.js'
import { buildLocales, generateTypes } from './types.js'

export interface BuildOptions extends ProjectOptions {
  /** Emit declarations without touching existing runtime artifacts. */
  typesOnly?: boolean
  /** Inspect artifacts and diagnostics without writing anything. */
  dryRun?: boolean
  /** Treat warnings as build failures before writing any files. */
  strict?: boolean
}
export type OutputCatalogs = Map<string, Map<string, CompiledCatalog>>

export async function inspectProject(options: ProjectOptions = {}) {
  return inspect(options)
}

async function inspect(options: ProjectOptions, inputs?: ParsedInputs) {
  const { config, file } = await loadConfig(options)
  inputs?.begin(config)
  try {
    const project = await readInputs(config, inputs)
    const usage = await scanProject(project)
    return { file, project, usage }
  } finally {
    inputs?.finish()
  }
}

export function toCatalogs(project: Project, usage: Usage): OutputCatalogs {
  const { config } = project
  const single = config.compiler.mode === 'static'
  const order = single
    ? fallbackChain(config.compiler.locale!, config.fallbackLocale)
    : config.locales
  const covered = new Map<string, Set<string>>()
  const output: OutputCatalogs = new Map()
  for (const locale of order) {
    const group = new Map<string, CompiledCatalog>()
    for (const catalog of project.catalogs) {
      if (catalog.locale !== locale) continue
      const ns = catalog.namespace
      const previous = covered.get(ns) ?? new Set<string>()
      const messages: Record<string, Message> = Object.create(null)
      for (const [key, entry] of catalog.entries) {
        if (config.compiler.treeShaking && !usage.used.get(ns)?.has(key)) continue
        if (single && previous.has(key)) continue
        messages[key] = entry.message
        previous.add(key)
      }
      if (!single || !covered.has(ns) || Object.keys(messages).length)
        group.set(ns, readCatalog({ format: CATALOG_FORMAT, messages }))
      covered.set(ns, previous)
    }
    if (group.size) output.set(locale, group)
  }
  return output
}

export function generateCatalogs(project: Project, output: OutputCatalogs, files: Artifacts) {
  const { config } = project
  const single = config.compiler.mode === 'static'
  const locales = buildLocales(config)
  const directions = Object.fromEntries(
    locales.map((tag) => [tag, config.directions?.[tag] ?? directionOf(tag)]),
  )
  const bundles = new Map<string, string>()
  for (const [name, members] of Object.entries(config.bundles ?? {}))
    for (const ns of members) bundles.set(ns, 'bundle-' + name)
  const all = new Map<string, Set<string>>()
  for (const catalogs of output.values()) {
    for (const [ns, catalog] of catalogs) {
      const keys = all.get(ns) ?? new Set()
      for (const key of Object.keys(catalog.messages)) keys.add(key)
      all.set(ns, keys)
    }
  }
  const data: string[] = []
  for (const [locale, catalogs] of output) {
    const namespaces: string[] = []
    const chunks = new Map<string, Record<string, CompiledCatalog>>()
    for (const [ns, catalog] of catalogs) {
      if (config.compiler.emitJson)
        files.set('data/' + locale + '/' + ns + '.json', JSON.stringify(catalog) + '\n')
      if (single) {
        namespaces.push(literal(ns) + ':' + literal(catalog))
        continue
      }
      const chunk = 'chunks/' + locale + '/' + (bundles.get(ns) ?? 'ns-' + ns) + '.js'
      const entries = chunks.get(chunk) ?? Object.create(null)
      entries[ns] = catalog
      chunks.set(chunk, entries)
      const load =
        '()=>import(' + literal('./' + chunk) + ').then(m=>m.default[' + literal(ns) + '])'
      const complete = Object.keys(catalog.messages).length === all.get(ns)!.size
      namespaces.push(
        literal(ns) +
          ':' +
          (complete ? '/* @__PURE__ */Object.assign(' + load + ',{complete:true})' : load),
      )
    }
    for (const [path, dict] of chunks) files.set(path, 'export default ' + literal(dict) + '\n')
    data.push(literal(locale) + ':{' + namespaces.join(',') + '}')
  }
  files.set(
    'catalogs.js',
    [
      'export const locales = ' + literal(locales),
      'export const directions = ' + literal(directions),
      'export const sourceLocale = ' + literal(config.sourceLocale),
      'export const defaultNamespace = ' + literal(config.defaultNamespace),
      'export const catalogs = {' + data.join(',') + '}',
      'export const options = {locales,directions,defaultNamespace,catalogs,fallbackLocale:' +
        literal(config.fallbackLocale) +
        (config.formats ? ',formats:' + literal(config.formats) : '') +
        '}',
      'export default catalogs',
      '',
    ].join('\n'),
  )
}

export async function compileProject(options: BuildOptions = {}) {
  return build(options)
}

/** Reuse file parsing for repeated builds of the same project. Overlapping saves run in order. */
export function createProjectCompiler(options: BuildOptions = {}) {
  const inputs = new ParsedInputs()
  let queue = Promise.resolve()
  return () => {
    const next = queue.then(() => build(options, inputs))
    queue = next.then(
      () => {},
      () => {},
    )
    return next
  }
}

async function build(options: BuildOptions, inputs?: ParsedInputs) {
  const inspection = await inspect(options, inputs)
  const { project, usage } = inspection
  const ok = !project.diagnostics.some((issue) => issue.level === 'error' || options.strict)
  const files: Artifacts = ok ? generateTypes(project) : new Map()
  const catalogs =
    ok && !options.typesOnly ? toCatalogs(project, usage) : (new Map() as OutputCatalogs)
  if (ok && !options.typesOnly) generateCatalogs(project, catalogs, files)
  if (ok && project.config.compiler.mode === 'module')
    generateModules(project, files, !!options.typesOnly)
  const changes =
    ok && !options.dryRun
      ? await writeArtifacts(project.config, files, options.typesOnly)
      : { written: [], removed: [] }
  return { ...inspection, ok, files, catalogs, ...changes }
}
export type BuildResult = Awaited<ReturnType<typeof compileProject>>
