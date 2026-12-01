import { normalizeDriverName } from '../_shared/member-drivers.js'

export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams
  const name = params.get('name')?.trim()
  const series = params.get('series') || 'all'
  if (!name || name.length > 100 || !['all', 'cup', 'gt', 'indycar'].includes(series)) {
    return Response.json({ error: 'invalid_profile' }, { status: 400 })
  }
  if (!env.INDYCAR_DB) return Response.json({ error: 'unavailable' }, { status: 503 })
  const row = await env.INDYCAR_DB.prepare(`WITH candidates AS (
    SELECT DISTINCT league,driver_key FROM member_driver_names
    WHERE (normalized=? OR name_key=?) AND (?='all' OR league=?)
  ), owners AS (
    SELECT DISTINCT l.account_id FROM candidates c
    JOIN member_driver_links l ON l.league=c.league AND l.driver_key=c.driver_key
    JOIN member_accounts a ON a.id=l.account_id
    WHERE a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
  )
  SELECT (SELECT count(*) FROM owners) AS owners,
    EXISTS (SELECT 1 FROM candidates GROUP BY league HAVING count(*) > 1) AS duplicate`)
    .bind(normalizeDriverName(name), name.toLowerCase(), series, series).first()
  const claimed = row?.duplicate || Number(row?.owners) > 1 ? null : row?.owners === 1
  return Response.json({ claimed }, { headers: { 'Cache-Control': 'no-store' } })
}
