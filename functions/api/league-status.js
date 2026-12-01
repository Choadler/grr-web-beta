export const leagueStatusResponse = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })

export async function onRequestGet({ env }) {
  const db = env.INDYCAR_DB
  if (!db) return leagueStatusResponse({ error: 'League status is unavailable.' }, 503)

  const { results } = await db.prepare('SELECT league, active FROM league_status').all()
  return leagueStatusResponse(Object.fromEntries(results.map(({ league, active }) => [league, active === 1])))
}
