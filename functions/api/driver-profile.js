import { normalizeDriverName } from '../_shared/member-drivers.js'
import { publicRacingProfile } from '../_shared/member-location.js'

export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams
  const name = params.get('name')?.trim()
  const series = params.get('series') || 'all'
  if (!name || name.length > 100 || !['all', 'cup', 'gt', 'indycar'].includes(series)) {
    return Response.json({ error: 'invalid_profile' }, { status: 400 })
  }
  if (!env.INDYCAR_DB) return Response.json({ error: 'unavailable' }, { status: 503 })
  const row = await env.INDYCAR_DB.prepare(`WITH candidates AS (
    SELECT league,driver_key,min(name) AS name FROM member_driver_names
    WHERE (normalized=? OR name_key=?) AND (?='all' OR league=?)
    GROUP BY league,driver_key
  ), owners AS (
    SELECT DISTINCT l.account_id FROM candidates c
    JOIN member_driver_links l ON l.league=c.league AND l.driver_key=c.driver_key
    JOIN member_accounts a ON a.id=l.account_id
    WHERE a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
  )
  SELECT (SELECT count(*) FROM owners) AS owners,
    EXISTS (SELECT 1 FROM candidates GROUP BY league HAVING count(*) > 1) AS duplicate,
    (SELECT json_group_array(json_object('league', league, 'driver_key', driver_key, 'name', name))
      FROM candidates) AS records,
    (SELECT json_group_array(json_object('league', league, 'driver_key', driver_key, 'name', name))
      FROM member_display_driver_links WHERE account_id=(SELECT account_id FROM owners LIMIT 1)) AS linked_records,
    (SELECT a.avatar FROM member_accounts a JOIN owners o ON o.account_id=a.id LIMIT 1) AS avatar,
    (SELECT a.discord_id FROM member_accounts a JOIN owners o ON o.account_id=a.id LIMIT 1) AS discord_id,
    (SELECT a.racing_profile FROM member_accounts a JOIN owners o ON o.account_id=a.id LIMIT 1) AS racing_profile`)
    .bind(normalizeDriverName(name), name.toLowerCase(), series, series).first()
  const claimed = row?.duplicate || Number(row?.owners) > 1 ? null : row?.owners === 1
  if (!row || JSON.parse(row.records).length === 0) {
    return Response.json({ error: 'profile_not_found' }, { status: 404 })
  }
  const records = claimed ? JSON.parse(row.linked_records) : claimed === false ? JSON.parse(row.records) : []
  const nameForDisplay = records.find((record) => record.league === series)?.name ?? records[0]?.name ?? JSON.parse(row.records)[0].name
  const avatar = claimed && /^\d{17,20}$/.test(row.discord_id ?? '') && /^(?:a_)?[a-f0-9]{32}$/i.test(row.avatar ?? '')
    ? 'https://cdn.discordapp.com/avatars/' + row.discord_id + '/' + row.avatar + '.png?size=128'
    : null
  return Response.json({
    claimed, records, name: nameForDisplay, avatar,
    racingProfile: claimed ? publicRacingProfile(row.racing_profile) : null,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
