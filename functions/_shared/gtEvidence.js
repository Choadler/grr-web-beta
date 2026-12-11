import { bind, reply, validId } from './gtStewarding.js'
export const evidenceKey = (id) => 'gt-stewarding/evidence/' + id
export async function evidenceFile(env, id, publicOnly) {
  if (!validId(id)) return reply({ error: 'File unavailable.' }, 404)
  const file = await bind(
    env.INDYCAR_DB,
    `SELECT f.mime FROM gt_steward_evidence f JOIN gt_steward_decisions d ON d.id=f.decision_id
    JOIN gt_seasons s ON s.id=d.season_id WHERE f.id=?` +
      (publicOnly ? " AND f.public=1 AND d.status<>'draft' AND s.status<>'draft'" : ''),
    id,
  ).first()
  const object = file && (await env.GALLERY_BUCKET.get(evidenceKey(id)))
  return object
    ? new Response(object.body, {
        headers: {
          'Content-Type': file.mime,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      })
    : reply({ error: 'File unavailable.' }, 404)
}
