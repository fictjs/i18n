import { parseArgs } from 'node:util'
import { join, resolve } from 'node:path'
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { formatDiagnostic } from './catalogs.js'
import { compileProject, inspectProject } from './generate.js'
import { isPseudoLocale, pseudoLocalize } from './pseudo.js'
import type { BuildOptions } from './generate.js'
type ConsoleIO = Pick<Console, 'log' | 'error'>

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
  for (const name of [...Object.keys(files), 'fict-i18n.config.js', 'fict-i18n.config.mjs']) {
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

async function main(args: string[], io: ConsoleIO) {
  const { values, positionals } = parseArgs({
    args,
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
    io.log(help)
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
    io.log(
      values.json
        ? JSON.stringify({ created })
        : 'Created ' + created.join(', ') + '. Run fict-i18n compile.',
    )
    return
  }
  const options: BuildOptions = {
    strict: values.strict ?? false,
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
        if (values.json) io.log(JSON.stringify({ ok: false, message: result.message }))
        else io.error(result.message)
        return
      }
      const {
        project: { diagnostics },
        ok,
        written,
        removed,
      } = result
      if (values.json) io.log(JSON.stringify({ ok, diagnostics, written, removed }))
      else {
        for (const issue of diagnostics) io.error(formatDiagnostic(issue))
        io.log(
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
  const status = errors || (values.strict && warnings) ? 1 : 0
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
    io.log(
      JSON.stringify(
        { sourceLocale: config.sourceLocale, catalogs, references: usage.references, diagnostics },
        null,
        2,
      ),
    )
    return status
  }
  if (command === 'pseudo') {
    const locale = values.locale ?? 'en-XA'
    if (!isPseudoLocale(locale)) throw new Error('Use --locale en-XA or ar-XB')
    for (const issue of diagnostics) io.error(formatDiagnostic(issue))
    if (!errors)
      io.log(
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
    return status
  }
  if (values.json) {
    io.log(JSON.stringify({ ...counts, diagnostics }))
    return status
  }
  for (const issue of diagnostics) io.error(formatDiagnostic(issue))
  io.log(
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
  return status
}
export async function runCli(args: string[], io: ConsoleIO = console) {
  try {
    return (await main(args, io)) ?? 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (args.includes('--json'))
      io.log(JSON.stringify({ errors: 1, diagnostics: [{ level: 'error', code: 'cli', message }] }))
    else io.error('fict-i18n: ' + message)
    return 1
  }
}
