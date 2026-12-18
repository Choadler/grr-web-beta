import { cachedPublicGet } from '../_shared/publicCache.js'
import { partnerLogo, partnerPath, partnerRow } from '../_shared/partners.js'

export async function onRequest(context) {
  const { request, env } = context
  const error = (message, status) => Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
  if (request.method !== 'GET') return error('Method not allowed.', 405)
  try {
    const logo = new URL(request.url).searchParams.get('logo')
    if (logo !== null) return await partnerLogo(context, logo)
    // Ignore tracking parameters so every directory read in this location shares one cache key.
    const key = new Request(new URL(partnerPath, request.url))
    return await cachedPublicGet({ request: key, waitUntil: (promise) => context.waitUntil(promise) }, 20, async () => {
      const { results } = await env.INDYCAR_DB.prepare('SELECT * FROM partners WHERE active=1 ORDER BY display_order, id').all()
      return Response.json({ partners: results.map(row => partnerRow(row)) }, { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } })
    })
  } catch (cause) {
    console.error('Partner directory unavailable.', String(cause))
    return error('The partner directory is temporarily unavailable.', 503)
  }
}
