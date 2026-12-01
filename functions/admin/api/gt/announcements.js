import {
  announcementHistory, enqueueManual, requestAnnouncementDelivery, retryAnnouncement,
} from '../../../_shared/gtDiscord.js'

const origin = 'https://grassrootsracing.org'
const json = (value, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store' },
})
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const validId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200

const decode = (value) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))

async function accessKeys(host) {
  try {
    const response = await fetch(host + '/cdn-cgi/access/certs', {
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) return null
    const { keys } = await response.json()
    return Array.isArray(keys) ? keys : null
  } catch {
    return null
  }
}

async function administrator(request, env) {
  // The canonical host is Access-protected. Validate the same application's
  // signed identity before allowing the webhook side effect.
  const headerToken = request.headers.get('Cf-Access-Jwt-Assertion')
  const cookieTokens = (request.headers.get('Cookie') ?? '').split(';')
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith('CF_Authorization='))
    .map((cookie) => cookie.slice('CF_Authorization='.length))
  const team = env.GT_DISCORD_ACCESS_TEAM?.trim()
  const audience = env.GT_DISCORD_ACCESS_AUD?.trim()
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team ?? '') || !audience) return { reason: 'ACCESS-CONFIG' }
  const issuer = 'https://' + team
  let reason = 'ACCESS-TOKEN-MISSING'
  let teamKeys
  let siteKeys
  for (const assertion of new Set([headerToken, ...cookieTokens])) {
    if (!assertion) continue
    reason = 'ACCESS-TOKEN-FORMAT'
    try {
      const [header, payload, signature, extra] = assertion.split('.')
      if (!signature || extra !== undefined) continue
      const decoder = new TextDecoder()
      const claims = JSON.parse(decoder.decode(decode(payload)))
      const { alg, kid } = JSON.parse(decoder.decode(decode(header)))
      const now = Date.now() / 1000
      if (alg !== 'RS256') continue
      reason = 'ACCESS-ISSUER'
      if (claims.iss !== issuer && claims.iss !== issuer + '/') continue
      reason = 'ACCESS-AUDIENCE'
      if (!Array.isArray(claims.aud) || !claims.aud.includes(audience)) continue
      reason = 'ACCESS-TOKEN-TIME'
      if (!(claims.exp > now) || (claims.nbf && claims.nbf > now)) continue
      reason = 'ACCESS-KEYS'
      const findKey = (keys) => keys?.find((key) => key.kid === kid && key.kty === 'RSA')
      const primary = await (teamKeys ??= accessKeys(issuer))
      // Cloudflare also serves the team's rotating Access keys on the protected host.
      const secondary = findKey(primary) ? null : await (siteKeys ??= accessKeys(origin))
      const jwk = findKey(primary) ?? findKey(secondary)
      if (primary || secondary) reason = 'ACCESS-KEY-ID'
      if (!jwk) continue
      reason = 'ACCESS-SIGNATURE'
      const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
      const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify'])
      const verified = await crypto.subtle.verify(algorithm, key, decode(signature), new TextEncoder().encode(header + '.' + payload))
      if (!verified) continue
      reason = 'ACCESS-IDENTITY'
      if (validId(claims.email)) return { actor: claims.email.toLowerCase() }
    } catch {
      // Try the other signed token supplied by Access, if present.
    }
  }
  return { reason }
}

async function readBody(request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 2048) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    return null
  }
}

export async function onRequest({ env, request }) {
  if (new URL(request.url).origin !== origin) return json({ error: 'Use the canonical GRR admin site.' }, 403)
  if (!env.GT_DISCORD_ACCESS_TEAM || !env.GT_DISCORD_ACCESS_AUD)
    return json({ error: 'Configure the GT Discord Cloudflare Access settings.' }, 503)
  const { actor, reason } = await administrator(request, env)
  if (!actor) return json({ error: `A valid GRR administrator session is required. (${reason})` }, 403)
  const db = env.INDYCAR_DB
  if (!db) return json({ error: 'The GT scoring database is unavailable.' }, 503)
  try {
    if (request.method === 'GET') {
      const params = new URL(request.url).searchParams
      const beforeId = params.get('beforeId')
      const beforeTime = params.get('beforeTime')
      if (beforeId !== null || beforeTime !== null) {
        if (!validId(beforeId) || !/^\d{1,12}$/.test(beforeTime ?? '')) return json({ error: 'Invalid history cursor.' }, 400)
        return json(await announcementHistory(db, { before: [Number(beforeTime), beforeId] }))
      }
      return json(await announcementHistory(db))
    }

    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
    if (request.headers.get('Origin') !== origin ||
        request.headers.get('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')
      return json({ error: 'Use the same-origin GT admin dashboard.' }, 403)
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
      return json({ error: 'Expected a JSON request.' }, 415)

    const body = await readBody(request)
    if (body?.action === 'retry' && validId(body.id)) {
      const retried = await retryAnnouncement(db, body.id, actor)
      if (!retried) return json({ error: 'This message is not eligible for retry or you retried another message recently.' }, 409)
      await requestAnnouncementDelivery(env, retried.group_id)
      return json(await announcementHistory(db, { id: body.id }))
    }

    if (body?.action !== 'post' || !validId(body.eventId) || typeof body.requestId !== 'string' ||
        !uuid.test(body.requestId) || !['results', 'standings', 'both'].includes(body.kind))
      return json({ error: 'Select a completed race and a valid announcement type.' }, 400)
    const { group, inserted } = await enqueueManual(db, body, actor)
    const options = { group: { id: group, actor } }
    if (!inserted) {
      const previous = await announcementHistory(db, options)
      if (previous.rows.length) return json(previous)
      const event = await db.prepare(`SELECT e.id FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id
        WHERE e.id=? AND e.status='completed' AND s.status<>'draft'
        AND EXISTS (SELECT 1 FROM gt_results r WHERE r.event_id=e.id)`).bind(body.eventId).first()
      if (!event) return json({ error: 'Select a completed race with public results.' }, 404)
      return json({ error: 'Wait ten seconds between manual announcement requests.' }, 429)
    }
    await requestAnnouncementDelivery(env, group)
    return json(await announcementHistory(db, options))
  } catch {
    console.error('GT Discord admin request failed.')
    return json({ error: 'Could not confirm the action. Check announcement history before reposting.' }, 503)
  }
}
