import { calculateStandings } from '../_shared/grrxRally.js'
import { cachedPublicGet } from '../_shared/publicCache.js'

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' } })
const one = (db, sql, ...values) => db.prepare(sql).bind(...values).first()
const many = async (db, sql, ...values) => (await db.prepare(sql).bind(...values).all()).results
const safeJson = (value, fallback) => { try { return JSON.parse(value) } catch { return fallback } }

async function loadRally({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'GRRx Rally data is not configured.' }, 503)
  const db = env.INDYCAR_DB
  const url = new URL(request.url)
  if (url.searchParams.get('view') === 'rules') {
    const row = await one(db, "SELECT value FROM grrx_league_settings WHERE setting_key='sporting-code'")
    return json({ sportingCode: row?.value ?? '' })
  }
  if (url.searchParams.get('list') === 'seasons' || url.searchParams.get('list') === 'schedule-seasons') {
    const seasons = await many(db, `SELECT id,name,year,status,is_complete AS isComplete,start_date AS startDate,end_date AS endDate
      FROM grrx_seasons WHERE status<>'draft' ORDER BY (status='active') DESC,created_at DESC,id DESC`)
    return json({ seasons })
  }
  const requestedSeason = url.searchParams.get('season')
  const scheduleOnly = url.searchParams.get('view') === 'schedule'
  const season = requestedSeason
    ? await one(db, `SELECT id,name,year,status,is_complete AS isComplete,start_date AS startDate,end_date AS endDate
      FROM grrx_seasons WHERE id=? AND status<>'draft'`, requestedSeason)
    : await one(db, `SELECT id,name,year,status,is_complete AS isComplete,start_date AS startDate,end_date AS endDate
      FROM grrx_seasons WHERE status<>'draft' AND (status='active' OR ?=0) ORDER BY (status='active') DESC,created_at DESC,id DESC LIMIT 1`, Number(scheduleOnly))
  if (!season) return json({ error: requestedSeason ? 'That GRRx Rally season is not publicly available.' : 'GRRx Rally has no public season yet.' }, 404)
  const [seasonRows, eventRows, sessionRows, resultRows, pointRows, entryRows, sportingCodeRow] = await Promise.all([
    many(db, `SELECT id,name,year,status,is_complete AS isComplete,start_date AS startDate,end_date AS endDate
      FROM grrx_seasons WHERE status<>'draft' ORDER BY (status='active') DESC,created_at DESC,id DESC`),
    many(db, `SELECT id,season_id AS seasonId,round_number AS round,name,track,track_config AS trackConfig,race_date AS date,race_time AS time,timezone,
      race_type AS raceType,status,description,format_snapshot_json AS formatSnapshot,scoring_snapshot_json AS scoringSnapshot
      FROM grrx_events WHERE season_id=? ORDER BY race_date,round_number`, season.id),
    many(db, `SELECT s.event_id AS eventId,s.session_key AS key,s.session_order AS orderNumber,s.name,s.role,s.status,s.max_grid_size AS maxGridSize,
      s.laps,s.duration_minutes AS durationMinutes,s.scoring_mode AS scoringMode,s.definition_json AS definitionJson
      FROM grrx_event_sessions s JOIN grrx_events e ON e.id=s.event_id WHERE e.season_id=? ORDER BY e.race_date,e.round_number,s.session_order`, season.id),
    many(db, `SELECT r.id,r.event_id AS eventId,r.session_key AS sessionKey,r.driver_key AS driverKey,r.driver_name AS driverName,
      r.start_position AS startPosition,r.finish_position AS finishPosition,r.laps_completed AS lapsCompleted,r.fastest_lap AS fastestLap,
      r.status,r.progression_points AS progressionPoints,r.championship_points AS championshipPoints,r.bonus_points AS bonusPoints,
      r.manual_adjustment AS manualAdjustment
      FROM grrx_session_results r JOIN grrx_events e ON e.id=r.event_id WHERE e.season_id=? AND e.status IN ('provisional','official')
      ORDER BY e.race_date,e.round_number,r.session_key,r.finish_position`, season.id),
    many(db, `SELECT p.event_id AS eventId,p.driver_key AS driverKey,p.driver_name AS driverName,p.total_points AS totalPoints,p.breakdown_json AS breakdownJson
      FROM grrx_event_points p JOIN grrx_events e ON e.id=p.event_id WHERE p.season_id=? AND e.status IN ('provisional','official')
      ORDER BY e.race_date,e.round_number,p.total_points DESC,p.driver_name`, season.id),
    many(db, `SELECT a.event_id AS eventId,a.session_key AS sessionKey,a.driver_key AS driverKey,a.driver_name AS driverName,a.starting_position AS startingPosition,
      a.assignment_source AS assignmentSource FROM grrx_session_entries a JOIN grrx_events e ON e.id=a.event_id WHERE e.season_id=? ORDER BY e.race_date,e.round_number,a.session_key,a.starting_position`, season.id),
    one(db, "SELECT value FROM grrx_league_settings WHERE setting_key='sporting-code'"),
  ])
  const sessionsByEvent = new Map()
  for (const row of sessionRows) {
    const session = { ...safeJson(row.definitionJson, {}), ...row, definitionJson: undefined }
    sessionsByEvent.set(row.eventId, [...(sessionsByEvent.get(row.eventId) ?? []), session])
  }
  const resultsByEvent = new Map()
  for (const row of resultRows) {
    const result = { ...row, fastestLap: Boolean(row.fastestLap) }
    resultsByEvent.set(row.eventId, [...(resultsByEvent.get(row.eventId) ?? []), result])
  }
  const pointsByEvent = new Map()
  for (const row of pointRows) {
    pointsByEvent.set(row.eventId, [...(pointsByEvent.get(row.eventId) ?? []), {
      ...safeJson(row.breakdownJson, {}), driverKey: row.driverKey, driverName: row.driverName, totalPoints: Number(row.totalPoints) || 0,
    }])
  }
  const entriesByEvent = new Map()
  for (const row of entryRows) entriesByEvent.set(row.eventId, [...(entriesByEvent.get(row.eventId) ?? []), row])
  const events = eventRows.map((event) => {
    const sessions = sessionsByEvent.get(event.id) ?? []
    const rows = resultsByEvent.get(event.id) ?? []
    const points = pointsByEvent.get(event.id) ?? []
    const entries = entriesByEvent.get(event.id) ?? []
    const format = safeJson(event.formatSnapshot, {})
    const advancementRules = format.advancementRules ?? []
    const eventSessions = sessions.map((session) => ({
      id: session.key,
      key: session.key,
      label: session.name,
      role: session.role,
      order: session.orderNumber,
      status: session.status,
      maxGridSize: session.maxGridSize,
      laps: session.laps,
      durationMinutes: session.durationMinutes,
      primaryEvent: session.primaryEvent === true,
      rows: rows.filter((row) => row.sessionKey === session.key).map((row) => {
        const outgoing = advancementRules.filter((rule) => (rule.sourceSessionKeys ?? []).includes(session.key))
        const destinations = [...new Set(outgoing.filter((rule) => entries.some((entry) => entry.sessionKey === rule.destinationSessionKey && entry.driverKey === row.driverKey))
          .map((rule) => sessions.find((item) => item.key === rule.destinationSessionKey)?.name ?? rule.destinationSessionKey))]
        const outcomesResolved = outgoing.length > 0 && outgoing.every((rule) => {
          const destination = sessions.find((item) => item.key === rule.destinationSessionKey)
          return entries.some((entry) => entry.sessionKey === rule.destinationSessionKey) || destination?.status === 'complete' || destination?.status === 'cancelled'
        })
        return {
        position: row.finishPosition,
        driver: row.driverName,
        driverKey: row.driverKey,
        start: row.startPosition,
        laps: row.lapsCompleted,
        fastestLap: row.fastestLap,
        status: row.status,
        progressionPoints: row.progressionPoints,
        championshipPoints: row.championshipPoints,
        bonusPoints: row.bonusPoints,
        adjustment: row.manualAdjustment,
        total: row.championshipPoints,
        advancementStatus: destinations.length ? 'advancing' : outcomesResolved ? 'eliminated' : null,
        advancesTo: destinations,
      }}),
    }))
    const primarySessions = sessions.filter((session) => session.primaryEvent === true)
    const featureSessions = primarySessions.length ? primarySessions : sessions.filter((session) => session.role === 'feature')
    const winners = featureSessions.flatMap((session) => {
      const winner = (resultsByEvent.get(event.id) ?? []).find((row) => row.sessionKey === session.key && Number(row.finishPosition) === 1)
      return winner ? [{ session: session.name, driver: winner.driverName }] : []
    })
    const sourceFormat = safeJson(event.formatSnapshot, {})
    const sourceScoring = safeJson(event.scoringSnapshot, {})
    return {
      id: event.id,
      sourceEventId: event.id,
      eventId: event.id,
      seasonId: event.seasonId,
      round: event.round,
      name: event.name,
      track: event.track,
      trackConfig: event.trackConfig,
      date: event.date,
      time: event.time,
      timezone: event.timezone,
      raceType: event.raceType,
      status: event.status,
      description: event.description,
      format: sourceFormat,
      scoringStrategy: sourceScoring.eventStrategy ?? 'cumulative',
      winners,
      winner: winners.length === 1 ? winners[0].driver : '—',
      sessions: eventSessions,
      eventPoints: points.map((point) => ({ ...point, driver: point.driverName })),
    }
  })
  const standingsInput = eventRows.filter((event) => ['provisional', 'official'].includes(event.status)).map((event) => ({
    eventId: event.id,
    points: (pointsByEvent.get(event.id) ?? []).map((row) => ({ ...row })),
  }))
  const latestScoredEvent = [...eventRows].filter((event) => ['provisional', 'official'].includes(event.status)).at(-1)
  const configuredTiebreakers = safeJson(latestScoredEvent?.scoringSnapshot, {})?.tiebreakers
  const tiebreakers = Array.isArray(configuredTiebreakers) ? configuredTiebreakers.filter((key) => ['featureWins', 'podiums', 'heatWins', 'poles', 'fastestLaps', 'eventsEntered'].includes(key)) : ['featureWins', 'podiums', 'heatWins', 'poles', 'fastestLaps', 'eventsEntered']
  const baseStandings = calculateStandings(standingsInput)
  const stats = new Map(baseStandings.map((row) => [row.driverKey, { ...row, featureStarts: 0, featureWins: 0, heatWins: 0, podiums: 0, poles: 0, fastestLaps: 0 }]))
  for (const event of events.filter((item) => ['provisional', 'official'].includes(item.status))) {
    const sessions = sessionsByEvent.get(event.id) ?? []
    const primary = sessions.filter((session) => session.primaryEvent === true)
    const mainSessions = primary.length ? primary : sessions.filter((session) => session.role === 'feature')
    const eventFeatureDrivers = new Set()
    for (const session of sessions) {
      const rows = (resultsByEvent.get(event.id) ?? []).filter((row) => row.sessionKey === session.key)
      for (const row of rows) {
        const driver = stats.get(row.driverKey)
        if (!driver) continue
        if (row.fastestLap) driver.fastestLaps += 1
        if (session.role === 'heat' && Number(row.finishPosition) === 1) driver.heatWins += 1
        if (session.role === 'qualifying' && Number(row.startPosition) === 1) driver.poles += 1
        if (mainSessions.some((main) => main.key === session.key)) {
          if (!eventFeatureDrivers.has(row.driverKey)) {
            eventFeatureDrivers.add(row.driverKey)
            driver.featureStarts += 1
          }
          if (Number(row.finishPosition) > 0 && Number(row.finishPosition) <= 3) driver.podiums += 1
          if (Number(row.finishPosition) === 1) driver.featureWins += 1
        }
      }
    }
  }
  const standings = [...stats.values()].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points
    for (const key of tiebreakers) if (Number(a[key] ?? 0) !== Number(b[key] ?? 0)) return Number(b[key] ?? 0) - Number(a[key] ?? 0)
    return a.driverName.localeCompare(b.driverName)
  })
    .map((row, index) => ({ ...row, rank: index + 1 }))
  const schedule = eventRows.map((event) => {
    const presented = events.find((item) => item.id === event.id)
    const detail = {
      eventId: event.id, id: event.id, round: event.round, name: event.name, track: event.track, trackConfig: event.trackConfig,
      date: event.date, time: event.time, timezone: event.timezone, raceType: event.raceType, status: event.status,
      winner: presented?.winner ?? '—', winners: presented?.winners ?? [], format: presented?.format ?? {},
      resultsUrl: `/grrx-rally/results?event=${encodeURIComponent(event.id)}&season=${encodeURIComponent(season.id)}`,
    }
    return detail
  })
  return json({ season, seasons: seasonRows, sportingCode: sportingCodeRow?.value ?? '', schedule, standings, events: events.filter((event) => ['provisional', 'official'].includes(event.status)), source: 'in-house' })
}

export async function onRequestGet(context) {
  if (new URL(context.request.url).searchParams.get('list') === 'seasons') return loadRally(context)
  if (new URL(context.request.url).searchParams.get('view') === 'schedule') return cachedPublicGet(context, 60, () => loadRally(context))
  return cachedPublicGet(context, 60, () => loadRally(context))
}
