import { raceAbort } from './abort.js'
import { readCatalog } from './catalog.js'
import type { CatalogLoader, LoadContext } from './registry.js'
export type { CatalogLoader, LoadContext, Catalogs, CatalogSource } from './registry.js'

export interface HttpOptions {
  url: (context: LoadContext) => URL | string
  fetch?: typeof fetch
  headers?: HeadersInit
  /** Additional attempts on network, rate limit and transient server errors. */
  retries?: number
  timeoutMs?: number
  maxBytes?: number
}

async function readBody(response: Response, limit: number, signal: AbortSignal) {
  if (!response.body) throw new TypeError('Empty catalog response')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const cancel = () => {
    void reader.cancel(signal.reason).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  let size = 0
  let text = ''
  try {
    signal.throwIfAborted()
    for (;;) {
      const chunk = await reader.read()
      signal.throwIfAborted()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > limit) throw new RangeError('Catalog exceeds byte limit')
      text += decoder.decode(chunk.value, { stream: true })
    }
    return text + decoder.decode()
  } catch (error) {
    cancel()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

function pause(delay: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

/** Accept only versioned data on the wire. No remote modules or runtime evaluation. */
export function createHttpLoader(options: HttpOptions): CatalogLoader {
  const { retries = 0, timeoutMs = 15000, maxBytes = 2 * 1024 * 1024 } = options
  if (
    !Number.isSafeInteger(retries) ||
    retries < 0 ||
    retries > 8 ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2147483647 ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1
  )
    throw new RangeError('Invalid HTTP loader limits')
  return async (context) => {
    const { signal } = context
    signal.throwIfAborted()
    const url = options.url(context)
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      const controller = new AbortController()
      const abort = () => controller.abort(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      const timer = setTimeout(
        () => controller.abort(new DOMException('Catalog request timed out', 'TimeoutError')),
        timeoutMs,
      )
      let retry = true
      try {
        const pending = (options.fetch ?? globalThis.fetch)(url, {
          signal: controller.signal,
          ...(options.headers ? { headers: options.headers } : {}),
        })
        const response = await raceAbort(
          pending.then((response) => {
            if (controller.signal.aborted) void response.body?.cancel().catch(() => {})
            return response
          }),
          controller.signal,
        )
        if (!response.ok) {
          retry = [408, 429, 500, 502, 503, 504].includes(response.status)
          void response.body?.cancel().catch(() => {})
          throw new Error('Catalog request failed with HTTP ' + response.status)
        }
        const text = await readBody(response, maxBytes, controller.signal)
        controller.signal.throwIfAborted()
        retry = false
        return readCatalog(JSON.parse(text))
      } catch (error) {
        signal.throwIfAborted()
        if (!retry || error instanceof RangeError || attempt >= retries) throw error
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
      }
      await pause(100 * 2 ** attempt, signal)
    }
  }
}
