export const gtLogoId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export const gtLogoKey = (id) => 'gt-schedule/' + id

export async function gtLogoResponse(bucket, id, cacheControl) {
  const image = await bucket?.get(gtLogoKey(id))
  if (!image) return new Response('Logo unavailable.', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return new Response(image.body, { headers: {
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
    ETag: image.httpEtag,
  } })
}

export async function deleteGtLogo(bucket, id) {
  if (!bucket || !id) return
  try {
    await bucket.delete(gtLogoKey(id))
  } catch (error) {
    console.error('GT schedule logo cleanup failed.', { id, error: String(error) })
  }
}
