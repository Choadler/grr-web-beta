import { deleteGtLogo, gtLogoKey, gtLogoResponse } from '../../../_shared/gt-schedule-logo.js'
import { checkLogo, readForm, ScheduleInputError } from '../../../_shared/schedule-logo.js'

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })

export async function onRequest({ request, env, data }) {
  if (!data?.memberAdmin?.id || !['admin', 'super'].includes(data.memberAdmin.permission)) {
    return json({ error: 'Sign in as a GRR administrator.' }, 403)
  }
  const { INDYCAR_DB: db, GALLERY_BUCKET: bucket } = env
  if (!db || !bucket) return json({ error: 'GT schedule logo storage is unavailable.' }, 503)

  let uploadedId
  try {
    const eventId = new URL(request.url).searchParams.get('event')
    if (!eventId) return json({ error: 'Select a GT race.' }, 400)
    const current = await db.prepare('SELECT logo_id FROM gt_events WHERE id=?').bind(eventId).first()
    if (!current) return json({ error: 'GT race not found.' }, 404)
    if (request.method === 'GET') {
      return current.logo_id
        ? gtLogoResponse(bucket, current.logo_id, 'no-store')
        : json({ error: 'Logo unavailable.' }, 404)
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

    const form = await readForm(request)
    const previousId = form.get('previousLogo') || null
    if (previousId !== current.logo_id) return json({ error: 'This logo changed. Reload the schedule and try again.' }, 409)
    const file = form.get('logo')
    if (file) {
      if (typeof file === 'string' || file.type !== 'image/webp') throw new ScheduleInputError('Choose a PNG, JPEG, or WebP logo.')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (!checkLogo(bytes)) throw new ScheduleInputError('The optimized WebP logo is invalid or exceeds 640 pixels.')
      uploadedId = crypto.randomUUID()
      await bucket.put(gtLogoKey(uploadedId), bytes, { httpMetadata: { contentType: 'image/webp' } })
    } else if (form.get('removeLogo') !== 'true') {
      return json({ error: 'Choose a logo to upload or remove.' }, 400)
    }

    const logoId = uploadedId ?? null
    const saved = await db.prepare('UPDATE gt_events SET logo_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND logo_id IS ? RETURNING id')
      .bind(logoId, eventId, previousId).first()
    if (!saved) {
      await deleteGtLogo(bucket, uploadedId)
      return json({ error: 'This race or logo changed. Reload the schedule and try again.' }, 409)
    }
    await deleteGtLogo(bucket, previousId)
    return json({ logoId })
  } catch (error) {
    if (uploadedId) {
      try {
        const reference = await db.prepare('SELECT id FROM gt_events WHERE logo_id=?').bind(uploadedId).first()
        if (!reference) await deleteGtLogo(bucket, uploadedId)
      } catch (cleanupError) {
        console.error('Unable to verify GT logo upload before cleanup.', String(cleanupError))
      }
    }
    if (error instanceof ScheduleInputError) return json({ error: error.message }, error.status)
    console.error('GT schedule logo update failed.', String(error))
    return json({ error: 'Could not update the race logo.' }, 500)
  }
}
