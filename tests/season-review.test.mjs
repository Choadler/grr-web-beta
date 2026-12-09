import assert from 'node:assert/strict'
import test from 'node:test'
import { database } from './review-database.mjs'
import { onRequestPost as saveGt } from '../functions/admin/api/gt/[[path]].js'
import { loadGt } from '../functions/api/gt.js'
import { onRequestPut as setStatus } from '../functions/admin/api/league-status.js'
import { onRequestGet as readStatus } from '../functions/api/league-status.js'

test('GT draft copies selected roster, class labels and schedule once while keeping source events intact', async () => {
  const {sqlite, db} = database()
  const season = {id:'review-source',name:'Review season',status:'draft',raceTime:'20:30',timezone:'America/New_York',dropWeeks:1,dropStartRound:2}
  const save = async input => {
    const response = await saveGt({env:{INDYCAR_DB:db},request:new Request('https://example.test/admin/api/gt',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'saveSeason',...input})
    })})
    assert.equal(response.status,200,await response.text())
  }
  try {
    await save({season})
    sqlite.prepare("UPDATE gt_season_classes SET label='Touring' WHERE season_id=? AND class_key='gtp'").run(season.id)
    sqlite.prepare("INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key,team_name,car_name) VALUES(?,41,'Review Driver','gtp','Review Team','Review Car')").run(season.id)
    sqlite.prepare("INSERT INTO gt_teams(id,season_id,team_name,class_key,car_name,members_json) VALUES('review-team',?,'Review Team','gtp','Review Car','[41]')").run(season.id)
    sqlite.prepare("INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps,race_format,status) VALUES('review-event',?,1,'2026-12-01','Review Track',25,'standard','completed')").run(season.id)
    const draft = {...season,id:'review-new',name:'New season'}
    const input = {season:draft,copyFrom:season.id,copy:{drivers:true,teams:true,schedule:true,settings:true}}
    await save(input)
    await save(input)
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM gt_driver_assignments WHERE season_id=?').get(draft.id).n,1)
    assert.equal(sqlite.prepare('SELECT team_name FROM gt_teams WHERE season_id=?').get(draft.id).team_name,'Review Team')
    assert.equal(sqlite.prepare("SELECT label FROM gt_season_classes WHERE season_id=? AND class_key='gtp'").get(draft.id).label,'Touring')
    const events=sqlite.prepare('SELECT status FROM gt_events WHERE season_id=?').all(draft.id)
    assert.deepEqual(events.map(r=>r.status),['scheduled'])
    assert.equal(sqlite.prepare("SELECT status FROM gt_events WHERE id='review-event'").get().status,'completed')
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM gt_results WHERE season_id=?').get(draft.id).n,0)
  } finally { sqlite.close() }
})

test('GT class edits round-trip by season and leave archived classes and published results intact', async (t) => {
  const { sqlite, db } = database()
  t.after(() => sqlite.close())
  const env = { INDYCAR_DB: db }
  const post = (body) => saveGt({ env, request: new Request('https://example.test/admin/api/gt', {
    method: 'POST', body: JSON.stringify(body),
  }) })
  const create = async (id, status, copyFrom) => {
    const response = await post({ action: 'saveSeason', copyFrom, season: {
      id, name: id, status, raceTime: '20:00', timezone: 'America/New_York',
    } })
    assert.equal(response.status, 200)
    return (await response.json()).classes[id]
  }
  const archived = await create('previous', 'archived')
  const initial = await create('current', 'active', 'previous')
  sqlite.exec(`INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps) VALUES('race','current',1,'2026-01-01','Fixture',10);
    INSERT INTO gt_imports(id,event_id,season_id,filename,raw_json) VALUES('import','race','current','fixture','{}');
    INSERT INTO gt_results(import_id,event_id,season_id,driver_name,class_key,class_position,overall_position,total_points)
    VALUES('import','race','current','Fixture Driver','gtp',1,1,25)`)
  const results = () => sqlite.prepare("SELECT * FROM gt_results WHERE season_id='current'").all()
  const before = results()
  const changes = [...initial].reverse().map((entry, index) => ({
    key: entry.key, label: index === 0 ? 'Prototype' : entry.label, color: index === 0 ? '#123456' : null,
  }))
  const save = (seasonId, classes) => post({ action: 'saveClassPresentation', seasonId, classes })
  assert.equal((await save('current', changes.slice(1))).status, 409)
  assert.equal((await save('current', changes.map(row => ({ ...row, label: 'Duplicate' })))).status, 400)
  assert.equal((await save('previous', changes)).status, 409)
  const response = await save('current', changes)
  assert.equal(response.status, 200)
  const saved = (await response.json()).classes
  assert.deepEqual(saved.previous, archived)
  assert.deepEqual(results(), before)
  const publicResponse = await loadGt({ env, request: new Request('https://example.test/api/gt?list=classes&season=current') })
  const { classes } = await publicResponse.json()
  assert.deepEqual(classes, saved.current)
  assert.deepEqual(classes.map(({ key, label, color }) => ({ key, label, color })), changes)
  assert.deepEqual(await create('next', 'draft', 'current'), classes)
  sqlite.prepare("UPDATE gt_seasons SET is_complete=1 WHERE id='current'").run()
  assert.equal((await save('current', changes)).status, 409)
})

test('league visibility changes in the in-memory database round-trip through the public status API', async () => {
  const {sqlite, db}=database()
  const env={INDYCAR_DB:db}
  try {
    for (const active of [false,true]) {
      const response=await setStatus({env,request:new Request('https://example.test/admin/api/league-status',{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({league:'gt',active})
      })})
      assert.equal(response.status,200)
      assert.equal((await (await readStatus({env})).json()).gt,active)
    }
  } finally {sqlite.close()}
})
