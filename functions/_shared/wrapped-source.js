import { bind } from './member-security.js'
import { CUP_SRH_SERIES_ID } from './cupSrh.js'
import { canonicalGtTrackName } from './gtTrackNames.js'
import { selectGtDropWeeks } from './gtDropWeeks.js'

export const linkedDrivers = `SELECT c.driver_key AS cup, MIN(i.driver_key) AS customer, NULL AS name
  FROM member_driver_links c JOIN member_driver_links i ON i.account_id=c.account_id AND i.league IN ('gt','indycar')
  WHERE c.league='cup' AND NOT EXISTS(SELECT 1 FROM verified_iracing_drivers v WHERE v.cup_driver_key=c.driver_key)
  GROUP BY c.driver_key
  UNION ALL
  SELECT cup_driver_key,CAST(customer_id AS TEXT),display_name FROM verified_iracing_drivers WHERE cup_driver_key IS NOT NULL`

// A Cup sync preserves superseded rows. Only the source's current 0.0 entry
// can resolve multiple stored main sessions for the same scheduled event.
async function officialCupRows(rows, fetcher = fetch) {
  const ambiguous = [...Map.groupBy(rows, (row) => row.event).values()]
    .filter((event) => new Set(event.map((row) => row.raceId)).size > 1)
  const bySeason = [...Map.groupBy(ambiguous, (event) => event[0].srhSeason).entries()].slice(0, 4)
  const confirmed = new Map()
  await Promise.all(bySeason.map(async ([season, events]) => {
    try {
      const response = await fetcher('https://www.simracerhub.com/scoring/get_standings.php?season_id=' + season,
        { signal: AbortSignal.timeout(6000) })
      if (!response.ok) return
      const payload = await response.json()
      if (Number(payload.lss?.series_id) !== CUP_SRH_SERIES_ID || Number(payload.lss?.season_id) !== season) return
      const schedules = Map.groupBy(Object.values(payload.schedules ?? {}), (schedule) => Number(schedule.schedule_id))
      for (const event of events) {
        const [first] = event
        const matching = schedules.get(first.srhSchedule) ?? []
        const official = Number(matching.length === 1 && matching[0].race_id?.['0.0'])
        if (official > 0 && event.some((row) => row.raceId === official)) confirmed.set(first.event, official)
      }
    } catch {
      // The calculator still reports unresolved duplicate groups.
    }
  }))
  return rows.filter((row) => !confirmed.has(row.event) || row.raceId === confirmed.get(row.event))
}

export async function wrappedSource(db, config, publishedIdentityMap) {
  const [cup, gt, indy, links, cupWins, finishes] = await db.batch([
    bind(db, `SELECT 'cup' AS league,e.id AS event,e.season_id AS season,s.name AS seasonName,
      s.srh_season_id AS srhSeason,e.srh_schedule_id AS srhSchedule,cs.srh_race_id AS raceId,
      CASE WHEN e.display_status NOT IN ('canceled','cancelled') THEN date(COALESCE(e.display_date,e.race_date)) END AS date,
      e.display_track AS track,r.srh_driver_id AS key,d.display_name AS name,r.finish_position AS finish,
      r.laps_completed AS laps,r.status,r.start_position AS start
      FROM cup_effective_events e JOIN cup_seasons s ON s.id=e.season_id AND s.status<>'draft'
      JOIN cup_sessions cs ON cs.event_id=e.id AND cs.session_type='RACE'
      JOIN cup_results r ON r.srh_race_id=cs.srh_race_id JOIN cup_drivers d ON d.srh_driver_id=r.srh_driver_id
      WHERE e.display_status NOT IN ('canceled','cancelled')
        AND (date(COALESCE(e.display_date,e.race_date))<=? OR date(COALESCE(e.display_date,e.race_date)) IS NULL)`, config.cutoff),
    localRows(db, 'gt', config.cutoff),
    localRows(db, 'indy', config.cutoff),
    db.prepare(linkedDrivers),
    bind(db, `SELECT 'cup' AS league,s.id AS season,s.name AS seasonName,st.srh_driver_id AS key,d.display_name AS name
      FROM cup_seasons s JOIN cup_standings st ON st.season_id=s.id
      JOIN cup_drivers d ON d.srh_driver_id=st.srh_driver_id
      WHERE s.is_complete=1 AND s.status<>'draft' AND st.championship_position=1
      AND (SELECT MAX(date(COALESCE(e.display_date,e.race_date))) FROM cup_effective_events e
        WHERE e.season_id=s.id AND e.display_status NOT IN ('canceled','cancelled')
        AND EXISTS (SELECT 1 FROM cup_sessions cs JOIN cup_results r ON r.srh_race_id=cs.srh_race_id
          WHERE cs.event_id=e.id AND cs.session_type='RACE' AND (r.finish_position>0 OR r.laps_completed>0)))
        BETWEEN ? AND ?`,
    config.start, config.cutoff),
    bind(db, `SELECT 'gt' AS league,e.id,e.season_id AS season,e.round_number AS round,s.drop_weeks AS dropWeeks,
        s.drop_start_round AS dropStartRound
      FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id WHERE s.is_complete=1 AND s.status<>'draft'
      AND EXISTS (SELECT 1 FROM gt_events f WHERE f.season_id=s.id AND f.race_date BETWEEN ? AND ?)
      AND NOT EXISTS (SELECT 1 FROM gt_events f WHERE f.season_id=s.id AND (f.status<>'completed' OR f.race_date>?))
      UNION ALL
      SELECT 'indycar',e.id,e.season_id,e.round_number,0,0
      FROM indy_events e JOIN indy_seasons s ON s.id=e.season_id WHERE s.is_complete=1 AND s.status<>'draft'
      AND EXISTS (SELECT 1 FROM indy_events f WHERE f.season_id=s.id AND f.race_date BETWEEN ? AND ?)
      AND NOT EXISTS (SELECT 1 FROM indy_events f WHERE f.season_id=s.id AND (f.status<>'completed' OR f.race_date>?))`,
    config.start, config.cutoff, config.cutoff, config.start, config.cutoff, config.cutoff),
  ])
  const identityMap = publishedIdentityMap ?? links.results.map(({ cup, customer }) => [String(cup), customer])
  const mapped = new Map(identityMap)
  const verifiedNames = new Map(links.results.filter((row) => row.name).map((row) => ['ir:' + row.customer, row.name]))
  const identity = (row) => row.key > 0 ? (
    row.league !== 'cup' ? 'ir:' + row.key : mapped.has(String(row.key)) ? 'ir:' + mapped.get(String(row.key)) : 'cup:' + row.key
  ) : null
  const resolvedCup = await officialCupRows(cup.results)
  const rows = [...resolvedCup, ...gt.results, ...indy.results].map((row) => ({
    ...row, driver: identity(row), name: verifiedNames.get(identity(row)) ?? row.name,
    track: row.league === 'gt' ? canonicalGtTrackName(row.track) : row.track,
  }))
  const scheduled = Map.groupBy(finishes.results, (event) => event.league + ':' + event.season)
  const closedRows = Map.groupBy(rows.filter((row) => scheduled.has(row.league + ':' + row.season)), (row) => row.league + ':' + row.season)
  const champions = cupWins.results.map((row) => ({ ...row, driver: identity(row) }))
  for (const [key, events] of scheduled) {
    const results = closedRows.get(key) ?? []
    const reported = new Set(results.map((row) => row.event))
    if (events.some((event) => !reported.has(event.id))) continue
    for (const classRows of Map.groupBy(results, (row) => row.classKey).values()) {
      if (classRows.some((row) => !row.driver)) continue
      const scores = [...Map.groupBy(classRows, (row) => row.driver).values()].map((entries) => {
        const pointsByEvent = new Map(entries.map((row) => [row.event, row.points + (row.deduction || 0)]))
        const { dropWeeks, dropStartRound } = events[0]
        const dropped = selectGtDropWeeks(events, pointsByEvent, dropWeeks, dropStartRound)
        return {
          ...entries.at(-1),
          score: entries.reduce((sum, row) => sum + row.points, 0) - dropped.reduce((sum, round) => sum + round.points, 0),
          wins: entries.filter((row) => row.finish === 1).length,
        }
      }).sort((a, b) => b.score - a.score || b.wins - a.wins)
      if (scores[0] && (!scores[1] || scores[0].score !== scores[1].score || scores[0].wins !== scores[1].wins)) champions.push(scores[0])
    }
  }
  return { rows, champions, identityMap }
}

function localRows(db, league, cutoff) {
  const gt = league === 'gt'
  return bind(db, `WITH zero_imports AS (
    SELECT DISTINCT i.id,i.raw_json FROM ${league}_results r
    JOIN ${league}_events e ON e.id=r.event_id JOIN ${league}_seasons s ON s.id=e.season_id AND s.status<>'draft'
    JOIN ${league}_imports i ON i.id=r.import_id
    WHERE r.laps_completed=0 AND e.status='completed' AND json_valid(i.raw_json)
      AND (date(e.race_date)<=? OR date(e.race_date) IS NULL)
  ), source_laps AS (
    SELECT i.id AS import_id,json_extract(row.value,'$.cust_id') AS customer_id,
      json_extract(row.value,'$.laps_complete') AS laps,json_type(row.value,'$.laps_complete') AS lap_type
    FROM zero_imports i,json_each(COALESCE(
      json_extract(i.raw_json,'$.data.session_results'),json_extract(i.raw_json,'$.session_results')
    )) session,json_each(session.value,'$.results') row
    WHERE lower(json_extract(session.value,'$.simsession_name'))='race'
  ), confirmed_zero AS (
    SELECT import_id,customer_id FROM source_laps GROUP BY import_id,customer_id
    HAVING COUNT(*)=1 AND MAX(CASE WHEN lap_type IN ('integer','real') AND laps=0 THEN 1 ELSE 0 END)=1
  )
  SELECT '${gt ? 'gt' : 'indycar'}' AS league,e.id AS event,e.season_id AS season,s.name AS seasonName,
    date(e.race_date) AS date,e.track,r.customer_id AS key,r.driver_name AS name,r.status,r.total_points AS points,${gt ? 'r.championship_deduction' : '0'} AS deduction,
    CASE WHEN r.laps_completed=0 AND z.import_id IS NULL THEN NULL ELSE r.laps_completed END AS laps,
    r.start_position AS start,${gt ? 'r.overall_position AS overallFinish,r.pole,r.fastest_lap AS fastest,r.class_key AS classKey,c.label AS className,r.class_position' : 'r.finish_position'} AS finish
    FROM ${league}_events e JOIN ${league}_seasons s ON s.id=e.season_id AND s.status<>'draft'
    JOIN ${gt ? 'gt_classified_results' : 'indy_results'} r ON r.event_id=e.id
    LEFT JOIN confirmed_zero z ON r.laps_completed=0 AND z.import_id=r.import_id AND z.customer_id=r.customer_id
    ${gt ? 'LEFT JOIN gt_season_classes c ON c.season_id=e.season_id AND c.class_key=r.class_key' : ''}
    WHERE e.status='completed' AND (date(e.race_date)<=? OR date(e.race_date) IS NULL)
    ORDER BY e.race_date,e.round_number`, cutoff, cutoff)
}
