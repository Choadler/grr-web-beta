import { gtLogoId, gtLogoResponse } from '../../_shared/gt-schedule-logo.js'

export async function onRequestGet({ env, params }) {
  if (gtLogoId.test(params.id) && env.INDYCAR_DB && env.GALLERY_BUCKET) {
    const event = await env.INDYCAR_DB.prepare(`SELECT e.id FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id
      WHERE e.logo_id=? AND s.status<>'draft'`).bind(params.id).first()
    if (event) return gtLogoResponse(env.GALLERY_BUCKET, params.id, 'public, max-age=300, must-revalidate')
  }
  return new Response('Logo unavailable.', { status: 404, headers: { 'Cache-Control': 'no-store' } })
}
