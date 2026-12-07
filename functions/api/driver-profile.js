import { normalizeDriverName, publicDriverAvatar } from '../_shared/member-drivers.js'
import { publicRacingProfile } from '../_shared/member-location.js'

export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams
  const name = params.get('name')?.trim()
  const series = params.get('series') || 'all'
  if (!name || name.length > 100 || !['all', 'cup', 'gt', 'indycar'].includes(series)) {
    return Response.json({ error: 'invalid_profile' }, { status: 400 })
  }
  if (!env.INDYCAR_DB) return Response.json({ error: 'unavailable' }, { status: 503 })
  const row = await env.INDYCAR_DB.prepare(`WITH matching AS (
    SELECT league,driver_key,min(name) AS name FROM member_driver_names
    WHERE (normalized=? OR name_key=?) AND (?='all' OR league=?)
    GROUP BY league,driver_key
  ), verified AS (
    SELECT DISTINCT v.customer_id,v.cup_driver_key,v.display_name FROM verified_iracing_drivers v JOIN matching m ON
      (m.league='cup' AND m.driver_key=v.cup_driver_key)
      OR (m.league IN ('gt','indycar') AND m.driver_key=CAST(v.customer_id AS TEXT))
  ), candidates AS (
    SELECT league,driver_key,name FROM matching m
    WHERE NOT EXISTS(SELECT 1 FROM verified v WHERE (m.league='cup' AND m.driver_key=v.cup_driver_key)
      OR (m.league IN ('gt','indycar') AND m.driver_key=CAST(v.customer_id AS TEXT)))
    UNION
    SELECT n.league,n.driver_key,v.display_name FROM verified v JOIN member_driver_names n ON
      (n.league='cup' AND n.driver_key=v.cup_driver_key)
      OR (n.league IN ('gt','indycar') AND n.driver_key=CAST(v.customer_id AS TEXT))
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
      FROM (SELECT c.league,c.driver_key,c.name FROM candidates c
        WHERE EXISTS (SELECT 1 FROM verified v JOIN member_driver_links l ON l.account_id=(SELECT account_id FROM owners LIMIT 1)
          WHERE ((l.league='cup' AND l.driver_key=v.cup_driver_key) OR (l.league IN ('gt','indycar') AND l.driver_key=CAST(v.customer_id AS TEXT)))
            AND ((c.league='cup' AND c.driver_key=v.cup_driver_key) OR (c.league IN ('gt','indycar') AND c.driver_key=CAST(v.customer_id AS TEXT))))
        UNION
        SELECT l.league,l.driver_key,l.name FROM member_display_driver_links l
        WHERE l.account_id=(SELECT account_id FROM owners LIMIT 1))) AS linked_records,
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
  const avatar = claimed ? publicDriverAvatar(row.discord_id, row.avatar) : null
  return Response.json({
    claimed, records, name: nameForDisplay, avatar,
    racingProfile: claimed ? publicRacingProfile(row.racing_profile) : null,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
