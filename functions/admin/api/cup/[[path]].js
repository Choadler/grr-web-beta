import { CUP_SRH_ROOT, CUP_SRH_SERIES_ID, applyCupRaceIntervals, discoverCupSeasons, normalizeCupSeason, parseCupCarNumbers, parseCupRaceIntervals, parseCupSchedule, validateCupSeason } from '../../../_shared/cupSrh.js'

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const srhFetch = async (url) => {
  const response = await fetch(url, { headers: { Accept: 'application/json,text/html' } })
  if (!response.ok) throw new Error(`SimRacerHub request failed (${response.status}).`)
  return response
}
const seasonState = async (db) => (await db.prepare('SELECT id,srh_season_id AS srhSeasonId,name,status,is_complete AS isComplete,source_url AS sourceUrl,last_synced_at AS lastSyncedAt,sync_status AS syncStatus,sync_error AS syncError,chase_enabled AS chaseEnabled,regular_season_races AS regularSeasonRaces,chase_size AS chaseSize,max_points_per_race AS maxPointsPerRace FROM cup_seasons ORDER BY srh_season_id DESC').all()).results

async function discover(db) {
  const html = await (await srhFetch(`https://simracerhub.com/series_seasons.php?series_id=${CUP_SRH_SERIES_ID}`)).text()
  const seasons = discoverCupSeasons(html)
  if (!seasons.length) throw new Error('No Cup seasons were discovered at SimRacerHub.')
  await db.batch(seasons.map((season) => db.prepare(
    `INSERT INTO cup_seasons(id,srh_series_id,srh_season_id,name,status,source_url,sync_status)
     VALUES(?,?,?,?,?,?, 'pending') ON CONFLICT(srh_season_id) DO UPDATE SET name=excluded.name,source_url=excluded.source_url,updated_at=CURRENT_TIMESTAMP`,
  ).bind(season.id, season.srhSeriesId, season.srhSeasonId, season.name, 'archived', season.sourceUrl)))
  return seasons
}

async function syncSeason(db, srhSeasonId) {
  const source = await (await srhFetch(`https://www.simracerhub.com/scoring/get_standings.php?season_id=${srhSeasonId}`)).json()
  const intervalIssues = []
  const preResults = typeof source?.error === 'string' && source.error.startsWith('Race results have not been uploaded for Season ')
  const loadSourceSchedule = async () => parseCupSchedule(
    await (await srhFetch(`${CUP_SRH_ROOT}/season_schedule.php?season_id=${srhSeasonId}`)).text(), srhSeasonId)
  const normalized = preResults ? await loadSourceSchedule() : normalizeCupSeason(source, srhSeasonId)
  let scheduleDetails = new Map()
  if (!preResults && normalized.events.length) {
    try {
      const schedule = await loadSourceSchedule()
      scheduleDetails = new Map(schedule.events.map((event) => [event.srhScheduleId, event]))
    } catch {
      intervalIssues.push('SimRacerHub schedule times and distances could not be refreshed')
    }
  }
  const events = []
  for (let index = 0; index < normalized.events.length; index += 6) {
    const batch = normalized.events.slice(index, index + 6)
    events.push(...await Promise.all(batch.map(async (sourceEvent) => {
      const supplemental = scheduleDetails.get(sourceEvent.srhScheduleId)
      const event = supplemental ? {
        ...sourceEvent, raceDate: supplemental.raceDate ?? sourceEvent.raceDate,
        sourceTime: supplemental.sourceTime, sourceDistance: supplemental.sourceDistance,
        sourceChase: sourceEvent.sourceChase ?? supplemental.sourceChase,
        scheduledLaps: sourceEvent.scheduledLaps ?? supplemental.scheduledLaps,
      } : sourceEvent
      if (!event.results.length) return event
      try {
        const html = await (await srhFetch(`https://www.simracerhub.com/scoring/season_race.php?schedule_id=${event.srhScheduleId}`)).text()
        const intervals = parseCupRaceIntervals(html)
        if (!intervals.size) intervalIssues.push(`Race ${event.srhScheduleId} returned no intervals`)
        return applyCupRaceIntervals(event, intervals, parseCupCarNumbers(html))
      } catch (error) {
        intervalIssues.push(`Race ${event.srhScheduleId} intervals failed: ${error instanceof Error ? error.message : 'unknown error'}`)
        return applyCupRaceIntervals(event, new Map())
      }
    })))
  }
  const data = { ...normalized, events }
  const issues = [...validateCupSeason(data), ...intervalIssues]
  const statements = []
  statements.push(db.prepare(`INSERT INTO cup_seasons(id,srh_series_id,srh_season_id,name,status,source_url,last_synced_at,sync_status,sync_error)
    VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP,'syncing',NULL) ON CONFLICT(srh_season_id) DO UPDATE SET name=excluded.name,source_url=excluded.source_url,sync_status='syncing',sync_error=NULL,updated_at=CURRENT_TIMESTAMP`)
    .bind(data.season.id, CUP_SRH_SERIES_ID, data.season.srhSeasonId, data.season.name, 'archived', data.season.sourceUrl))
  statements.push(db.prepare(`DELETE FROM cup_events WHERE season_id=? AND TRIM(COALESCE(track,''))='' AND LOWER(COALESCE(event_name,'')) LIKE '%chase%'`).bind(data.season.id))
  // SRH can replace a schedule ID. Retire only obsolete placeholders with no history.
  // Never clear a season in response to an empty upstream schedule.
  if (data.events.length) statements.push(db.prepare(`DELETE FROM cup_events
    WHERE season_id=? AND srh_schedule_id NOT IN (SELECT value FROM json_each(?))
      AND NOT EXISTS (SELECT 1 FROM cup_sessions WHERE event_id=cup_events.id)
      AND NOT EXISTS (SELECT 1 FROM cup_results WHERE event_id=cup_events.id)
      AND NOT EXISTS (SELECT 1 FROM cup_penalties WHERE event_id=cup_events.id)
      AND NOT EXISTS (SELECT 1 FROM cup_sanctions WHERE target_event_id=cup_events.id)`)
    .bind(data.season.id, JSON.stringify(data.events.map((event) => event.srhScheduleId))))
  if (data.events.length) statements.push(db.prepare(`UPDATE cup_events SET source_missing=1
    WHERE season_id=? AND srh_schedule_id NOT IN (SELECT value FROM json_each(?))`)
    .bind(data.season.id, JSON.stringify(data.events.map((event) => event.srhScheduleId))))
  // Release incoming events' old rounds before assigning the new source order.
  // Keep staging and every event upsert in one batch so failures roll back all rounds.
  statements.push(db.prepare(`UPDATE cup_events SET round_number=-srh_schedule_id
    WHERE season_id=? AND srh_schedule_id IN (SELECT value FROM json_each(?))`)
    .bind(data.season.id, JSON.stringify(data.events.map((event) => event.srhScheduleId))))
  if (data.drivers.length) {
    const drivers = JSON.stringify(data.drivers)
    // Use a plain UPDATE for renames so the member-name trigger can reuse historical aliases.
    statements.push(db.prepare(`INSERT INTO cup_drivers(srh_driver_id,display_name)
      SELECT value->>'srhDriverId',value->>'displayName' FROM json_each(?) WHERE true
      ON CONFLICT(srh_driver_id) DO NOTHING`).bind(drivers))
    statements.push(db.prepare(`UPDATE cup_drivers SET display_name=d.value->>'displayName',updated_at=CURRENT_TIMESTAMP
      FROM json_each(?) AS d WHERE srh_driver_id=d.value->>'srhDriverId' AND display_name<>d.value->>'displayName'`).bind(drivers))
    statements.push(db.prepare(`INSERT INTO cup_standings(season_id,srh_driver_id,championship_position,points,starts,wins,stage_wins,poles,top5,top10,laps_led)
      SELECT ?,value->>'srhDriverId',value->>'position',value->>'points',value->>'starts',value->>'wins',value->>'stageWins',value->>'poles',value->>'top5',value->>'top10',value->>'lapsLed'
      FROM json_each(?) WHERE true ON CONFLICT(season_id,srh_driver_id) DO UPDATE SET championship_position=excluded.championship_position,points=excluded.points,starts=excluded.starts,wins=excluded.wins,stage_wins=excluded.stage_wins,poles=excluded.poles,top5=excluded.top5,top10=excluded.top10,laps_led=excluded.laps_led`)
      .bind(data.season.id, drivers))
  }
  for (const event of data.events) {
    statements.push(db.prepare(`INSERT INTO cup_events(id,season_id,srh_schedule_id,round_number,race_date,track,track_config,event_name,scheduled_laps,points_count,source_url,source_start_time,source_distance,source_chase)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(srh_schedule_id) DO UPDATE SET round_number=excluded.round_number,race_date=excluded.race_date,track=excluded.track,track_config=excluded.track_config,event_name=excluded.event_name,scheduled_laps=excluded.scheduled_laps,points_count=excluded.points_count,source_missing=0,
      source_start_time=CASE WHEN ? THEN excluded.source_start_time ELSE cup_events.source_start_time END,
      source_distance=CASE WHEN ? THEN excluded.source_distance ELSE cup_events.source_distance END,
      source_chase=excluded.source_chase`)
      .bind(event.id, data.season.id, event.srhScheduleId, event.round, event.raceDate, event.track, event.trackConfig, event.eventName, event.scheduledLaps, event.pointsCount, `https://simracerhub.com/season_race.php?schedule_id=${event.srhScheduleId}`,
        event.sourceTime ?? null, event.sourceDistance ?? null, event.sourceChase ?? null, Number(event.sourceTime !== undefined), Number(event.sourceDistance !== undefined)))
    const race = event.sessions.find((session) => session.sessionType === 'RACE')
    const populatedSessions = new Set(event.results.map((row) => row.srhRaceId))
    // A reupload can replace session and participant IDs while retaining the schedule ID.
    // Only retire history when SRH supplies a race winner and results for every listed session.
    if (race && event.results.some((row) => row.srhRaceId === race.srhRaceId && row.finishPosition === 1)
      && event.sessions.every((session) => populatedSessions.has(session.srhRaceId))) {
      statements.push(db.prepare(`DELETE FROM cup_sessions WHERE event_id=? AND srh_race_id NOT IN (SELECT value FROM json_each(?))`)
        .bind(event.id, JSON.stringify(event.sessions.map((session) => session.srhRaceId))))
      statements.push(db.prepare(`DELETE FROM cup_results WHERE event_id=? AND srh_race_participant_id NOT IN (SELECT value FROM json_each(?))`)
        .bind(event.id, JSON.stringify(event.results.map((row) => row.srhRaceParticipantId))))
    }
    for (const session of event.sessions) statements.push(db.prepare(`INSERT INTO cup_sessions(srh_race_id,event_id,session_type,session_number,sort_order) VALUES(?,?,?,?,?) ON CONFLICT(srh_race_id) DO UPDATE SET session_type=excluded.session_type,session_number=excluded.session_number,sort_order=excluded.sort_order`).bind(session.srhRaceId, event.id, session.sessionType, session.sessionNumber, session.sortOrder))
    if (event.results.length) statements.push(db.prepare(`INSERT INTO cup_results(srh_race_participant_id,season_id,event_id,srh_race_id,srh_driver_id,finish_position,start_position,finish_interval,laps_completed,laps_led,incidents,status,fastest_lap_time,race_points,stage_points,bonus_points,penalty_points,total_points,average_position,passes,quality_passes,car_number)
      SELECT value->>'srhRaceParticipantId',?,?,value->>'srhRaceId',value->>'srhDriverId',value->>'finishPosition',value->>'startPosition',value->>'finishInterval',
        value->>'lapsCompleted',value->>'lapsLed',value->>'incidents',value->>'status',value->>'fastestLapTime',value->>'racePoints',value->>'stagePoints',
        value->>'bonusPoints',value->>'penaltyPoints',value->>'totalPoints',value->>'averagePosition',value->>'passes',value->>'qualityPasses',value->>'carNumber'
      FROM json_each(?) WHERE true ON CONFLICT(srh_race_participant_id) DO UPDATE SET finish_position=excluded.finish_position,start_position=excluded.start_position,finish_interval=excluded.finish_interval,laps_completed=excluded.laps_completed,laps_led=excluded.laps_led,incidents=excluded.incidents,status=excluded.status,fastest_lap_time=excluded.fastest_lap_time,race_points=excluded.race_points,stage_points=excluded.stage_points,bonus_points=excluded.bonus_points,penalty_points=excluded.penalty_points,total_points=excluded.total_points,average_position=excluded.average_position,passes=excluded.passes,quality_passes=excluded.quality_passes,car_number=COALESCE(excluded.car_number,cup_results.car_number)`)
      .bind(data.season.id, event.id, JSON.stringify(event.results)))
  }
  statements.push(db.prepare(`UPDATE cup_seasons SET last_synced_at=CURRENT_TIMESTAMP,sync_status=?,sync_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(issues.length ? 'warning' : 'synced', issues.length ? issues.join('; ') : null, data.season.id))
  await db.batch(statements)
  return { season: data.season, races: data.events.length, drivers: data.drivers.length, issues }
}

export async function onRequestGet({ env }) {
  if (!env.INDYCAR_DB) return json({ error: 'Cup history data is not configured.' }, 503)
  return json({ seasons: await seasonState(env.INDYCAR_DB) })
}

export async function onRequestPost({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'Cup history data is not configured.' }, 503)
  const db = env.INDYCAR_DB
  try {
    const body = await request.json()
    if (body.action === 'discover') return json({ discovered: await discover(db), seasons: await seasonState(db) })
    if (body.action === 'sync') return json({ result: await syncSeason(db, Number(body.srhSeasonId)), seasons: await seasonState(db) })
    if (body.action === 'setActive') {
      await db.batch([db.prepare("UPDATE cup_seasons SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE status='active'"), db.prepare("UPDATE cup_seasons SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(String(body.seasonId))])
      return json({ seasons: await seasonState(db) })
    }
    if (body.action === 'setComplete') {
      const seasonId = String(body.seasonId ?? '')
      if (!seasonId) return json({ error: 'A Cup season is required.' }, 400)
      await db.prepare('UPDATE cup_seasons SET is_complete=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
        .bind(body.isComplete === true ? 1 : 0, seasonId).run()
      return json({ seasons: await seasonState(db) })
    }
    if (body.action === 'configure') {
      const seasonId = String(body.seasonId ?? '')
      const chaseEnabled = body.chaseEnabled === true
      const values = [body.regularSeasonRaces, body.chaseSize, body.maxPointsPerRace].map(Number)
      if (!seasonId) return json({ error: 'A Cup season is required.' }, 400)
      if (values.some((value) => !Number.isInteger(value) || value <= 0)) {
        return json({ error: 'Chase settings must be positive whole numbers.' }, 400)
      }
      await db.prepare(`UPDATE cup_seasons SET chase_enabled=?,regular_season_races=?,chase_size=?,max_points_per_race=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .bind(chaseEnabled ? 1 : 0, ...values, seasonId).run()
      return json({ seasons: await seasonState(db) })
    }
    return json({ error: 'Unknown Cup admin action.' }, 400)
  } catch (error) {
    console.error('Cup SRH admin error', error)
    return json({ error: error instanceof Error ? error.message : 'Cup sync failed.' }, 400)
  }
}
