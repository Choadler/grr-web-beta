import { cupLogoId, cupLogoKey } from '../../_shared/cupSchedule.js'

export async function onRequestGet({ env, params }) {
  const id = params.id
  if (!cupLogoId.test(id) || !env.GALLERY_BUCKET) return new Response('Logo unavailable.', { status: 404 })
  const image = await env.GALLERY_BUCKET.get(cupLogoKey(id))
  if (!image) return new Response('Logo unavailable.', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return new Response(image.body, { headers: {
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=86400, immutable',
    ETag: image.httpEtag,
  } })
}
