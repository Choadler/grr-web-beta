export const sponsorPopupResponse = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function onRequestGet({ env }) {
  const db = env.INDYCAR_DB
  if (!db) return sponsorPopupResponse({ error: 'Sponsor popup setting is unavailable.' }, 503)

  const setting = await db.prepare('SELECT enabled FROM sponsor_popup WHERE id = 1').first()
  return sponsorPopupResponse({ enabled: setting?.enabled === 1 })
}
