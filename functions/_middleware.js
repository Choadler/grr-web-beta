import { adminSession, oauthOrigin } from './_shared/member-auth.js'
import { AccountError, json, privateHeaders, redirect, sameOrigin } from './_shared/member-security.js'
import { wrappedSocial } from './_shared/wrapped-social.js'

const publicHostname = 'www.grassrootsracing.org'
const adminHostname = 'grassrootsracing.org'

const isAdminPath = (pathname) => pathname === '/admin' || pathname.startsWith('/admin/')
const isStaticAssetPath = (pathname) => pathname.startsWith('/assets/')
const legacyRedirects = new Map([
  ['/driver-comparison', '/driver-history'],
  ['/pages/gt-league-team-standings', '/pages/gt-standings'],
  ['/pages/gt-team-standings', '/pages/gt-standings'],
  ['/pages/gt-records', '/pages/gt-stats?view=records'],
])
const publicPagePaths = new Set([
  '/', '/gallery', '/partners', '/driver-history', '/driver-profile', '/schedule',
  '/pages/grr-cup-series', '/pages/cup-series-sporting-code', '/pages/cupstandings',
  '/pages/cup-series-schedule', '/pages/cup-latest-race-results', '/pages/cup-stats',
  '/pages/cup-archive', '/pages/broadcast', '/pages/gt-league', '/pages/gt-rules',
  '/pages/gt-stewarding', '/pages/gt-schedule', '/pages/gt-standings', '/pages/gt-race-results', '/pages/gt-stats',
  '/pages/gt-archive', '/pages/gt-broadcast', '/pages/indycar', '/pages/indycar-sporting-code',
  '/pages/indycar-standings', '/pages/indycar-schedule', '/pages/indycar-results',
])

export async function onRequest(context) {
  const url = new URL(context.request.url)
  const adminPath = isAdminPath(url.pathname)

  const legacyTarget = legacyRedirects.get(url.pathname)
  if (legacyTarget) {
    const target = new URL(legacyTarget, `https://${publicHostname}`)
    return Response.redirect(target.toString(), 308)
  }

  if (url.hostname === adminHostname && !isStaticAssetPath(url.pathname)) {
    url.hostname = publicHostname
    return Response.redirect(url.toString(), 308)
  }

  if (adminPath) {
    try {
      if (url.origin !== oauthOrigin(context.env, 'member')) {
        return new Response('Not found.', { status: 404, headers: privateHeaders })
      }
      if (url.pathname !== '/admin/sign-in') {
        const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(context.request.method)
        if (mutation) sameOrigin(context.request)
        context.data.memberAdmin = await adminSession(context.request, context.env, { required: mutation })
      }
    } catch (error) {
      const code = error instanceof AccountError ? error.message : 'unavailable'
      const api = url.pathname === '/admin/api' || url.pathname.startsWith('/admin/api/')
      return api ? json({ error: code }, error instanceof AccountError ? error.status : 503) :
        redirect('/admin/sign-in?account=' + encodeURIComponent(code))
    }
  }

  const wrappedShare = url.pathname.match(/^\/wrapped\/(20\d{2})\/driver\/([\da-f-]{36})(\/preview\.png)?$/)
  if (wrappedShare && context.request.method === 'GET') return wrappedSocial(context, wrappedShare)

  const response = await context.next()
  if (isStaticAssetPath(url.pathname)) {
    const contentType = response.headers.get('Content-Type') ?? ''
    if (/\.(?:css|m?js)$/i.test(url.pathname) && contentType.startsWith('text/html')) {
      // Pages can serve the SPA document for a missing bundle. Never cache it as an asset.
      return new Response('Not found.', {
        status: 404,
        headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }
    return response
  }

  const pagePath = url.pathname.replace(/\/+$/, '')
  if (pagePath === '/my-grr' || pagePath === '/my-grr/settings' || pagePath === '/privacy' || adminPath) {
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
  if (url.pathname.startsWith('/api/')) {
    const headers = new Headers(response.headers)
    headers.set('X-Robots-Tag', 'noindex, nofollow')
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }

  const acceptsHtml = context.request.method === 'GET' && (context.request.headers.get('Accept') ?? '').includes('text/html')
  if (acceptsHtml && !publicPagePaths.has(url.pathname) && !/^\/pages\/gt-stewarding\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(pagePath) && !/^\/wrapped(?:\/20\d{2}(?:\/community)?)?$/.test(pagePath) && response.status === 200) {
    return new Response(response.body, { status: 404, statusText: 'Not Found', headers: response.headers })
  }
  return response
}
