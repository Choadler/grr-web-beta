import { publicDriverAvatar } from './member-drivers.js'

export const cupTimezone = 'America/New_York'
export const cupLogoKey = (id) => 'cup-schedule/' + id
export const cupLogoId = /^[0-9a-f-]{36}$/

export async function cupScheduleRows(db, seasonId, admin = false) {
  const original = admin ? `,e.event_name AS sourceName,e.track AS sourceTrack,e.race_date AS sourceDate,
    COALESCE(e.source_start_time,'20:00') AS sourceTime,e.source_start_time AS sourceStartTime,
    COALESCE(e.source_distance,CASE WHEN e.scheduled_laps>0 THEN e.scheduled_laps || ' laps' END) AS sourceDistance,
    e.source_missing AS sourceMissing,o.metadata,o.revision,o.updated_at AS updatedAt` : ''
  const overrides = admin ? 'LEFT JOIN cup_schedule_overrides o ON o.season_id=e.season_id AND o.event_id=e.id' : ''
  const { results } = await db.prepare(`SELECT e.id AS eventId,e.srh_schedule_id AS scheduleId,e.round_number AS round,
    e.display_name AS eventName,e.display_track AS track,e.display_date AS date,e.track_config AS trackConfig,
    e.track AS sourceTrackName,e.display_time AS time,e.scheduled_laps AS laps,e.display_distance AS distance,
    e.display_description AS description,e.display_status AS eventStatus,e.logo_id AS logoId,
    CASE WHEN w.srh_driver_id IS NOT NULL THEN 'completed' ELSE e.display_status END AS status,
    d.display_name AS winner,w.srh_driver_id AS winnerId,w.car_number AS carNumber,
    a.discord_id AS winnerDiscordId,a.avatar AS winnerAvatar,
    p.display_name AS pole, pa.discord_id AS poleDiscordId, pa.avatar AS poleAvatar,
    CASE WHEN s.chase_enabled=1 THEN COALESCE(e.source_chase,
      e.round_number>s.regular_season_races AND e.round_number>=(
        SELECT MAX(se.round_number)-9 FROM cup_events se WHERE se.season_id=e.season_id AND se.source_missing=0
      )) ELSE 0 END AS chase
    ${original}
    FROM cup_effective_events e JOIN cup_seasons s ON s.id=e.season_id
    LEFT JOIN cup_results w ON w.srh_race_participant_id=(
      SELECT r.srh_race_participant_id FROM cup_sessions cs JOIN cup_results r ON r.srh_race_id=cs.srh_race_id
      WHERE cs.event_id=e.id AND cs.session_type='RACE' AND r.event_id=e.id AND r.finish_position=1
      ORDER BY cs.sort_order,cs.srh_race_id,r.srh_race_participant_id LIMIT 1
    )
    LEFT JOIN cup_drivers d ON d.srh_driver_id=w.srh_driver_id
    LEFT JOIN member_driver_links l ON l.league='cup' AND l.driver_key=CAST(w.srh_driver_id AS TEXT)
    LEFT JOIN member_accounts a ON a.id=l.account_id
      AND a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
    LEFT JOIN cup_results pr ON pr.srh_race_participant_id=(
      SELECT r.srh_race_participant_id FROM cup_results r
      WHERE r.srh_race_id=w.srh_race_id AND r.start_position=1
      ORDER BY r.srh_race_participant_id LIMIT 1
    )
    LEFT JOIN cup_drivers p ON p.srh_driver_id=pr.srh_driver_id
    LEFT JOIN member_driver_links pl ON pl.league='cup' AND pl.driver_key=CAST(pr.srh_driver_id AS TEXT)
    LEFT JOIN member_accounts pa ON pa.id=pl.account_id
      AND pa.status='active' AND pa.membership='member' AND pa.deletion_requested IS NULL
    ${overrides}
    WHERE e.season_id=? AND TRIM(COALESCE(e.track,''))<>''
    ${admin ? '' : 'AND (e.source_missing=0 OR w.srh_driver_id IS NOT NULL)'}
    ORDER BY e.round_number`).bind(seasonId).all()
  return { results: results.map(({ winnerDiscordId, winnerAvatar, poleDiscordId, poleAvatar, ...row }) => ({
    ...row, profilePhoto: publicDriverAvatar(winnerDiscordId, winnerAvatar),
    poleProfilePhoto: publicDriverAvatar(poleDiscordId, poleAvatar),
  })) }
}
