import { CATALOG_FORMAT, fallbackChain, type Message } from '@fictjs/i18n/core'
import type { Project } from './catalogs.js'
import type { Artifacts } from './output.js'
import { parameters } from './types.js'
import { literal } from './literal.js'

/** Encode arbitrary keys injectively as identifiers. A "then" export would break import(). */
export function messageExportName(key: string) {
  return key.replace(
    /(^[0-9]|[^A-Za-z0-9_]|^t(?=hen$)|^d(?=efault$))/gu,
    (c) => '$' + c.codePointAt(0)!.toString(16) + '$',
  )
}

const scalar = `function value(v,k) {
  if (!v || !Object.hasOwn(v,k) || !["string","number","bigint","boolean"].includes(typeof v[k])) throw new TypeError("Invalid translation value: "+k)
  return String(v[k])
}`

function expression(message: Message) {
  if (typeof message === 'string') return literal(message)
  if (message.some((p) => typeof p !== 'string' && (p === 0 || p.length !== 1))) return
  return (
    message
      .map((part) =>
        typeof part === 'string'
          ? literal(part)
          : 'value(v,' + literal(part !== 0 && part[0]) + ')',
      )
      .join('+') || '""'
  )
}

export function generateModules(project: Project, files: Artifacts, typesOnly: boolean) {
  const { config, catalogs } = project
  for (const base of catalogs.filter((c) => c.locale === config.sourceLocale)) {
    const ns = base.namespace
    const byLocale = new Map(catalogs.filter((c) => c.namespace === ns).map((c) => [c.locale, c]))
    for (const locale of config.locales) {
      const chain = fallbackChain(locale, config.fallbackLocale)
      const path = 'messages/' + locale + '/' + ns
      const functions: string[] = []
      const declarations: string[] = []
      let simple = false,
        complex = false,
        index = 0
      for (const [key, source] of base.entries) {
        const tag = chain.find((tag) => byLocale.get(tag)?.entries.has(key))
        if (!tag) continue
        const entry = byLocale.get(tag)!.entries.get(key)!
        const name = messageExportName(key)
        const rich = Object.values(source.args).includes('tag')
        const id = 'm' + index++
        const params = parameters(source)
        const alias = 'export { ' + id + ' as ' + name + ' }'
        const result = rich ? 'import("@fictjs/runtime").FictNode[]' : 'string'
        declarations.push(
          'declare function ' +
            id +
            '(' +
            (params === 'undefined' ? '' : 'values: ' + params) +
            '): ' +
            result,
          alias,
        )
        if (typesOnly) continue
        let text = expression(entry.message)
        if (text === undefined || rich) {
          complex = true
          const payload = {
            locale: tag,
            namespace: ns,
            messages: { format: CATALOG_FORMAT, messages: { [key]: entry.message } },
          }
          functions.push('let t' + id)
          text =
            '(t' +
            id +
            ' ??= ' +
            (rich ? 'createRichTranslator' : 'createTranslator') +
            '({...' +
            literal(payload) +
            ', cache, formats}))(' +
            literal(key) +
            ',v)'
        } else if (typeof entry.message !== 'string') simple = true
        functions.push('function ' + id + '(v){return ' + text + '}', alias)
      }
      if (complex)
        functions.unshift(
          'import { IntlCache, createTranslator, createRichTranslator } from "@fictjs/i18n/core"',
          'const cache = /* @__PURE__ */ new IntlCache()',
          'const formats = ' + literal(config.formats ?? {}),
        )
      if (simple) functions.unshift(scalar)
      if (!typesOnly) files.set(path + '.js', functions.join('\n') + '\nexport {}\n')
      files.set(path + '.d.ts', declarations.join('\n') + '\nexport {}\n')
    }
  }
}
