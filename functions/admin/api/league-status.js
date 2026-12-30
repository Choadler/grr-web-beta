import { leagueStatusResponse } from '../../api/league-status.js'
export { onRequestGet } from '../../api/league-status.js'

const leagues = new Set(['cup', 'gt', 'indycar', 'grrx-rally'])

export async function onRequestPut({ env, request }) {
  const db = env.INDYCAR_DB
  if (!db) return leagueStatusResponse({ error: 'League status is unavailable.' }, 503)

  const body = await request.json().catch(() => null)
  if (!leagues.has(body?.league) || typeof body.active !== 'boolean') {
    return leagueStatusResponse({ error: 'A valid league and status are required.' }, 400)
  }

  await db.prepare(`
    INSERT INTO league_status (league, active) VALUES (?, ?)
    ON CONFLICT (league) DO UPDATE SET active = excluded.active
  `).bind(body.league, Number(body.active)).run()

  return leagueStatusResponse({ active: body.active })
}
