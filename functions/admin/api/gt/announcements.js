import {
  announcementHistory, enqueueManual, requestAnnouncementDelivery, retryAnnouncement,
} from '../../../_shared/gtDiscord.js'

const json = (value, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store' },
})
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const validId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200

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

export async function onRequest({ env, request, data }) {
  const admin = data?.memberAdmin
  if (!admin) return json({ error: 'A valid GRR administrator session is required.' }, 403)
  const actor = 'discord:' + admin.discord_id
  const origin = new URL(request.url).origin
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
