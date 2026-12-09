import assert from 'node:assert/strict'
import test from 'node:test'
import { database } from './review-database.mjs'
import { onRequestPost } from '../functions/admin/api/gt/[[path]].js'
import { loadGt } from '../functions/api/gt.js'
import { buildEmbeds } from '../functions/_shared/gtDiscord.js'

test('class removal requires individual replacements, preserves races, and scores new classes independently', async t => {
  const { sqlite, db } = database()
  t.after(() => sqlite.close())
  const env = { INDYCAR_DB: db }
  const seasonId = 'current'
  const post = (action, input) => onRequestPost({ env, waitUntil() {}, request: new Request('https://example.test/admin/api/gt', {
    method: 'POST', body: JSON.stringify({ action, seasonId, ...input }),
  }) })
  const ok = async (action, input) => {
    const res = await post(action, input)
    const data = await res.json()
    assert.equal(res.status, 200, data.error)
    return data
  }
  for (const [id, status] of [['past','archived'],[seasonId,'active']]) {
    await ok('saveSeason', { season: { id, name: id, status, raceTime: '20:00', timezone: 'America/New_York' } })
  }
  const beforeArchive = sqlite.prepare("SELECT * FROM gt_season_classes WHERE season_id='past'").all()
  assert.equal((await post('createClass', { seasonId: 'past', label: 'Extra', vehicleCategory: 'GT3' })).status,409)
  const opts = { label: 'Gold', vehicleCategory: 'GT3' }
  const created = await ok('createClass',opts)
  const target = created.classes.current.find(c => c.label === 'Gold').key
  assert.equal((await post('createClass',opts)).status,409)
  for (const customerId of [1,2])
    await ok('saveAssignment', { assignment:{seasonId,customerId,driver:'Driver '+customerId,classKey:'gtp',team:'Team',car:'Car'} })
  await ok('saveTeam',{team:{id:'team',seasonId,name:'Team',classKey:'gtp',car:'Car',memberIds:[],memberNames:[]}})
  const points = {positions:[{position:1,points:25},{position:2,points:20}],fastestLapBonus:1}
  await ok('savePoints', {format:'standard',points})
  const event = (id,round) => ok('saveEvent',{event:{id,seasonId,round,date:'2026-01-01',track:'Track',laps:5,format:'standard',status:'scheduled'}})
  const row = (customerId,classKey,pos) => ({customerId,driver:'Driver '+customerId,classKey,overallPosition:pos,start:pos,
    laps:5,lapsLed:0,incidents:0,status:'Running',bestLapTime:800000+pos,interval:'0',team:'Team',car:'Car'})
  await event('before',1)
  await ok('publishResults',{eventId:'before',drivers:[row(1,'gtp',1),row(2,'gtp',2)],rawJson:{fixture:true}})
  const pastRace = () => sqlite.prepare("SELECT * FROM gt_results WHERE event_id='before' ORDER BY id").all()
  const original = pastRace()
  const remove = { classKey:'gtp', drivers:{1:target,2:'gt3-am'}, teams:{team:target} }
  assert.equal((await post('removeClass',{...remove,drivers:{1:target}})).status,409)
  assert.equal((await post('removeClass',{...remove,teams:{}})).status,409)
  assert.equal((await post('removeClass',{...remove,drivers:{1:'gtp',2:target}})).status,409)
  await ok('saveTeam',{team:{id:'other-team',seasonId,name:'Team',classKey:target,car:'Car',memberIds:[],memberNames:[]}})
  assert.equal((await post('removeClass',remove)).status,409)
  assert.equal(sqlite.prepare("SELECT count(*) n FROM gt_driver_assignments WHERE is_active=1 AND class_key='gtp'").get().n,2)
  await ok('deleteTeam',{teamId:'other-team'})
  const moved = await ok('removeClass',remove)
  assert.equal(moved.classes.current.find(c=>c.key==='gtp').retired,true)
  assert.deepEqual(moved.assignments.filter(row=>row.active).map(row=>row.classKey),[target,'gt3-am'])
  assert.equal(moved.teams[0].classKey,target)
  assert.deepEqual(pastRace(),original)
  await event('after',2)
  assert.equal((await post('publishResults',{eventId:'after',drivers:[row(1,'gtp',1)],rawJson:{}})).status,409)
  await ok('publishResults',{eventId:'after',drivers:[row(1,target,1),row(2,'gt3-am',2),row(3,target,3)],rawJson:{}})
  const result=await (await loadGt({env,request:new Request('https://example.test/api/gt?season=current')})).json()
  assert.deepEqual(result.standings[target].map(row=>row.points),[26,20])
  assert.equal(result.standings['gtp'][0].points,26)
  assert.equal(result.teamStandings[target][0].points,46)
  const race=result.schedule.find(row=>row.eventId==='after')
  assert(race.winners.some(row=>row.label==='Gold' && row.driver==='Driver 1'))
  assert.match(buildEmbeds(result,race,false).results.description,/Gold CLASS/)
  assert.deepEqual(sqlite.prepare("SELECT * FROM gt_season_classes WHERE season_id='past'").all(),beforeArchive)
  const next=await ok('saveSeason',{copyFrom:seasonId,copy:{drivers:true,teams:true},season:{id:'next',name:'Next',status:'draft',raceTime:'20:00',timezone:'UTC'}})
  assert(next.classes.next.some(c=>c.key===target))
  assert(!next.classes.next.some(c=>c.key==='gtp'))
  assert(next.assignments.filter(a=>a.seasonId==='next').every(a=>a.classKey!=='gtp'))
  const empty = await ok('saveSeason',{season:{id:'fresh',name:'Fresh',status:'draft',raceTime:'20:00',timezone:'UTC'}})
  for (const item of empty.classes.fresh) {
    await ok('removeClass',{seasonId:'fresh',classKey:item.key,drivers:{},teams:{}})
  }
  const restored = await ok('createClass',{seasonId:'fresh',label:'Open'})
  assert.deepEqual(restored.classes.fresh.filter(row=>!row.retired).map(row=>row.label),['Open'])
})
