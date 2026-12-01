import { sponsorPopupResponse } from '../../api/sponsor-popup.js'
export { onRequestGet } from '../../api/sponsor-popup.js'

export async function onRequestPut({ env, request }) {
  const db = env.INDYCAR_DB
  if (!db) return sponsorPopupResponse({ error: 'Sponsor popup setting is unavailable.' }, 503)

  const body = await request.json().catch(() => null)
  if (typeof body?.enabled !== 'boolean') {
    return sponsorPopupResponse({ error: 'A boolean enabled value is required.' }, 400)
  }

  await db.prepare(`
    INSERT INTO sponsor_popup (id, enabled) VALUES (1, ?)
    ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled
  `).bind(Number(body.enabled)).run()

  return sponsorPopupResponse({ enabled: body.enabled })
}
