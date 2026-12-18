import { json, sameOrigin, AccountError } from '../../_shared/member-security.js'
import { checkLogo, readForm, ScheduleInputError } from '../../_shared/schedule-logo.js'
import { partnerLogo, partnerPath, partnerRow } from '../../_shared/partners.js'

const conflict = () => new ScheduleInputError('The partner list changed. Reload the list before saving.', 409)
const listReads = db => [
  db.prepare('SELECT revision FROM partner_directory WHERE id=1'),
  db.prepare('SELECT * FROM partners ORDER BY display_order, id'),
]
const directory = ([version, rows]) => ({
  revision: version.results[0].revision,
  partners: rows.results.map(row => partnerRow(row, true)),
})

async function cleanRetired(db, bucket) {
  const { results } = await db.prepare('SELECT image_ref FROM partner_retired_images LIMIT 32').all()
  for (const { image_ref } of results) {
    await bucket.delete(image_ref)
    await db.prepare('DELETE FROM partner_retired_images WHERE image_ref=?').bind(image_ref).run()
  }
}

function textField(form, key, label, limit, required = true) {
  const raw = form.get(key) ?? ''
  if (typeof raw !== 'string') throw new ScheduleInputError(label + ' must be text.')
  const value = raw.trim()
  if (required && !value) throw new ScheduleInputError(label + ' is required.')
  if (value.length > limit) throw new ScheduleInputError(label + ' exceeds ' + limit + ' characters.')
  return value
}

function partnerFields(form) {
  const name = textField(form, 'name', 'Partner name', 100)
  const description = textField(form, 'description', 'Description', 1200)
  const website = textField(form, 'website', 'Website URL', 2048)
  const url = URL.canParse(website) ? new URL(website) : null
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new ScheduleInputError('Enter an HTTP or HTTPS website URL without credentials.')
  return [name, description, url.href, textField(form, 'offer', 'Offer', 240, false), textField(form, 'code', 'Discount code', 80, false)]
}

function activeValue(form) {
  const value = form.get('active')
  if (!['true', 'false'].includes(value)) throw new ScheduleInputError('Choose an active status.')
  return Number(value === 'true')
}

function moveNeighbors(db, current, target) {
  if (target === current) return []
  const delta = target < current ? 1 : -1
  const low = delta === 1 ? target : current + 1
  const high = delta === 1 ? current - 1 : target
  return [db.prepare('UPDATE partners SET display_order=display_order+?, updated_at=CURRENT_TIMESTAMP WHERE display_order BETWEEN ? AND ?').bind(delta, low, high)]
}

export async function onRequest(context) {
  const { request, env, data } = context
  if (!data?.memberAdmin?.id || !['admin', 'super'].includes(data.memberAdmin.permission))
    return json({ error: 'Sign in as a GRR administrator.' }, 403)
  const { INDYCAR_DB: db, GALLERY_BUCKET: bucket } = env
  if (!db || !bucket) return json({ error: 'Partner storage is unavailable.' }, 503)
  let upload
  try {
    if (request.method === 'GET') {
      const logo = new URL(request.url).searchParams.get('logo')
      if (logo !== null) return await partnerLogo(context, logo, true)
      context.waitUntil(cleanRetired(db, bucket).catch(error => console.error('Partner logo cleanup deferred.', String(error))))
      return json(directory(await db.batch(listReads(db))))
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
    sameOrigin(request)
    const form = await readForm(request, 'partner')
    const { partners, revision } = directory(await db.batch(listReads(db)))
    if (form.get('revision') !== String(revision)) throw conflict()
    const action = form.get('action')
    const id = textField(form, 'id', 'Partner ID', 64, false)
    const current = partners.find(row => row.id === id)
    if ((!current && id) || (!id && action !== 'save')) throw new ScheduleInputError('Partner not found.', 404)
    // The revision trigger rejects stale batches atomically, including any neighbor updates.
    const changes = [db.prepare('UPDATE partner_directory SET revision=? WHERE id=1').bind(revision + 1)]
    if (action === 'delete') {
      changes.push(db.prepare('DELETE FROM partners WHERE id=?').bind(id), ...moveNeighbors(db, current.position, partners.length))
    } else if (action === 'status') {
      changes.push(db.prepare('UPDATE partners SET active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(activeValue(form), id))
    } else if (action === 'move' || action === 'save') {
      const end = partners.length + (current ? 0 : 1)
      const position = Number(form.get('position'))
      if (!Number.isInteger(position) || position < 1 || position > end) throw new ScheduleInputError('Choose a display position from 1 to ' + end + '.')
      changes.push(...moveNeighbors(db, current?.position ?? end, position))
      if (action === 'move') {
        changes.push(db.prepare('UPDATE partners SET display_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(position, id))
      } else {
        const fields = partnerFields(form)
        const active = activeValue(form)
        const file = form.get('logo')
        if (file) {
          if (file.type !== 'image/webp') throw new ScheduleInputError('Choose a PNG, JPEG, or WebP logo.')
          const bytes = new Uint8Array(await file.arrayBuffer())
          if (!checkLogo(bytes)) throw new ScheduleInputError('The optimized logo is invalid or exceeds 640 pixels.')
          upload = 'partners/' + crypto.randomUUID() + '.webp'
          await bucket.put(upload, bytes, { httpMetadata: { contentType: 'image/webp' } })
        }
        if (current) {
          changes.push(db.prepare(`UPDATE partners SET name=?,description=?,website=?,offer=?,code=?,image_ref=COALESCE(?, image_ref),
            display_order=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(...fields, upload ?? null, position, active, id))
        } else {
          if (!upload) throw new ScheduleInputError('Choose a partner logo.')
          changes.push(db.prepare(`INSERT INTO partners(name,description,website,offer,code,image_ref,display_order,active,id)
            VALUES(?,?,?,?,?,?,?,?,?)`).bind(...fields, upload, position, active, crypto.randomUUID()))
        }
      }
    } else throw new ScheduleInputError('Unknown partner action.')

    const result = await db.batch([...changes, ...listReads(db)])
    upload = undefined
    if (globalThis.caches?.default) {
      try { await caches.default.delete(new Request(new URL(partnerPath, request.url))) }
      catch (error) { console.warn('Partner directory cache will expire within 20 seconds.', String(error)) }
    }
    context.waitUntil(cleanRetired(db, bucket).catch(error => console.error('Partner logo cleanup deferred.', String(error))))
    return json(directory(result.slice(-2)))
  } catch (error) {
    if (upload) {
      try {
        if (!await db.prepare('SELECT id FROM partners WHERE image_ref=?').bind(upload).first()) {
          await db.prepare('INSERT OR IGNORE INTO partner_retired_images VALUES (?)').bind(upload).run()
          await cleanRetired(db, bucket)
        }
      } catch (cause) { console.error('Partner upload cleanup failed.', String(cause)) }
    }
    if (error instanceof ScheduleInputError || error instanceof AccountError) return json({ error: error.message }, error.status)
    if ([error, error.cause].some(cause => String(cause).includes('partner directory changed'))) return json({ error: conflict().message }, 409)
    console.error('Partner management failed.', String(error))
    return json({ error: 'Could not complete the partner request. Reload the list and try again.' }, 503)
  }
}
