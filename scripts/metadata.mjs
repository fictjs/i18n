import { deepStrictEqual, ok } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformSync } from '@fictjs/compiler'
import {
  serializeCompatibleMetadata,
  parseModuleReactiveMetadata,
} from '@fictjs/compiler/graph-host'

export function emitMetadata(dir, entry, source) {
  const filename = join(dir, 'src', source + '.ts')
  const result = transformSync({ filename, code: readFileSync(filename, 'utf8') })
  deepStrictEqual(
    result.diagnostics.filter((d) => d.severity === 'error'),
    [],
  )
  const contract = JSON.parse(readFileSync(join(dir, 'contracts', entry + '.json'), 'utf8'))
  const generated = result.moduleMetadata
  deepStrictEqual(
    generated,
    { version: 3, exports: {}, hooks: contract },
    'Unexpected public reader contract in ' + source,
  )
  // Expose the direct entry bindings rather than workspace paths in origins.
  generated.origins = Object.fromEntries(Object.keys(contract).map((key) => [key, ['', key]]))
  for (const version of [1, 2, 3]) {
    const data =
      version === 3 ? JSON.stringify(generated) : serializeCompatibleMetadata(generated, version)
    ok(parseModuleReactiveMetadata(data), 'Invalid Fict metadata v' + version)
    const suffix = version === 1 ? '' : '.v' + version
    writeFileSync(join(dir, 'dist', entry + '.fict.meta' + suffix + '.json'), data + '\n')
  }
}
