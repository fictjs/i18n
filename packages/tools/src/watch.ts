import { watch } from 'chokidar'
import { matchesGlob, resolve, relative, sep } from 'node:path'
import type { ResolvedConfig } from './config.js'
import { createProjectCompiler, type BuildOptions, type BuildResult } from './generate.js'

export function inputKind(config: ResolvedConfig, path: string, configFile?: string) {
  if (path === configFile) return 'config'
  if (path === config.output || path.startsWith(config.output + sep)) return
  const file = relative(config.root, path).replaceAll('\\', '/')
  if (matchesGlob(file, config.messages.replace('{locale}', '*').replace('{namespace}', '*')))
    return 'catalog'
  if (
    !file.endsWith('.d.ts') &&
    config.include.some((pattern) => matchesGlob(file, pattern)) &&
    !config.exclude.some((pattern) => matchesGlob(file, pattern))
  )
    return 'source'
}

/** Serialize overlapping saves. A failed build reports diagnostics but keeps watching. */
export async function watchProject(
  options: BuildOptions,
  report: (update: BuildResult | Error) => void,
) {
  const root = resolve(options.root ?? process.cwd())
  const compile = createProjectCompiler(options)
  let previous: BuildResult | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  let queue = Promise.resolve()
  function rebuild() {
    queue = queue.then(async () => {
      if (closed) return
      let update: BuildResult | Error
      try {
        update = previous = await compile()
      } catch (error) {
        update = error instanceof Error ? error : new Error(String(error))
      }
      if (!closed) report(update)
    })
    return queue
  }
  const watcher = watch(
    [root, ...(typeof options.config === 'string' ? [resolve(root, options.config)] : [])],
    {
      ignoreInitial: true,
      followSymlinks: false,
      ignored: (path) =>
        relative(root, path)
          .split(sep)
          .some((name) => ['node_modules', '.git', '.cache', '.fict'].includes(name)),
    },
  )
  watcher.on('all', (event, path) => {
    if (event === 'addDir' || event === 'unlinkDir' || closed) return
    if (previous && !inputKind(previous.project.config, path, previous.file)) return
    if (!previous && path.includes('.fict-i18n.json')) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      void rebuild()
    }, 60)
  })
  await new Promise<void>((resolve, reject) => {
    watcher.once('ready', () => {
      watcher.off('error', reject)
      resolve()
    })
    watcher.once('error', reject)
  }).catch(async (error) => {
    await watcher.close()
    throw error
  })
  watcher.on('error', (error) => report(error instanceof Error ? error : new Error(String(error))))
  await rebuild()
  return async () => {
    closed = true
    clearTimeout(timer)
    await watcher.close()
    await queue
  }
}
