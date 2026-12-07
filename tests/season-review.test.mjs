import assert from 'node:assert/strict'
import test from 'node:test'
import { database } from './review-database.mjs'
import { onRequestPost as saveGt } from '../functions/admin/api/gt/[[path]].js'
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
