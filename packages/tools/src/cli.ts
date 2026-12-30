#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { join, resolve } from 'node:path'
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { formatDiagnostic } from './catalogs.js'
import { compileProject, inspectProject } from './generate.js'
import { isPseudoLocale, pseudoLocalize } from './pseudo.js'
import type { ProjectOptions } from './config.js'

const help = `Usage: fict-i18n <command> [options]

  init        Create a TypeScript config and two example catalogs
  check       Check syntax, argument compatibility and source references
  extract     Print message contracts and call sites as JSON
  typegen     Write TypeScript declarations
  compile     Build runtime catalogs and declarations
  watch       Compile on changes until interrupted
  pseudo      Print pseudo-localized dictionaries as JSON

  --root <dir>      Project root (defaults to current working directory)
  --config <file>   Project config, relative to root
  --locale <tag>    Build a static locale or choose en-XA / ar-XB for pseudo
  --json            Print a machine-readable report
  --strict          Return an error when there are warnings
  --help, -h        Show this help`

async function init(root: string) {
  const files: Record<string, string> = {
    'fict-i18n.config.ts': `import {defineConfig} from '@fictjs/i18n-tools'

export default defineConfig({
  sourceLocale: 'en',
  locales: ['en', 'zh-CN'],
  defaultNamespace: 'common',
  messages: 'locales/{locale}/{namespace}.json',
  output: 'src/i18n.generated',
})
`,
    'locales/en/common.json':
      JSON.stringify(
        { welcome: 'Welcome, {name}!', items: '{count, plural, one {# item} other {# items}}' },
        null,
        2,
      ) + '\n',
    'locales/zh-CN/common.json':
      JSON.stringify({ welcome: '欢迎，{name}！', items: '共 {count} 项' }, null, 2) + '\n',
  }
  await mkdir(root, { recursive: true })
  for (const name of Object.keys(files)) {
    const parts = name.split('/')
    for (let i = 1; i <= parts.length; i++) {
      const path = join(root, ...parts.slice(0, i))
      try {
        const info = await lstat(path)
        if (!info.isDirectory() || i === parts.length)
          throw new Error('Refusing to overwrite ' + path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
  for (const [name, source] of Object.entries(files)) {
    const path = join(root, name)
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, source, { flag: 'wx' })
  }
  return Object.keys(files)
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      root: { type: 'string' },
      config: { type: 'string' },
      locale: { type: 'string' },
      json: { type: 'boolean' },
      strict: { type: 'boolean' },
    },
  })
  const [command] = positionals
  if (!command || values.help) {
    console.log(help)
    return
  }
  if (
    positionals.length > 1 ||
    !['init', 'check', 'extract', 'compile', 'typegen', 'watch', 'pseudo'].includes(command)
  )
    throw new Error('Unknown command. Run fict-i18n --help.')
  const root = resolve(values.root ?? '.')
  if (command === 'init') {
    const created = await init(root)
    console.log(
      values.json
        ? JSON.stringify({ created })
        : 'Created ' + created.join(', ') + '. Run fict-i18n compile.',
    )
    return
  }
  const options: ProjectOptions = {
    root,
    ...(values.config ? { config: values.config } : {}),
    ...(values.locale && command !== 'pseudo'
      ? { compiler: { mode: 'static', locale: values.locale } }
      : {}),
  }
  if (command === 'watch') {
    const { watchProject } = await import('./watch.js')
    const close = await watchProject(options, (result) => {
      if (result instanceof Error) {
        if (values.json) console.log(JSON.stringify({ ok: false, message: result.message }))
        else console.error(result.message)
        return
      }
      const {
        project: { diagnostics },
        ok,
        written,
        removed,
      } = result
      if (values.json) console.log(JSON.stringify({ ok, diagnostics, written, removed }))
      else {
        for (const issue of diagnostics) console.error(formatDiagnostic(issue))
        console.log(
          (ok ? written.length + ' files written' : 'Build failed') + '. Watching for changes…',
        )
      }
    })
    for (const signal of ['SIGINT', 'SIGTERM'] as const)
      process.once(signal, () => {
        void close()
      })
    return
  }
  const result =
    command === 'compile' || command === 'typegen'
      ? await compileProject({ ...options, typesOnly: command === 'typegen' })
      : await inspectProject(options)
  const { project, usage } = result
  const { config, diagnostics } = project
  const errors = diagnostics.filter((d) => d.level === 'error').length
  const warnings = diagnostics.length - errors
  if (errors || (values.strict && warnings)) process.exitCode = 1
  const bases = project.catalogs.filter((c) => c.locale === config.sourceLocale)
  const messages = bases.reduce((sum, c) => sum + c.entries.size, 0)
  const counts = {
    messages,
    references: usage.references.length,
    errors,
    warnings,
    written: 'written' in result && Array.isArray(result.written) ? result.written.length : 0,
  }
  if (command === 'extract') {
    const catalogs = Object.fromEntries(
      bases.map((c) => [
        c.namespace,
        Object.fromEntries(
          [...c.entries].map(([key, e]) => [
            key,
            {
              text: e.text,
              description: e.description,
              args: e.args,
              file: e.file ?? c.file,
              line: e.line,
              column: e.column,
            },
          ]),
        ),
      ]),
    )
    console.log(
      JSON.stringify(
        { sourceLocale: config.sourceLocale, catalogs, references: usage.references, diagnostics },
        null,
        2,
      ),
    )
    return
  }
  if (command === 'pseudo') {
    const locale = values.locale ?? 'en-XA'
    if (!isPseudoLocale(locale)) throw new Error('Use --locale en-XA or ar-XB')
    for (const issue of diagnostics) console.error(formatDiagnostic(issue))
    if (!errors)
      console.log(
        JSON.stringify(
          Object.fromEntries(
            bases.map((c) => [
              c.namespace,
              Object.fromEntries(
                [...c.entries].map(([key, e]) => [
                  key,
                  pseudoLocalize(e.text, locale, config.compiler.ignoreTag),
                ]),
              ),
            ]),
          ),
          null,
          2,
        ),
      )
    return
  }
  if (values.json) {
    console.log(JSON.stringify({ ...counts, diagnostics }))
    return
  }
  for (const issue of diagnostics) console.error(formatDiagnostic(issue))
  console.log(
    messages +
      ' messages, ' +
      counts.references +
      ' references, ' +
      errors +
      ' errors, ' +
      warnings +
      ' warnings, ' +
      counts.written +
      ' files written',
  )
}
main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  if (process.argv.includes('--json'))
    console.log(
      JSON.stringify({ errors: 1, diagnostics: [{ level: 'error', code: 'cli', message }] }),
    )
  else console.error('fict-i18n: ' + message)
  process.exitCode = 1
})
