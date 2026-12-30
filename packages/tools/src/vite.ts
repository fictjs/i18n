import MagicString from 'magic-string'
import { extractSource } from './extract.js'
import { resolve } from 'node:path'
import { normalizePath, type Plugin } from 'vite'
import type { ProjectOptions } from './config.js'
import { createProjectCompiler, type BuildResult } from './generate.js'
import { formatDiagnostic } from './catalogs.js'
import { digest } from './output.js'
import { inputKind } from './watch.js'

function client(event: string) {
  return `
if (import.meta.hot) {
  const latest=new Map()
  const listeners=new Set()
  for(const [locale,group] of Object.entries(catalogs)){
    for(const [ns,load] of Object.entries(group)){
      if(typeof load!=='function') continue
      const key=locale+'/'+ns
      group[ns]=Object.assign(async context=>{
        const catalog=latest.get(key) ?? await load(context)
        return latest.get(key) ?? catalog
      },load)
    }
  }
  options.subscribeCatalogs=publish=>{
    listeners.add(publish)
    return ()=>listeners.delete(publish)
  }
  import.meta.hot.on('${event}',updates=>{
    for(const {locale,namespace,catalog} of updates)latest.set(locale+'/'+namespace,catalog)
    for(const publish of listeners)publish(updates)
  })
  import.meta.hot.on('${event}:error',message=>console.error(message))
  import.meta.hot.dispose(()=>{listeners.clear();latest.clear()})
}
`
}

export interface I18nPluginOptions extends ProjectOptions {
  hmr?: boolean
}

export function i18n(options: I18nPluginOptions = {}): Plugin {
  let current: BuildResult
  let build: ReturnType<typeof createProjectCompiler>
  let root = '',
    event = ''
  let dev = false
  const closed = new WeakSet<object>()
  let queue = Promise.resolve()
  async function compile() {
    const result = await build()
    if (!result.ok)
      throw new Error(
        result.project.diagnostics
          .filter((d) => d.level === 'error')
          .map(formatDiagnostic)
          .join('\n'),
      )
    return result
  }
  function inputs(result: BuildResult) {
    return [
      ...(result.file ? [result.file] : []),
      ...result.project.catalogs.map((c) => resolve(root, c.file)),
      ...result.usage.files.map((file) => resolve(root, file)),
    ]
  }
  return {
    name: 'fict-i18n',
    enforce: 'pre',
    config(_, env) {
      if (env.command !== 'serve' || options.hmr === false) return
      // Other plugins can independently reload every changed JS file even after
      // hotUpdate returns []. Track source inputs and invalidate generated modules ourselves.
      const ignored = (file: string) => {
        if (!current) return false
        const out = normalizePath(current.project.config.output) + '/'
        const path = normalizePath(file)
        return (
          path.startsWith(out) && path !== out + 'messages' && !path.startsWith(out + 'messages/')
        )
      }
      return { server: { watch: { ignored: [ignored] } } }
    },
    async configResolved(config) {
      root = resolve(config.root, options.root ?? '.')
      dev = config.command === 'serve' && options.hmr !== false
      event = 'fict-i18n:' + digest(root).slice(0, 12)
      build = createProjectCompiler({ ...options, root })
      current = await compile()
      for (const issue of current.project.diagnostics) config.logger.warn(formatDiagnostic(issue))
    },
    buildStart() {
      if (!dev) for (const file of inputs(current)) this.addWatchFile(file)
    },
    closeBundle() {
      // A restart can create the next environment before closing the old one.
      // Drain accepted writes and ignore late notifications from the old watcher.
      if (!dev) return
      closed.add(this.environment)
      return queue
    },
    async watchChange(file) {
      if (!dev && inputKind(current.project.config, file, current.file)) current = await compile()
    },
    transform(code, id, meta) {
      const file = id.split('?')[0]!
      if (
        code.includes('@fictjs/i18n') &&
        code.includes('msg') &&
        inputKind(current.project.config, file, current.file) === 'source'
      ) {
        // Parse the actual input of this hook. Earlier transforms can move source offsets.
        const refs = extractSource(file, code, current.project.config.defaultNamespace)
        const output = new MagicString(code)
        for (const { definition, key } of refs) {
          if (definition && key)
            output.overwrite(definition.start, definition.end, JSON.stringify(key))
        }
        if (output.hasChanged())
          return {
            code: output.toString(),
            map: output.generateMap({ hires: true, source: file, includeContent: true }),
          }
      }
      if (
        !dev ||
        meta?.ssr ||
        normalizePath(id.split('?')[0]!) !==
          normalizePath(resolve(current.project.config.output, 'catalogs.js'))
      )
        return
      return { code: code + client(event), map: null }
    },
    async hotUpdate({ file, server, modules, timestamp }) {
      if (!dev || closed.has(this.environment)) return
      const path = normalizePath(file)
      const out = normalizePath(current.project.config.output) + '/'
      if (path.startsWith(out) && !path.startsWith(out + 'messages/')) {
        for (const mod of modules)
          this.environment.moduleGraph.invalidateModule(mod, new Set(), timestamp, true)
        return []
      }
      const kind = inputKind(current.project.config, resolve(file), current.file)
      if (!kind || this.environment.name !== 'client') return
      const env = this.environment
      queue = queue.then(async () => {
        const before = current
        try {
          current = await compile()
        } catch (error) {
          const message = '[fict-i18n] ' + (error as Error).message
          server.config.logger.error(message)
          env.hot.send({ type: 'custom', event: event + ':error', data: message })
          return
        }
        for (const file of [...current.written, ...current.removed]) {
          for (const environment of Object.values(server.environments)) {
            const graph = environment.moduleGraph
            for (const mod of graph.getModulesByFile(normalizePath(file)) ?? [])
              graph.invalidateModule(mod, new Set(), timestamp, true)
          }
        }
        if (
          kind === 'config' ||
          before.files.get('catalogs.js') !== current.files.get('catalogs.js')
        ) {
          env.hot.send({ type: 'full-reload' })
          return
        }
        const changes = []
        for (const [locale, group] of current.catalogs) {
          for (const [namespace, catalog] of group) {
            if (
              JSON.stringify(before.catalogs.get(locale)?.get(namespace)) !==
              JSON.stringify(catalog)
            )
              changes.push({ locale, namespace, catalog })
          }
        }
        if (changes.length) env.hot.send({ type: 'custom', event, data: changes })
      })
      await queue
      if (kind !== 'source') return []
    },
  }
}

export default i18n
