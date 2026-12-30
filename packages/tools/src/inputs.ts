import type { Diagnostic, Entry } from './catalogs.js'
import type { Reference } from './extract.js'
import type { ResolvedConfig } from './config.js'
import { digest } from './output.js'

interface ParsedCatalog {
  entries: [string, Entry][]
  diagnostics: Diagnostic[]
}

// Parsed data contains only arrays and plain records, never a TypeScript program.
// Freeze shared subtrees so a watch callback cannot change a later build.
function immutable<T>(data: T): T {
  if (data && typeof data === 'object' && !Object.isFrozen(data)) {
    for (const item of Object.values(data)) immutable(item)
    Object.freeze(data)
  }
  return data
}

class ParsedFiles<T> {
  private entries = new Map<string, { hash: string; data: T }>()
  private seen = new Set<string>()

  read(file: string, text: string, parse: () => T): T {
    this.seen.add(file)
    const hash = digest(text)
    const hit = this.entries.get(file)
    if (hit?.hash === hash) return hit.data
    const data = immutable(parse())
    this.entries.set(file, { hash, data })
    return data
  }

  finish() {
    for (const file of this.entries.keys()) if (!this.seen.has(file)) this.entries.delete(file)
    this.seen.clear()
  }
}

/** Owned by one compiler. Always re-read inputs so renames and rapid saves are visible. */
export class ParsedInputs {
  private signature = ''
  sources = new ParsedFiles<Reference[]>()
  catalogs = new ParsedFiles<ParsedCatalog>()

  begin(config: ResolvedConfig) {
    const signature = JSON.stringify(config)
    if (signature !== this.signature) {
      this.signature = signature
      this.sources = new ParsedFiles()
      this.catalogs = new ParsedFiles()
    }
  }

  finish() {
    this.sources.finish()
    this.catalogs.finish()
  }
}
