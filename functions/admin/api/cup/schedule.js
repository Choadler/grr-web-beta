import { ScheduleInputError, checkLogo, readForm } from '../../../_shared/schedule-logo.js'
import { cupLogoKey, cupScheduleRows } from '../../../_shared/cupSchedule.js'
import { easternRaceTime } from '../../../../src/utils/raceTime.ts'

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const limits = { eventName: 160, track: 160, date: 10, time: 5, distance: 80, description: 1000, status: 9 }
function validateMetadata(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ScheduleInputError('Invalid event overrides.')
  const metadata = {}
  for (const [field, value] of Object.entries(input)) {
    if (!Object.hasOwn(limits, field) || typeof value !== 'string' || value.length > limits[field]) {
      throw new ScheduleInputError('Invalid event field: ' + field)
    }
    if (value.trim() || field === 'date') metadata[field] = value.trim()
  }
  if (metadata.date) {
    const date = new Date(metadata.date + 'T12:00:00Z')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(metadata.date) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== metadata.date) {
      throw new ScheduleInputError('Enter a valid race date.')
    }
  }
  if (metadata.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(metadata.time)) throw new ScheduleInputError('Enter a valid Eastern start time.')
  if (metadata.status && !['scheduled', 'postponed', 'cancelled'].includes(metadata.status)) throw new ScheduleInputError('Choose a valid event status.')
  return metadata
}

async function removeLogo(bucket, id) {
  if (!id) return
  try {
    await bucket.delete(cupLogoKey(id))
  } catch (error) {
    console.error('Cup schedule logo cleanup failed.', { id, error: String(error) })
  }
}

export async function onRequest({ request, env, data }) {
  const url = new URL(request.url)
  const actor = ['admin', 'super'].includes(data?.memberAdmin?.permission) && data.memberAdmin.id
  if (!actor) return json({ error: 'Sign in as a GRR administrator.' }, 403)
  const db = env.INDYCAR_DB
  if (!db) return json({ error: 'The Cup schedule database is unavailable.' }, 503)
  try {
    const seasonId = url.searchParams.get('season')
    if (request.method === 'GET') {
      if (!seasonId) return json({ error: 'Select a season.' }, 400)
      const [schedule, missing] = await Promise.all([
        cupScheduleRows(db, seasonId, true),
        db.prepare(`SELECT o.event_id AS eventId,o.metadata,o.logo_id AS logoId,o.revision,o.updated_at AS updatedAt
          FROM cup_schedule_overrides o LEFT JOIN cup_events e ON e.id=o.event_id AND e.season_id=o.season_id
          WHERE o.season_id=? AND e.id IS NULL ORDER BY o.event_id`).bind(seasonId).all(),
      ])
      return json({ schedule: schedule.results.map((row) => ({ ...row, overrides: JSON.parse(row.metadata ?? '{}') })),
        missing: missing.results.map((row) => ({ ...row, overrides: JSON.parse(row.metadata) })) })
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
    if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      return json({ error: 'Use the same-origin Cup admin panel.' }, 403)
    }
    const form = await readForm(request)
    const eventId = form.get('eventId')
    const revision = form.get('revision')
    if (!seasonId || typeof eventId !== 'string' || !/^srh-\d+-\d+$/.test(eventId) || typeof revision !== 'string') {
      return json({ error: 'Select an imported Cup event.' }, 400)
    }
    let input
    try { input = JSON.parse(form.get('overrides')) } catch { throw new ScheduleInputError('Invalid event overrides.') }
    const metadata = validateMetadata(input)
    const current = await db.prepare('SELECT revision,logo_id FROM cup_schedule_overrides WHERE season_id=? AND event_id=?').bind(seasonId, eventId).first()
    if ((current?.revision ?? '') !== revision) return json({ error: 'This event changed. Reload the schedule before saving.' }, 409)
    const event = await db.prepare('SELECT id,race_date,source_start_time FROM cup_events WHERE season_id=? AND id=?').bind(seasonId, eventId).first()
    const file = form.get('logo')
    const clear = form.get('removeLogo') === 'true'
    const reset = !Object.keys(metadata).length && clear && !file
    if (!event && !(current && reset)) return json({ error: 'This event is no longer on the imported schedule.' }, 404)
    const date = metadata.date ?? (metadata.status === 'postponed' ? null : event?.race_date)
    const time = metadata.time ?? event?.source_start_time ?? '20:00'
    if (date && (metadata.date || metadata.time) && !Number.isFinite(easternRaceTime(date, time))) {
      throw new ScheduleInputError('Enter a start time that exists on the selected date in Eastern Time.')
    }
    const bucket = env.GALLERY_BUCKET
    if ((file || current?.logo_id) && !bucket) return json({ error: 'Cup logo storage is unavailable.' }, 503)
    let uploadedId
    if (file) {
      if (typeof file === 'string' || file.type !== 'image/webp') throw new ScheduleInputError('Choose a PNG, JPEG, or WebP logo.')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (!checkLogo(bytes)) throw new ScheduleInputError('The optimized WebP logo is invalid or exceeds 640 pixels.')
      uploadedId = crypto.randomUUID()
      await bucket.put(cupLogoKey(uploadedId), bytes, { httpMetadata: { contentType: 'image/webp' } })
    }
    const logo = uploadedId ?? (clear ? null : current?.logo_id ?? null)
    const values = [JSON.stringify(metadata), logo, actor, crypto.randomUUID()]
    let change
    try {
      if (current) {
        change = Object.keys(metadata).length || logo
          ? await db.prepare(`UPDATE cup_schedule_overrides SET metadata=?,logo_id=?,updated_by=?,revision=?,updated_at=CURRENT_TIMESTAMP
              WHERE season_id=? AND event_id=? AND revision=?`).bind(...values, seasonId, eventId, revision).run()
          : await db.prepare('DELETE FROM cup_schedule_overrides WHERE season_id=? AND event_id=? AND revision=?').bind(seasonId, eventId, revision).run()
      } else if (Object.keys(metadata).length || logo) {
        change = await db.prepare(`INSERT INTO cup_schedule_overrides(season_id,event_id,metadata,logo_id,updated_by,revision)
          SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cup_events WHERE season_id=? AND id=?)
          ON CONFLICT(season_id,event_id) DO NOTHING`).bind(seasonId, eventId, ...values, seasonId, eventId).run()
      }
    } catch (error) {
      // A D1 transport error can occur after commit. Check the reference before
      // removing the upload so a successful write can never point at a missing logo.
      if (uploadedId) {
        const reference = await db.prepare('SELECT 1 FROM cup_schedule_overrides WHERE logo_id=?').bind(uploadedId).first()
        if (!reference) await removeLogo(bucket, uploadedId)
      }
      throw error
    }
    if (change && !change.meta.changes) {
      await removeLogo(bucket, uploadedId)
      return json({ error: 'This event changed. Reload the schedule before saving.' }, 409)
    }
    if (current?.logo_id && logo !== current.logo_id) await removeLogo(bucket, current.logo_id)
    return json({ saved: true })
  } catch (error) {
    if (error instanceof ScheduleInputError) return json({ error: error.message }, error.status)
    console.error('Cup schedule request failed.', String(error))
    return json({ error: 'The Cup schedule could not be updated. Reload before trying again.' }, 503)
  }
}
