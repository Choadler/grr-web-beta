import { bind, clean, reply, validId } from '../../../_shared/gtStewarding.js'
import { evidenceFile, evidenceKey } from '../../../_shared/gtEvidence.js'
export async function onRequest({ env, request, data }) {
  if (!['admin', 'super'].includes(data?.memberAdmin?.permission))
    return reply({ error: 'Administrator access required.' }, 403)
  const url = new URL(request.url),
    p = url.searchParams,
    db = env.INDYCAR_DB,
    actor = 'discord:' + data.memberAdmin.discord_id
  if (request.method === 'GET') return evidenceFile(env, p.get('id'), false)
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin)
    return reply({ error: 'Use the GT admin dashboard.' }, 403)
  const decision = await bind(
    db,
    'SELECT id,event_id,status FROM gt_steward_decisions WHERE id=?',
    p.get('decision'),
  ).first()
  if (!decision) return reply({ error: 'Save the decision before attaching evidence.' }, 404)
  const log = (action, id) =>
    bind(
      db,
      'INSERT INTO gt_steward_audit(event_id,decision_id,action,actor,details) VALUES(?,?,?,?,?)',
      decision.event_id,
      decision.id,
      action,
      actor,
      JSON.stringify({ id }),
    )
  const id = p.get('id')
  if (id && validId(id)) {
    const attachment = await bind(
      db,
      'SELECT id FROM gt_steward_evidence WHERE id=? AND decision_id=?',
      id,
      decision.id,
    ).first()
    if (!attachment) return reply({ error: 'Attachment unavailable.' }, 404)
    if (p.get('remove') === '1') {
      // Keep the private row as a retry handle until R2 confirms deletion.
      await bind(
        db,
        'UPDATE gt_steward_evidence SET public=0 WHERE id=? AND decision_id=?',
        id,
        decision.id,
      ).run()
      try {
        await env.GALLERY_BUCKET.delete(evidenceKey(id))
      } catch {
        return reply(
          { error: 'The attachment is private. Retry removal to complete the storage operation.' },
          503,
        )
      }
      await db.batch([
        bind(db, 'DELETE FROM gt_steward_evidence WHERE id=? AND decision_id=?', id, decision.id),
        log('detach_evidence', id),
      ])
    } else
      await db.batch([
        bind(
          db,
          'UPDATE gt_steward_evidence SET public=? WHERE id=? AND decision_id=?',
          p.get('public') === '1' ? 1 : 0,
          id,
          decision.id,
        ),
        log(p.get('public') === '1' ? 'release_evidence' : 'restrict_evidence', id),
      ])
    return reply({ saved: true })
  }
  const limit = 5 * 1024 * 1024,
    length = Number(request.headers.get('Content-Length'))
  if (!length || length > limit)
    return reply({ error: 'Attach a PNG or JPEG screenshot up to 5 MiB.' }, 413)
  const mime = request.headers.get('Content-Type')
  if (!['image/jpeg', 'image/png'].includes(mime))
    return reply({ error: 'Choose a PNG or JPEG screenshot.' }, 415)
  const bytes = new Uint8Array(await request.arrayBuffer())
  const sig = mime === 'image/jpeg' ? [255, 216, 255] : [137, 80, 78, 71, 13, 10, 26, 10]
  if (bytes.length !== length || !sig.every((b, i) => bytes[i] === b))
    return reply({ error: 'Invalid image.' }, 400)
  const key = crypto.randomUUID(),
    filename = clean(p.get('name'), 180) || 'Screenshot'
  await env.GALLERY_BUCKET.put(evidenceKey(key), bytes, { httpMetadata: { contentType: mime } })
  try {
    await db.batch([
      bind(
        db,
        'INSERT INTO gt_steward_evidence(id,decision_id,filename,mime) VALUES(?,?,?,?)',
        key,
        decision.id,
        filename,
        mime,
      ),
      log('attach_private_evidence', key),
    ])
  } catch (error) {
    if (!(await bind(db, 'SELECT id FROM gt_steward_evidence WHERE id=?', key).first()))
      await env.GALLERY_BUCKET.delete(evidenceKey(key))
    throw error
  }
  return reply({ saved: true, id: key })
}
