import type { RequestEvent } from '@fictjs/kit/server'
import { routing } from './routing.js'

export async function handle(event: RequestEvent, resolve: () => Promise<Response>) {
  const { url, request } = event
  if (url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
    const locale = routing.resolve(request)
    return new Response(null, {
      status: 307,
      headers: {
        Location: routing.href('/' + url.search, locale),
        Vary: 'Accept-Language, Cookie',
        'Cache-Control': 'private, no-store',
      },
    })
  }
  if (url.pathname.startsWith('/_fict/')) return resolve()
  const { locale } = routing.split(url.pathname)
  if (!locale) return new Response('Not found', { status: 404 })
  const response = await resolve()
  if (!response.headers.get('content-type')?.startsWith('text/html')) return response
  const { lang, dir } = routing.attributes(locale)
  // Only configured locales and local, application-owned URLs enter the template.
  const links = routing
    .alternates('/')
    .map(
      ({ hreflang, href }) =>
        '<link rel="alternate" hreflang="' + hreflang + '" href="' + href + '">',
    )
    .join('')
  const html = (await response.text())
    .replace('<html lang="und">', '<html lang="' + lang + '" dir="' + dir + '">')
    .replace('</head>', links + '</head>')
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(html, { status: response.status, headers })
}

export function handleError(error: unknown, event: RequestEvent) {
  console.error('Error serving', event.url.pathname, error)
}
