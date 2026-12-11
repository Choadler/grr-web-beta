import { canonicalGtTrackName } from '../_shared/gtTrackNames.js'
import { classificationCache } from '../_shared/gtClassificationCache.js'
import { observedAll } from '../_shared/d1Observability.js'
import { loadGt } from './gt.js'
import { indyStandings } from './indycar.js'

const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: { 'Cache-Control': 'public, max-age=60' },
  })

async function loadComparison({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'GRR comparison data is not configured.' }, 503)
  const db = env.INDYCAR_DB
  const [cupSeasons, cupRaces, cupResults, gtSeasons, gtRaces, gtResults, indySeasons, indyRaces, indyResults, indyTitleResults] = await Promise.all([
    observedAll(db.prepare(`SELECT s.id,s.name,
      (SELECT st.srh_driver_id FROM cup_standings st WHERE st.season_id=s.id AND st.championship_position=1 AND s.is_complete=1) AS championId
      FROM cup_seasons s WHERE s.status<>'draft' ORDER BY s.srh_season_id`), env, '/api/driver-comparison', 'cup-seasons'),
    observedAll(db.prepare(`SELECT e.id,e.season_id AS seasonId,e.round_number AS round,e.race_date AS date,e.track,
      e.display_name AS eventName,e.display_track AS displayTrack,e.display_date AS displayDate
      FROM cup_effective_events e JOIN cup_seasons s ON s.id=e.season_id
      WHERE s.status<>'draft' AND EXISTS (SELECT 1 FROM cup_sessions cs JOIN cup_results r ON r.srh_race_id=cs.srh_race_id WHERE cs.event_id=e.id AND cs.session_type='RACE')
      ORDER BY e.race_date,e.round_number`), env, '/api/driver-comparison', 'cup-races'),
    observedAll(db.prepare(`WITH stage_totals AS (
      SELECT sc.event_id,seg.srh_driver_id,
        COALESCE(SUM(seg.stage_points),0) AS stage_points,
        SUM(CASE WHEN seg.finish_position=1 THEN 1 ELSE 0 END) AS stage_wins
      FROM cup_sessions sc JOIN cup_results seg ON seg.srh_race_id=sc.srh_race_id
      WHERE sc.session_type='SEGMENT'
      GROUP BY sc.event_id,seg.srh_driver_id
    )
      SELECT race.event_id AS eventId,r.srh_driver_id AS driverId,COALESCE(v.display_name,d.display_name) AS driver,
      d.display_name AS originalDriver,r.finish_position AS finish,r.start_position AS start,
      r.laps_led AS lapsLed,r.status,r.fastest_lap_time AS fastestLapTime,
      COALESCE(r.total_points,0)+COALESCE(st.stage_points,0) AS points,
      COALESCE(st.stage_points,0) AS stagePoints,
      COALESCE(st.stage_wins,0) AS stageWins
      FROM cup_sessions race JOIN cup_results r ON r.srh_race_id=race.srh_race_id JOIN cup_drivers d ON d.srh_driver_id=r.srh_driver_id
      LEFT JOIN verified_iracing_drivers v ON v.cup_driver_key=CAST(r.srh_driver_id AS TEXT)
      LEFT JOIN stage_totals st ON st.event_id=race.event_id AND st.srh_driver_id=r.srh_driver_id
      WHERE race.session_type='RACE' ORDER BY race.event_id,r.finish_position`), env, '/api/driver-comparison', 'cup-results'),
    loadGt({ env, request: new Request(new URL('/api/gt?list=seasons', request.url)) }).then((response) => response.json()),
    observedAll(db
      .prepare(
        "SELECT e.id,e.season_id AS seasonId,e.round_number AS round,e.race_date AS date,e.track FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id WHERE e.status='completed' AND s.status<>'draft' ORDER BY e.race_date,e.round_number",
      )
      , env, '/api/driver-comparison', 'gt-races'),
    observedAll(db
      .prepare(
        'SELECT event_id AS eventId,customer_id AS customerId,driver_name AS driver,original_driver_name AS originalDriver,(SELECT c.label FROM gt_season_classes c WHERE c.season_id=gt_classified_results.season_id AND c.class_key=gt_classified_results.class_key) AS classLabel,class_key AS classKey,class_position AS classPosition,overall_position AS overallPosition,start_position AS start,laps_led AS lapsLed,status,pole,fastest_lap AS fastestLap,total_points AS points FROM gt_classified_results ORDER BY event_id,overall_position',
      )
      , env, '/api/driver-comparison', 'gt-results'),
    observedAll(db.prepare("SELECT id,name FROM indy_seasons WHERE status<>'draft' ORDER BY created_at"), env, '/api/driver-comparison', 'indy-seasons'),
    observedAll(db
      .prepare(
        "SELECT e.id,e.season_id AS seasonId,e.round_number AS round,e.race_date AS date,e.track FROM indy_events e JOIN indy_seasons s ON s.id=e.season_id WHERE e.status='completed' AND s.status<>'draft' ORDER BY e.race_date,e.round_number",
      )
      , env, '/api/driver-comparison', 'indy-races'),
    observedAll(db
      .prepare(
        `SELECT r.event_id AS eventId,r.customer_id AS customerId,COALESCE(v.display_name,r.driver_name) AS driver,
          r.driver_name AS originalDriver,r.finish_position AS finish,r.start_position AS start,r.laps_led AS lapsLed,
          r.status,r.fastest_lap AS fastestLap,r.total_points AS points
          FROM indy_results r LEFT JOIN verified_iracing_drivers v ON v.customer_id=r.customer_id ORDER BY r.event_id,r.finish_position`,
      )
      , env, '/api/driver-comparison', 'indy-results'),
    observedAll(db.prepare(`SELECT r.season_id,r.customer_id,r.driver_name,r.finish_position,r.start_position,r.total_points,r.laps_led
      FROM indy_results r JOIN indy_events e ON e.id=r.event_id JOIN indy_seasons s ON s.id=r.season_id
      WHERE s.status<>'draft' AND s.is_complete=1 ORDER BY e.round_number,r.finish_position`), env, '/api/driver-comparison', 'indy-title-results'),
  ])
  return json({
    cup: { seasons: cupSeasons.results.map(({ championId, ...season }) => ({
      ...season, champions: championId == null ? [] : [{ driverId: championId }],
    })), races: cupRaces.results, results: cupResults.results },
    gt: { seasons: [...gtSeasons.seasons].reverse(), races: gtRaces.results.map((race) => ({ ...race, track: canonicalGtTrackName(race.track) })), results: gtResults.results },
    indycar: {
      seasons: indySeasons.results.map((season) => {
        const winner = indyStandings(indyTitleResults.results.filter((row) => row.season_id === season.id))[0]
        return { ...season, champions: winner?.driverId ? [{ driverId: winner.driverId }] : [] }
      }),
      races: indyRaces.results,
      results: indyResults.results,
    },
  })
}

export async function onRequestGet(context) {
  return classificationCache(context, 60, () => loadComparison(context))
}
