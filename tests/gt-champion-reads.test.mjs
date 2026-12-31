import assert from 'node:assert/strict'
import test from 'node:test'
import { onRequestGet as comparison } from '../functions/api/driver-comparison.js'
import { onRequestGet as gt } from '../functions/api/gt.js'
import { database } from './review-database.mjs'

test('GT archive and comparison agree on champions without rereading classifications', async t => {
  const { sqlite, db } = database()
  t.after(() => sqlite.close())
  sqlite.exec(`
    INSERT INTO gt_seasons(id,name,status,is_complete,drop_weeks,drop_start_round,created_at) VALUES
      ('past','Past','archived',1,1,2,'2025-01-01'), ('now','Current','active',0,0,1,'2026-01-01'),
      ('draft','Draft','draft',1,0,1,'2027-01-01');
    INSERT INTO gt_season_classes(season_id,class_key,label) VALUES
      ('past','gtp','GTP'), ('past','gt3-am','GT3 Am'), ('now','gtp','GTP');
    INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps,status) VALUES
      ('z','past',1,'2025-01-01','Test',10,'completed'), ('a','past',2,'2025-01-08','Test',10,'completed'),
      ('b','now',1,'2026-01-01','Test',10,'completed');
    INSERT INTO gt_imports(id,season_id,event_id,filename,raw_json)
      SELECT id,season_id,id,'fixture.json','{}' FROM gt_events;
    INSERT INTO gt_results(import_id,season_id,event_id,customer_id,driver_name,class_key,class_position,overall_position,total_points) VALUES
      ('z','past','z',11,'Alex','gtp',2,2,2), ('z','past','z',22,'Blair','gtp',1,1,10),
      ('a','past','a',11,'Zed','gtp',1,1,10), ('a','past','a',22,'Blair','gtp',2,2,3),
      ('z','past','z',33,'Casey','gt3-am',2,4,3), ('z','past','z',44,'Drew','gt3-am',1,3,10),
      ('a','past','a',33,'Casey','gt3-am',1,3,12), ('a','past','a',44,'Drew','gt3-am',2,4,2),
      ('b','now','b',55,'Evan','gtp',1,1,20);
    INSERT INTO gt_steward_adjustments(result_id,event_id,class_position,overall_position,finish_interval,
      status,pole,fastest_lap,base_points,bonus_points,deduction,time_seconds,total_points)
      SELECT id,event_id,class_position,overall_position,'-','Running',0,0,3,0,4,0,-1
      FROM gt_results WHERE customer_id=33 AND event_id='z';
  `)

  let reads = 0
  const prepare = db.prepare
  db.prepare = sql => {
    reads += (sql.match(/\b(?:FROM|JOIN)\s+gt_classified_results\b/gi) ?? []).length
    return prepare(sql)
  }
  async function get(handler, path) {
    reads = 0
    const response = await handler({ env: { INDYCAR_DB: db }, request: new Request('https://example.test' + path) })
    assert.equal(response.status, 200)
    return response.json()
  }

  const schedule = await get(gt, '/api/gt?list=schedule-seasons')
  assert.equal(reads, 0)
  assert.deepEqual(schedule.seasons.map(s => s.id), ['now', 'past'])
  const archive = await get(gt, '/api/gt?list=seasons')
  assert.deepEqual(archive.seasons.map(s => s.id), ['now', 'past'])
  assert.deepEqual(archive.seasons[0].champions, [])
  // A tie after drops uses the first imported name, even though event "a" sorts first.
  // Casey drops the three-point race but keeps its four-point deduction, scoring 8 to Drew's 10.
  assert.deepEqual(archive.seasons[1].champions.map(c => [c.classKey, c.driver, c.driverId]), [
    ['gtp', 'Alex', 11], ['gt3-am', 'Drew', 44],
  ])
  const { gt: history } = await get(comparison, '/api/driver-comparison')
  assert.deepEqual(history.seasons, [...archive.seasons].reverse())
  assert.deepEqual(history.results.map(row => row.driver),
    ['Zed', 'Blair', 'Casey', 'Drew', 'Evan', 'Blair', 'Alex', 'Drew', 'Casey'])
  const fields = ['eventId', 'customerId', 'driver', 'originalDriver', 'classLabel', 'classKey', 'classPosition',
    'overallPosition', 'start', 'lapsLed', 'status', 'pole', 'fastestLap', 'points'].sort()
  for (const row of history.results) assert.deepEqual(Object.keys(row).sort(), fields)
  assert.equal(reads, 1, 'Comparison should query GT classified results once')
})
