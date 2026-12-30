import type { ParsedInputs } from './inputs.js'
import { collectSources, type Reference } from './extract.js'
import { isPseudoLocale, pseudoLocalize } from './pseudo.js'
import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { glob } from 'tinyglobby'
import { parseTree, printParseErrorCode, type Node, type ParseError } from 'jsonc-parser'
import { analyzeMessage, type MessageInfo, type ArgumentKind } from './compiler.js'
import { isName, type Level, type ResolvedConfig } from './config.js'

export interface Diagnostic {
  level: 'warn' | 'error'
  code: string
  file: string
  message: string
  key?: string
  line?: number
  column?: number
}
export interface Entry extends MessageInfo {
  file?: string
  description?: string
  text: string
  line: number
  column: number
}
export interface CatalogFile {
  locale: string
  namespace: string
  file: string
  entries: Map<string, Entry>
}
export interface Project {
  config: ResolvedConfig
  catalogs: CatalogFile[]
  diagnostics: Diagnostic[]
  sources?: { files: string[]; references: Reference[] }
}
export function catalogPath(config: ResolvedConfig, locale: string, namespace: string) {
  return config.messages.replace('{locale}', locale).replace('{namespace}', namespace)
}

function report(project: Project, level: Level, issue: Omit<Diagnostic, 'level'>) {
  if (level !== 'off') project.diagnostics.push({ level, ...issue })
}

function sourceLocation(text: string) {
  const lines = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lines.push(i + 1)
  return (offset: number) => {
    let start = 0,
      end = lines.length
    while (start + 1 < end) {
      const mid = (start + end) >>> 1
      if (lines[mid]! <= offset) start = mid
      else end = mid
    }
    return { line: start + 1, column: offset - lines[start]! + 1 }
  }
}

const builtinStyles = {
  number: ['percent', 'integer'],
  time: ['short', 'medium', 'long', 'full'],
  date: ['short', 'medium', 'long', 'full'],
}

export function parseCatalog(
  project: Project,
  locale: string,
  namespace: string,
  file: string,
  text: string,
) {
  const entries = new Map<string, Entry>()
  const locate = sourceLocation(text)
  const { config } = project
  function error(code: string, message: string, offset: number, key: string) {
    report(project, 'error', { code, message, file, key, ...locate(offset) })
  }
  function visit(tree: Node, prefix: string, depth: number) {
    if (depth > 64 || tree.type !== 'object') {
      error('invalid-value', 'Expected a JSON message object', tree.offset, prefix)
      return
    }
    const keys = new Set<string>()
    for (const property of tree.children ?? []) {
      const [label, value] = property.children!
      const name = String(label!.value)
      const key = prefix + name
      if (!name || name.split('.').some((part) => !part.trim())) {
        error('invalid-key', 'Empty message key', label!.offset, key)
        continue
      }
      if (keys.has(name) || entries.has(key)) {
        error('duplicate-key', 'Duplicate or ambiguous message path', label!.offset, key)
        continue
      }
      keys.add(name)
      if (value!.type === 'object') {
        visit(value!, key + '.', depth + 1)
        continue
      }
      if (value!.type !== 'string') {
        error('invalid-value', 'Expected a string or nested object', value!.offset, key)
        continue
      }
      try {
        const info = analyzeMessage(value!.value, { locale, ignoreTag: config.compiler.ignoreTag })
        for (const { group, name } of info.styles) {
          if (
            !builtinStyles[group].includes(name) &&
            !Object.hasOwn(config.formats?.[group] ?? {}, name)
          )
            error('unknown-format', 'Unknown ' + group + ' style: ' + name, value!.offset, key)
        }
        entries.set(key, { ...info, ...locate(label!.offset), text: value!.value })
      } catch (e) {
        error('invalid-icu', (e as Error).message, value!.offset, key)
      }
    }
  }
  const errors: ParseError[] = []
  const tree = parseTree(text, errors, { disallowComments: true, allowTrailingComma: false })
  // The parser can report both a missing property and value at the same comma.
  for (const [index, item] of errors.entries())
    if (errors[index - 1]?.offset !== item.offset)
      error('invalid-json', printParseErrorCode(item.error), item.offset, '')
  if (tree && !errors.length) visit(tree, '', 0)
  const catalog = { locale, namespace, file, entries }
  project.catalogs.push(catalog)
  return catalog
}

function compatible(source: ArgumentKind | undefined, target: ArgumentKind | undefined) {
  return source === target || (target === 'string' && (source === 'number' || source === 'select'))
}

export function validateCatalogs(project: Project) {
  const { config, catalogs } = project
  const { validation } = config
  const bases = catalogs.filter((c) => c.locale === config.sourceLocale)
  if (!bases.length)
    report(project, 'error', {
      code: 'no-catalogs',
      file: config.messages,
      message: 'No source messages found',
    })
  for (const base of bases) {
    for (const locale of config.locales) {
      if (locale === config.sourceLocale) continue
      const target = catalogs.find((c) => c.locale === locale && c.namespace === base.namespace)
      const file = catalogPath(config, locale, base.namespace)
      for (const [key, source] of base.entries) {
        const entry = target?.entries.get(key)
        if (!entry) {
          report(project, validation.missingKeys, {
            code: 'missing-key',
            file,
            key,
            message: 'Missing translation',
          })
          continue
        }
        for (const name of new Set([...Object.keys(source.args), ...Object.keys(entry.args)])) {
          if (!compatible(source.args[name], entry.args[name])) {
            report(project, validation.incompatibleArguments, {
              code: 'incompatible-argument',
              file,
              key,
              line: entry.line,
              column: entry.column,
              message:
                name +
                ': expected ' +
                (source.args[name] ?? 'absent') +
                ', found ' +
                (entry.args[name] ?? 'absent'),
            })
          }
        }
      }
    }
  }
  for (const catalog of catalogs) {
    const source = bases.find((c) => c.namespace === catalog.namespace)
    for (const [key, item] of catalog.entries) {
      if (!source?.entries.has(key))
        report(project, validation.extraKeys, {
          code: 'extra-key',
          file: catalog.file,
          key,
          line: item.line,
          column: item.column,
          message: 'Not in source locale',
        })
    }
  }
  for (const names of Object.values(config.bundles ?? {}))
    for (const ns of names) {
      if (!bases.some((c) => c.namespace === ns))
        report(project, 'error', {
          code: 'unknown-bundle-namespace',
          file: config.messages,
          key: ns,
          message: 'Unknown bundle namespace',
        })
    }
}

function addDefinitions(project: Project, references: Reference[]) {
  const { config } = project
  for (const ref of references) {
    if (ref.kind !== 'definition') continue
    const { namespace, key, definition, file, line, column } = ref
    const location = { file, line, column }
    if (!definition || !namespace || !isName(namespace) || !key) {
      report(project, 'error', {
        ...location,
        code: 'invalid-definition',
        message: 'msg requires a literal id, message and optional namespace and description',
      })
      continue
    }
    let base = project.catalogs.find(
      (c) => c.locale === config.sourceLocale && c.namespace === namespace,
    )
    if (!base) {
      base = { locale: config.sourceLocale, namespace, file, entries: new Map() }
      project.catalogs.push(base)
    }
    const existing = base.entries.get(key)
    if (existing) {
      if (
        existing.text !== definition.message ||
        (existing.description &&
          definition.description &&
          existing.description !== definition.description)
      )
        report(project, 'error', {
          ...location,
          key,
          code: 'conflicting-definition',
          message: 'Conflicting source text or description for ' + namespace + '.' + key,
        })
      else if (definition.description)
        base.entries.set(key, { ...existing, description: definition.description })
      continue
    }
    const temp: Project = { config, catalogs: [], diagnostics: [] }
    const parsed = parseCatalog(
      temp,
      config.sourceLocale,
      namespace,
      file,
      JSON.stringify({ [key]: definition.message }),
    )
    for (const issue of temp.diagnostics) project.diagnostics.push({ ...issue, ...location })
    const entry = parsed.entries.get(key)
    if (entry)
      base.entries.set(key, {
        ...entry,
        ...location,
        ...(definition.description ? { description: definition.description } : {}),
      })
  }
}

export async function readProject(config: ResolvedConfig): Promise<Project> {
  return readInputs(config)
}

export async function readInputs(config: ResolvedConfig, inputs?: ParsedInputs): Promise<Project> {
  const project: Project = { config, catalogs: [], diagnostics: [] }
  for (const locale of config.locales) {
    const [prefix, suffix] = catalogPath(config, locale, '{namespace}').split('{namespace}')
    const files = await glob(prefix + '*' + suffix, {
      cwd: config.root,
      onlyFiles: true,
      followSymbolicLinks: false,
    })
    for (const file of files.sort()) {
      const namespace = file.slice(prefix!.length, -suffix!.length)
      if (!isName(namespace)) throw new Error('Invalid namespace in ' + file)
      const abs = resolve(config.root, file)
      const path = relative(config.root, abs)
      const text = await readFile(abs, 'utf8')
      if (!inputs) {
        parseCatalog(project, locale, namespace, path, text)
        continue
      }
      const parsed = inputs.catalogs.read(path, text, () => {
        const temp: Project = { config, catalogs: [], diagnostics: [] }
        const { entries } = parseCatalog(temp, locale, namespace, path, text)
        return { entries: Array.from(entries), diagnostics: temp.diagnostics }
      })
      project.catalogs.push({ locale, namespace, file: path, entries: new Map(parsed.entries) })
      for (const issue of parsed.diagnostics) project.diagnostics.push(issue)
    }
  }
  project.sources = await collectSources(config, inputs)
  addDefinitions(project, project.sources.references)
  for (const locale of config.locales) {
    if (!isPseudoLocale(locale) || locale === config.sourceLocale) continue
    for (const source of project.catalogs.filter((c) => c.locale === config.sourceLocale)) {
      if (project.catalogs.some((c) => c.locale === locale && c.namespace === source.namespace))
        continue
      const entries = Object.fromEntries(
        [...source.entries].map(([key, entry]) => [
          key,
          pseudoLocalize(entry.text, locale, config.compiler.ignoreTag),
        ]),
      )
      parseCatalog(
        project,
        locale,
        source.namespace,
        catalogPath(config, locale, source.namespace),
        JSON.stringify(entries),
      )
    }
  }
  validateCatalogs(project)
  return project
}

export function formatDiagnostic(issue: Diagnostic) {
  const loc = issue.line ? ':' + issue.line + ':' + issue.column : ''
  return (
    issue.level.toUpperCase() +
    ' ' +
    issue.code +
    ' ' +
    issue.file +
    loc +
    (issue.key ? ' [' + issue.key + ']' : '') +
    ' ' +
    issue.message
  )
}
