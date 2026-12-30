import { batch, untrack } from '@fictjs/runtime'
import { createSignal, type Signal } from '@fictjs/runtime/advanced'
import { normalizeCatalog, type CatalogInput, type CompiledCatalog } from './catalog.js'
import { canonicalLocale } from './locale.js'

export interface LoadContext {
  locale: string
  namespace: string
  signal: AbortSignal
}
export interface CatalogLoader {
  (context: LoadContext): CatalogInput | PromiseLike<CatalogInput | { default: CatalogInput }>
  /** Generated only when this locale covers every known key in the namespace. */
  readonly complete?: boolean
}
export type CatalogSource = CatalogInput | CatalogLoader
export type Catalogs = Readonly<Record<string, Readonly<Record<string, CatalogSource>>>>
export type LoadedCatalogs = Record<string, Record<string, CompiledCatalog>>

interface Flight {
  controller: AbortController
  result: Promise<CompiledCatalog>
  users: number
  settled: boolean
}
interface Cell {
  locale: string
  namespace: string
  content: Signal<CompiledCatalog | undefined>
  source?: CatalogSource
  flight?: Flight
  revision: number
}
interface Change {
  cell: Cell
  revision: number
  catalog: CompiledCatalog
}

function cellId(locale: string, namespace: string) {
  return locale + '\0' + namespace
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

function unwrap(input: CatalogInput | { default: CatalogInput }): CompiledCatalog {
  if (
    Object.hasOwn(input, 'default') &&
    'default' in input &&
    typeof input.default === 'object' &&
    (Object.keys(input).length === 1 || Object.prototype.toString.call(input) === '[object Module]')
  ) {
    return normalizeCatalog(input.default)
  }
  return normalizeCatalog(input as CatalogInput)
}

/** Signals belong to namespace slots. Deferred catalogs enter them only at commit. */
export class CatalogRegistry {
  private cells = new Map<string, Cell>()
  private recent = new Set<Cell>()
  private closed = false

  constructor(
    catalogs: Catalogs,
    private readonly limit = Infinity,
  ) {
    if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 1))
      throw new RangeError('Invalid catalog capacity')
    const seen = new Set<string>()
    for (const [tag, namespaces] of Object.entries(catalogs)) {
      const locale = canonicalLocale(tag)
      if (seen.has(locale)) throw new RangeError('Duplicate catalog locale: ' + locale)
      seen.add(locale)
      for (const [namespace, source] of Object.entries(namespaces)) {
        const cell = this.cell(locale, namespace)
        cell.source = source
        if (typeof source !== 'function') cell.content(normalizeCatalog(source))
      }
    }
  }

  private cell(locale: string, namespace: string) {
    if (this.closed) throw new Error('I18n instance disposed')
    if (!namespace || namespace.includes('\0')) throw new TypeError('Invalid namespace')
    const id = cellId(locale, namespace)
    let cell = this.cells.get(id)
    if (!cell) {
      cell = {
        locale,
        namespace,
        content: createSignal<CompiledCatalog | undefined>(undefined),
        revision: 0,
      }
      this.cells.set(id, cell)
    }
    return cell
  }

  read(locale: string, namespace: string) {
    const cell = this.cell(locale, namespace)
    const catalog = cell.content()
    if (catalog) this.touch(cell)
    return catalog
  }

  private touch(cell: Cell) {
    if (this.limit !== Infinity && typeof cell.source === 'function') {
      this.recent.delete(cell)
      this.recent.add(cell)
    }
  }

  private acquire(cell: Cell, source: CatalogSource): Flight {
    if (cell.flight) {
      cell.flight.users++
      return cell.flight
    }
    const controller = new AbortController()
    const { signal } = controller
    const task = Promise.resolve()
      .then(() => {
        signal.throwIfAborted()
        return typeof source === 'function'
          ? source({ locale: cell.locale, namespace: cell.namespace, signal })
          : source
      })
      .then(unwrap)
    const flight: Flight = {
      controller,
      users: 1,
      settled: false,
      result: raceAbort(task, signal).finally(() => {
        flight.settled = true
      }),
    }
    cell.flight = flight
    return flight
  }

  async prepare(chain: readonly string[], namespaces: readonly string[], signal: AbortSignal) {
    signal.throwIfAborted()
    const leases = new Map<Cell, Flight>()
    const jobs: Promise<Change>[] = []
    try {
      for (const namespace of new Set(namespaces)) {
        let found = false
        for (const locale of chain) {
          const cell = this.cell(locale, namespace)
          const current = untrack(cell.content)
          const complete = typeof cell.source === 'function' && cell.source.complete
          if (current) {
            jobs.push(Promise.resolve({ cell, revision: cell.revision, catalog: current }))
            found = true
            if (complete) break
            continue
          }
          if (!cell.source) continue
          found = true
          const { revision } = cell
          const flight = this.acquire(cell, cell.source)
          leases.set(cell, flight)
          jobs.push(flight.result.then((catalog) => ({ cell, catalog, revision })))
          if (complete) break
        }
        if (!found) throw new Error('No catalog for ' + namespace + ' in ' + chain.join(', '))
      }
      return await raceAbort(Promise.all(jobs), signal)
    } finally {
      // Promise handlers must remain attached even when a later namespace was unknown.
      for (const job of jobs) void job.catch(() => {})
      for (const [cell, flight] of leases) {
        if (--flight.users === 0) {
          if (cell.flight === flight) delete cell.flight
          if (!flight.settled) flight.controller.abort()
        }
      }
    }
  }

  commit(changes: readonly Change[]) {
    if (this.closed) throw new Error('I18n instance disposed')
    for (const { cell, revision } of changes) {
      if (cell.revision !== revision) throw new Error('Catalog was invalidated: ' + cell.namespace)
    }
    batch(() => {
      for (const { cell, catalog } of changes) {
        cell.content(catalog)
        this.touch(cell)
      }
    })
  }

  replace(tag: string, namespace: string, input?: CatalogInput) {
    const locale = canonicalLocale(tag)
    const next = input === undefined ? undefined : normalizeCatalog(input)
    const cell = this.cell(locale, namespace)
    cell.revision++
    cell.flight?.controller.abort()
    delete cell.flight
    this.recent.delete(cell)
    cell.content(next)
    if (next) this.touch(cell)
  }

  evict(protectedLocales: readonly string[], namespaces: ReadonlySet<string>) {
    for (const cell of this.recent) {
      if (this.recent.size <= this.limit) break
      if (cell.flight || (protectedLocales.includes(cell.locale) && namespaces.has(cell.namespace)))
        continue
      this.replace(cell.locale, cell.namespace)
    }
  }

  snapshot(locales: readonly string[], namespaces: readonly string[]): LoadedCatalogs {
    const output: LoadedCatalogs = Object.create(null)
    for (const locale of locales) {
      for (const namespace of namespaces) {
        const value = untrack(() => this.read(locale, namespace))
        if (value) (output[locale] ??= Object.create(null))[namespace] = value
      }
    }
    return output
  }

  dispose() {
    this.closed = true
    for (const cell of this.cells.values()) cell.flight?.controller.abort()
    this.cells.clear()
    this.recent.clear()
  }
}
