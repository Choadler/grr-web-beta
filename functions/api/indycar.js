const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' } })

const formatInterval = (value, laps, leaderLaps, position) => {
  if (position === 1) return '-'
  const lapDifference = Math.max(0, Number(leaderLaps) - Number(laps))
  if (lapDifference > 0) return `${lapDifference} Lap${lapDifference === 1 ? '' : 's'}`
  const tenThousandths = Number(value)
  if (!Number.isFinite(tenThousandths) || tenThousandths <= 0) return '-'
  return `+${(tenThousandths / 10000).toFixed(3)}`
}

export function indyStandings(rows) {
  const aggregate = new Map()
  for (const row of rows) {
    const key = row.customer_id ? `id:${row.customer_id}` : `name:${row.driver_name.toLowerCase()}`
    const item = aggregate.get(key) ?? { driver: row.driver_name, driverId: row.customer_id, points: 0, starts: 0, wins: 0, poles: 0, top5: 0, top10: 0, lapsLed: 0 }
    item.points += row.total_points; item.starts += 1; item.wins += row.finish_position === 1 ? 1 : 0
    item.poles += row.start_position === 1 ? 1 : 0; item.top5 += row.finish_position <= 5 ? 1 : 0
    item.top10 += row.finish_position <= 10 ? 1 : 0; item.lapsLed += row.laps_led
    aggregate.set(key, item)
  }
  return [...aggregate.values()].sort((a, b) => b.points - a.points || b.wins - a.wins)
}

export async function onRequestGet({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'In-house IndyCar data is not configured.' }, 503)
  const db = env.INDYCAR_DB
  const url = new URL(request.url)
  if (url.searchParams.get('list') === 'seasons' || url.searchParams.get('list') === 'schedule-seasons') {
    const seasons = await db.prepare("SELECT id,name,status,is_complete AS isComplete FROM indy_seasons WHERE status<>'draft' ORDER BY created_at DESC").all()
    return json({ seasons: seasons.results })
  }
  const requestedSeason = url.searchParams.get('season')
  const scheduleOnly = url.searchParams.get('view') === 'schedule'
  const season = requestedSeason
    ? await db.prepare("SELECT id,name,status,is_complete AS isComplete,race_time AS raceTime,timezone FROM indy_seasons WHERE id=? AND status<>'draft' LIMIT 1").bind(requestedSeason).first()
    : await db.prepare("SELECT id,name,status,is_complete AS isComplete,race_time AS raceTime,timezone FROM indy_seasons WHERE status<>'draft' AND (status='active' OR ?=0) ORDER BY (status='active') DESC, created_at DESC, id DESC LIMIT 1").bind(Number(scheduleOnly)).first()
  if (!season) return json({ error: requestedSeason ? 'That IndyCar season is not publicly available.' : scheduleOnly ? 'No active in-house IndyCar season.' : 'No public in-house IndyCar season.' }, 404)
  if (scheduleOnly) {
    const scheduleData = await db.prepare(`SELECT e.id,e.round_number AS round,e.race_date AS date,e.track,e.laps,e.status,
      (SELECT driver_name FROM indy_results r WHERE r.event_id=e.id ORDER BY finish_position LIMIT 1) AS winner,
      (SELECT driver_name FROM indy_results r WHERE r.event_id=e.id ORDER BY start_position LIMIT 1) AS pole
      FROM indy_events e WHERE e.season_id=? ORDER BY e.round_number`).bind(season.id).all()
    return json({
      season,
      schedule: scheduleData.results.map((event) => ({ eventId: event.id, round: event.round, date: event.date, track: event.track, laps: event.laps, status: event.status, winner: event.winner || '—', pole: event.pole || '—' })),
      events: scheduleData.results.filter((event) => event.status === 'completed').map((event) => ({ sourceEventId: event.id })),
    })
  }
  const [scheduleData, resultData] = await Promise.all([
    db.prepare(`SELECT e.id,e.round_number AS round,e.race_date AS date,e.track,e.laps,e.status,e.subsession_id AS subsessionId,
      (SELECT driver_name FROM indy_results r WHERE r.event_id=e.id ORDER BY finish_position LIMIT 1) AS winner,
      (SELECT driver_name FROM indy_results r WHERE r.event_id=e.id ORDER BY start_position LIMIT 1) AS pole
      FROM indy_events e WHERE e.season_id=? ORDER BY e.round_number`).bind(season.id).all(),
    db.prepare(`SELECT r.*,e.round_number,e.race_date,e.track FROM indy_results r JOIN indy_events e ON e.id=r.event_id
      WHERE r.season_id=? ORDER BY e.round_number,r.finish_position`).bind(season.id).all(),
  ])
  const rows = resultData.results
  const standings = indyStandings(rows).map(({ driverId: _driverId, ...item }, index) => ({ rank: index + 1, ...item }))
  const events = scheduleData.results.filter((event) => event.status === 'completed').map((event) => {
    const eventRows = rows.filter((row) => row.event_id === event.id)
    const leaderLaps = eventRows.find((row) => row.finish_position === 1)?.laps_completed ?? Math.max(0, ...eventRows.map((row) => row.laps_completed))
    return {
      id: event.subsessionId ?? event.round,
      sourceEventId: event.id,
      label: `${event.track} — ${event.date}`,
      sessions: [{ id: event.subsessionId ?? event.round, label: 'Overall Race Finish', rows: eventRows.map((row) => ({ position: row.finish_position, driver: row.driver_name, start: row.start_position, interval: formatInterval(row.finish_interval, row.laps_completed, leaderLaps, row.finish_position), laps: row.laps_completed, led: row.laps_led, racePoints: row.base_points, bonus: row.bonus_points, penalty: row.penalty_points, total: row.total_points, incidents: row.incidents, status: row.status, fastestLap: row.fastest_lap })) }],
    }
  })
  const schedule = scheduleData.results.map((event) => ({ eventId: event.id, round: event.round, date: event.date, track: event.track, laps: event.laps, status: event.status, winner: event.winner || '—', pole: event.pole || '—' }))
  return json({ season, schedule, standings, events, source: 'in-house' })
}
