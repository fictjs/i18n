import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { glob } from 'tinyglobby'
import type { ParsedInputs } from './inputs.js'
import type { ResolvedConfig } from './config.js'
import type { Project, Diagnostic } from './catalogs.js'

type Kind = 'text' | 'rich' | 'has'
export interface Reference {
  file: string
  line: number
  column: number
  namespace: string | null
  key: string | null
  prefix?: string
  kind: Kind | 'escape' | 'definition'
  definition?: { start: number; end: number; message: string; description?: string }
}
type Binding =
  | { type: 'module'; name: string }
  | { type: 'import'; name: string }
  | { type: 'reader'; namespace: string | null; kind: Kind }
  | { type: 'binding'; namespace: string | null }
  | { type: 'instance' }
  | { type: 'method'; name: string }

function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  )
    node = node.expression
  return node
}

function member(binding: Binding | undefined, key: string): Binding | undefined {
  if (binding?.type === 'module') {
    if (
      (binding.name === '@fictjs/i18n' &&
        ['useI18n', 'useTranslations', 'createI18n', 'I18nProvider', 'msg'].includes(key)) ||
      (binding.name === '@fictjs/i18n/rich' && key === 'Trans') ||
      (binding.name === '@fictjs/i18n/server' && ['createServerI18n', 'hydrateI18n'].includes(key))
    )
      return { type: 'import', name: key }
  }
  if (binding?.type === 'binding' && ['t', 'rich', 'has'].includes(key))
    return {
      type: 'reader',
      namespace: binding.namespace,
      kind: key === 't' ? 'text' : (key as Kind),
    }
  if (binding?.type === 'instance' && ['translate', 'rich', 'has', 'getTranslator'].includes(key))
    return { type: 'method', name: key }
}

/** Use TypeScript's binder only. Resolving dependencies or type checking the entire application is unnecessary. */
export function extractSource(
  file: string,
  text: string,
  defaultNamespace = 'common',
): Reference[] {
  if (!text.includes('@fictjs/i18n')) return []
  const filename = resolve(file)
  const options: ts.CompilerOptions = {
    noResolve: true,
    noLib: true,
    types: [],
    allowJs: true,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.Latest,
  }
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true)
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (path) => (path === filename ? source : undefined)
  const checker = ts.createProgram([filename], options, host).getTypeChecker()
  const result: Reference[] = []
  const cache = new Map<ts.Node, Binding | undefined>()
  function declaration(node: ts.Identifier) {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : ts.isExportSpecifier(node.parent)
        ? checker.getExportSpecifierLocalTargetSymbol(node.parent)
        : checker.getSymbolAtLocation(node)
    return symbol?.declarations?.[0]
  }
  function initializer(node: ts.Identifier) {
    const d = declaration(node)
    return d &&
      ts.isVariableDeclaration(d) &&
      ts.isVariableDeclarationList(d.parent) &&
      d.parent.flags & ts.NodeFlags.Const
      ? d.initializer
      : undefined
  }
  function descriptor(node: ts.CallExpression) {
    const callee = binding(node.expression)
    if (callee?.type !== 'import' || callee.name !== 'msg') return
    if (node.arguments.length !== 1) return null
    const fields: Record<string, string> = Object.create(null)
    const object = unwrap(node.arguments[0]!)
    if (!ts.isObjectLiteralExpression(object)) return null
    for (const p of object.properties) {
      if (!ts.isPropertyAssignment(p) || (!ts.isIdentifier(p.name) && !ts.isStringLiteral(p.name)))
        return null
      const key = p.name.text
      const value = unwrap(p.initializer)
      if (
        !['id', 'namespace', 'message', 'description'].includes(key) ||
        Object.hasOwn(fields, key) ||
        !ts.isStringLiteralLike(value)
      )
        return null
      fields[key] = value.text
    }
    if (!fields.id || fields.message === undefined) return null
    return {
      id: fields.id,
      namespace: fields.namespace ?? defaultNamespace,
      message: fields.message,
      ...(fields.description ? { description: fields.description } : {}),
    }
  }
  function literal(input: ts.Expression | undefined, depth = 0): string | null {
    if (!input || depth > 12) return null
    const node = unwrap(input)
    if (ts.isStringLiteralLike(node)) return node.text
    if (ts.isCallExpression(node)) return descriptor(node)?.id ?? null
    if (ts.isIdentifier(node)) return literal(initializer(node), depth + 1)
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = literal(node.left, depth + 1),
        right = literal(node.right, depth + 1)
      if (left !== null && right !== null) return left + right
    }
    return null
  }
  function namespace(node: ts.Expression | undefined) {
    return node === undefined ? defaultNamespace : literal(node)
  }
  function binding(input: ts.Expression | undefined): Binding | undefined {
    if (!input) return
    const node = unwrap(input)
    if (cache.has(node)) return cache.get(node)
    cache.set(node, undefined)
    const value = infer(node)
    cache.set(node, value)
    return value
  }
  function infer(node: ts.Expression): Binding | undefined {
    if (ts.isIdentifier(node)) {
      const d = declaration(node)
      if (!d) return
      if (ts.isImportSpecifier(d) || ts.isNamespaceImport(d)) {
        const decl = ts.isImportSpecifier(d) ? d.parent.parent.parent : d.parent.parent
        if (!ts.isImportDeclaration(decl) || !ts.isStringLiteral(decl.moduleSpecifier)) return
        const pkg: Binding = { type: 'module', name: decl.moduleSpecifier.text }
        return ts.isImportSpecifier(d) ? member(pkg, (d.propertyName ?? d.name).text) : pkg
      }
      if (ts.isBindingElement(d) && ts.isVariableDeclaration(d.parent.parent)) {
        const name = d.propertyName ?? d.name
        if (ts.isIdentifier(name) || ts.isStringLiteralLike(name))
          return member(binding(d.parent.parent.initializer), name.text)
      }
      return binding(initializer(node))
    }
    if (ts.isPropertyAccessExpression(node)) return member(binding(node.expression), node.name.text)
    if (ts.isElementAccessExpression(node))
      return member(binding(node.expression), literal(node.argumentExpression) ?? '')
    if (ts.isCallExpression(node)) {
      const callee = binding(node.expression)
      if (callee?.type === 'import') {
        if (callee.name === 'useI18n')
          return { type: 'binding', namespace: namespace(node.arguments[0]) }
        if (callee.name === 'useTranslations')
          return { type: 'reader', namespace: namespace(node.arguments[0]), kind: 'text' }
        if (
          callee.name === 'createI18n' ||
          callee.name === 'createServerI18n' ||
          callee.name === 'hydrateI18n'
        )
          return { type: 'instance' }
      }
      if (callee?.type === 'method' && callee.name === 'getTranslator')
        return { type: 'reader', namespace: namespace(node.arguments[0]), kind: 'text' }
    }
  }
  function record(node: ts.Node, kind: Reference['kind'], ns: string | null, arg?: ts.Expression) {
    const pos = source.getLineAndCharacterOfPosition(node.getStart(source))
    const key = literal(arg)
    let prefix = ''
    if (arg && key === null) {
      const exp = unwrap(arg)
      if (ts.isTemplateExpression(exp)) prefix = exp.head.text
      if (ts.isBinaryExpression(exp) && exp.operatorToken.kind === ts.SyntaxKind.PlusToken)
        prefix = literal(exp.left) ?? ''
    }
    result.push({
      file,
      line: pos.line + 1,
      column: pos.character + 1,
      namespace: ns,
      key,
      kind,
      ...(prefix ? { prefix } : {}),
    })
  }
  function escaped(node: ts.Expression) {
    let parent = node.parent
    while (
      ts.isParenthesizedExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isTypeAssertionExpression(parent)
    ) {
      node = parent
      parent = node.parent
    }
    if (ts.isVariableDeclaration(parent)) {
      if (parent.name === node) return false
      if (
        !ts.isVariableDeclarationList(parent.parent) ||
        !(parent.parent.flags & ts.NodeFlags.Const)
      )
        return true
      if (
        ts.isObjectBindingPattern(parent.name) &&
        parent.name.elements.some(
          (e) => e.dotDotDotToken || (e.propertyName && ts.isComputedPropertyName(e.propertyName)),
        )
      )
        return true
      return !!(ts.getCombinedModifierFlags(parent) & ts.ModifierFlags.Export)
    }
    if (ts.isPropertyAccessExpression(parent))
      return parent.expression === node && binding(node)?.type === 'reader'
    if (
      ts.isElementAccessExpression(parent) &&
      parent.expression === node &&
      literal(parent.argumentExpression) !== null
    )
      return false
    if (ts.isCallExpression(parent) && parent.expression === node) return false
    return (
      !ts.isBindingElement(parent) && !ts.isImportSpecifier(parent) && !ts.isNamespaceImport(parent)
    )
  }
  function isProviderValue(node: ts.Expression) {
    if (!ts.isJsxExpression(node.parent)) return false
    const attr = node.parent.parent
    if (!ts.isJsxAttribute(attr) || attr.name.getText() !== 'value') return false
    const parent = attr.parent.parent
    if (
      !(ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) ||
      ts.isJsxNamespacedName(parent.tagName)
    )
      return false
    const provider = binding(parent.tagName)
    return provider?.type === 'import' && provider.name === 'I18nProvider'
  }
  function canReadMessages(ref: Binding | undefined) {
    if (ref?.type === 'module')
      return ['@fictjs/i18n', '@fictjs/i18n/server', '@fictjs/i18n/rich'].includes(ref.name)
    return ref?.type === 'import' && !['I18nProvider', 'msg'].includes(ref.name)
  }
  function visit(node: ts.Node) {
    if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const pkg: Binding = { type: 'module', name: node.moduleSpecifier.text }
      const clause = node.exportClause
      const forwards =
        clause && ts.isNamedExports(clause)
          ? clause.elements.some(
              (e) => !e.isTypeOnly && canReadMessages(member(pkg, (e.propertyName ?? e.name).text)),
            )
          : canReadMessages(pkg)
      if (forwards) record(node, 'escape', null)
    }
    if (ts.isCallExpression(node)) {
      const callee = binding(node.expression)
      if (callee?.type === 'import' && callee.name === 'msg') {
        const data = descriptor(node)
        const start = node.getStart(source)
        const { line, character } = source.getLineAndCharacterOfPosition(start)
        result.push({
          file,
          line: line + 1,
          column: character + 1,
          kind: 'definition',
          namespace: data?.namespace ?? null,
          key: data?.id ?? null,
          ...(data
            ? {
                definition: {
                  start,
                  end: node.getEnd(),
                  message: data.message,
                  ...(data.description ? { description: data.description } : {}),
                },
              }
            : {}),
        })
      }
      if (callee?.type === 'import' && callee.name === 'Trans') {
        const props = node.arguments[0] && unwrap(node.arguments[0])
        let ns: string | null = defaultNamespace
        let key: ts.Expression | undefined
        if (!props || !ts.isObjectLiteralExpression(props)) ns = null
        else
          for (const prop of props.properties) {
            if (
              !ts.isPropertyAssignment(prop) ||
              (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name))
            ) {
              ns = null
              key = undefined
            } else if (prop.name.text === 'namespace') ns = literal(prop.initializer)
            else if (prop.name.text === 'id') key = prop.initializer
          }
        record(node, 'rich', ns, key)
      }
      if (callee?.type === 'reader') record(node, callee.kind, callee.namespace, node.arguments[0])
      if (callee?.type === 'method' && callee.name !== 'getTranslator')
        record(
          node,
          callee.name === 'translate' ? 'text' : (callee.name as Kind),
          literal(node.arguments[0]),
          node.arguments[1],
        )
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = ts.isJsxNamespacedName(node.tagName) ? undefined : binding(node.tagName)
      if (tag?.type === 'import' && tag.name === 'Trans') {
        let ns: string | null = defaultNamespace
        let key: ts.Expression | undefined
        for (const attr of node.attributes.properties) {
          if (ts.isJsxSpreadAttribute(attr)) {
            ns = null
            key = undefined
            continue
          }
          const value =
            attr.initializer && ts.isJsxExpression(attr.initializer)
              ? attr.initializer.expression
              : attr.initializer
          if (attr.name.getText() === 'namespace') ns = literal(value)
          if (attr.name.getText() === 'id') key = value
        }
        record(node, 'rich', ns, key)
      }
    }
    if (
      (ts.isIdentifier(node) ||
        ts.isCallExpression(node) ||
        ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)) &&
      escaped(node)
    ) {
      const ref = binding(node)
      if (ref?.type === 'reader' || ref?.type === 'binding') record(node, 'escape', ref.namespace)
      if (
        ref?.type === 'method' ||
        (ref?.type === 'instance' && !isProviderValue(node)) ||
        (canReadMessages(ref) &&
          !ts.isJsxSelfClosingElement(node.parent) &&
          !ts.isJsxOpeningElement(node.parent) &&
          !ts.isJsxClosingElement(node.parent))
      )
        record(node, 'escape', null)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return result
}

export interface Usage {
  files: string[]
  references: Reference[]
  used: Map<string, Set<string>>
}

export function analyzeUsage(
  project: Project,
  references: Reference[],
  files: string[] = [],
): Usage {
  const { config, catalogs, diagnostics } = project
  const bases = new Map(
    catalogs.filter((c) => c.locale === config.sourceLocale).map((c) => [c.namespace, c]),
  )
  const used = new Map([...bases.keys()].map((ns) => [ns, new Set<string>()]))
  const keep = config.keep
  const unknown = config.validation.unknownKeys
  for (const ref of references) {
    if (ref.kind === 'definition' && !ref.definition) continue
    const { namespace: ns, key } = ref
    const issue: Diagnostic = {
      level: unknown === 'off' ? 'warn' : unknown,
      file: ref.file,
      line: ref.line,
      column: ref.column,
      code: 'unknown-key',
      message: 'Unknown translation',
      key: (ns ?? '*') + '.' + (key ?? '*'),
    }
    if (ns !== null && (!bases.has(ns) || (key !== null && !bases.get(ns)!.entries.has(key)))) {
      if (unknown !== 'off') diagnostics.push(issue)
      continue
    }
    for (const [name, base] of bases) {
      if (ns !== null && name !== ns) continue
      const keys = used.get(name)!
      if (key === null) {
        for (const k of base.entries.keys())
          if (!ref.prefix || k.startsWith(ref.prefix)) keys.add(k)
      } else {
        const entry = base.entries.get(key)
        if (!entry) continue
        if (ref.kind === 'text' && Object.values(entry.args).includes('tag'))
          diagnostics.push({
            ...issue,
            level: 'error',
            code: 'rich-message',
            message: 'Use rich or <Trans> for tagged messages',
          })
        keys.add(key)
      }
    }
  }
  for (const [ns, base] of bases) {
    const keys = used.get(ns)!
    for (const [k, entry] of base.entries) {
      const full = ns + '.' + k
      if (
        !references.length ||
        keep.some((rule) =>
          rule.endsWith('*') ? full.startsWith(rule.slice(0, -1)) : full === rule,
        )
      )
        keys.add(k)
      if (!keys.has(k) && config.validation.unusedKeys !== 'off') {
        diagnostics.push({
          level: config.validation.unusedKeys,
          code: 'unused-key',
          file: base.file,
          line: entry.line,
          column: entry.column,
          key: k,
          message: 'No static references found',
        })
      }
    }
  }
  if (config.compiler.treeShaking && !references.length)
    diagnostics.push({
      level: 'warn',
      code: 'skipped-pruning',
      file: config.include.join(', '),
      message: 'No translation calls found. Keeping all messages.',
    })
  return { files, references, used }
}

export async function collectSources(config: ResolvedConfig, inputs?: ParsedInputs) {
  const files = (
    await glob([...config.include], {
      cwd: config.root,
      onlyFiles: true,
      followSymbolicLinks: false,
      ignore: [
        '**/node_modules/**',
        '**/*.d.ts',
        relative(config.root, config.output).replaceAll('\\', '/') + '/**',
        ...config.exclude,
      ],
    })
  ).sort()
  const references: Reference[] = []
  for (const file of files) {
    const text = await readFile(resolve(config.root, file), 'utf8')
    if (!text.includes('@fictjs/i18n')) continue
    const parse = () => extractSource(file, text, config.defaultNamespace)
    const refs = inputs ? inputs.sources.read(file, text, parse) : parse()
    for (const ref of refs) references.push(ref)
  }
  return { files, references }
}

export async function scanProject(project: Project): Promise<Usage> {
  const { files, references } = project.sources ?? (await collectSources(project.config))
  return analyzeUsage(project, references, files)
}
