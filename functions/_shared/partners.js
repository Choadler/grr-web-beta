const uploadedLogo = /^partners\/[a-f0-9-]{36}\.webp$/

export const partnerPath = '/api/partners'
export function partnerRow(row, admin = false) {
  const logo = uploadedLogo.test(row.image_ref)
    ? (admin ? '/admin' : '') + partnerPath + '?logo=' + row.image_ref.slice(9, -5)
    : '/assets/simpatico/simpatico.png'
  const tile = { id: row.id, name: row.name, logo, description: row.description, website: row.website, offer: row.offer, code: row.code }
  return admin ? { ...tile, position: row.display_order, active: Boolean(row.active) } : tile
}

export async function partnerLogo({ request, env }, id, admin = false) {
  const key = 'partners/' + id + '.webp'
  const missing = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  if (!uploadedLogo.test(key)) return missing()
  const query = 'SELECT id FROM partners WHERE image_ref=?' + (admin ? '' : ' AND active=1')
  if (!await env.INDYCAR_DB.prepare(query).bind(key).first()) return missing()
  const image = await env.GALLERY_BUCKET.get(key)
  if (!image) return missing()
  const headers = { 'Cache-Control': admin ? 'private, no-store' : 'private, no-cache', 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff', ETag: image.httpEtag }
  if (request.headers.get('If-None-Match') === image.httpEtag) return new Response(null, { status: 304, headers })
  return new Response(image.body, { headers })
}
