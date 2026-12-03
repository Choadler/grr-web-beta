import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { onRequest as adminSchedule } from '../../functions/admin/api/cup/schedule.js'
import { onRequestGet as publicCup } from '../../functions/api/cup.js'
import { onRequestGet as publicLogo } from '../../functions/api/cup-logo/[id].js'
import { parseCupCarNumbers } from '../../functions/_shared/cupSrh.js'
import { cupScheduleState, groupCupEvents, nextCupEvent, type CupScheduleEvent } from './cupSchedule.ts'

test('Cup schedule preserves source associations, separates official winners, and safely manages assets', async (t) => {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec('PRAGMA foreign_keys=OFF')
  for (const migration of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
    sql.exec(readFileSync('migrations/' + migration, 'utf8'))
  }
  sql.exec('PRAGMA foreign_keys=ON')
  const db = {
    prepare(query: string) {
      const statement = sql.prepare(query)
      const bound = (values: SQLInputValue[]) => ({
        async first() { return statement.get(...values) },
        async all() { return { results: statement.all(...values) } },
        async run() { return { meta: statement.run(...values) } },
      })
      return { ...bound([]), bind: (...values: SQLInputValue[]) => bound(values) }
    },
  }
  const assets = new Map<string, Uint8Array>()
  const env = { INDYCAR_DB: db, GALLERY_BUCKET: {
    async put(key: string, body: Uint8Array) { assets.set(key, body) },
    async get(key: string) {
      const body = assets.get(key)
      return body ? { body, httpEtag: '"logo"' } : undefined
    },
    async delete(key: string) { assets.delete(key) },
  } }
  sql.exec(`INSERT INTO cup_seasons(id,srh_season_id,name,status,source_url) VALUES
    ('srh-1',1,'First','active',''),('srh-2',2,'Second','archived','');
    INSERT INTO cup_events(id,season_id,srh_schedule_id,round_number,race_date,track,event_name,source_url,source_chase)
    VALUES ('srh-1-11','srh-1',11,27,'2026-08-31','Oval','Original','',1),
    ('srh-1-12','srh-1',12,28,'2026-08-30','Road','Round 28','',1),
    ('srh-2-21','srh-2',21,1,'2025-08-30','Other track','Other season','',0);
    INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (7,'Official Driver'),(8,'Stage Driver'),(9,'Pole Driver');
    INSERT INTO cup_sessions(srh_race_id,event_id,session_type) VALUES
      (41,'srh-1-11','RACE'),(42,'srh-1-11','SEGMENT'),(43,'srh-1-12','SEGMENT');
    INSERT INTO cup_results(srh_race_participant_id,season_id,event_id,srh_race_id,srh_driver_id,finish_position,car_number,start_position)
    VALUES (61,'srh-1','srh-1-11',41,7,1,'069',2),(62,'srh-1','srh-1-11',42,8,1,'84',1),
      (63,'srh-1','srh-1-12',43,8,1,'84',1),(64,'srh-1','srh-1-11',41,9,2,'9',1);`)

  const endpoint = 'https://grassrootsracing.org/admin/api/cup/schedule?season=srh-1'
  const headers = { 'Cf-Access-Authenticated-User-Email': 'editor@example.test' }
  const adminGet = async () => (await adminSchedule({ env, data: { memberAdmin: { id: "staff", permission: "admin" } }, request: new Request(endpoint, { headers }) })).json()
  const post = (eventId: string, revision: string, overrides: object, options: { authorized?: boolean; origin?: string; logo?: Blob; remove?: boolean } = {}) => {
    const body = new FormData()
    body.set('eventId', eventId)
    body.set('revision', revision)
    body.set('overrides', JSON.stringify(overrides))
    if (options.logo) body.set('logo', options.logo)
    if (options.remove) body.set('removeLogo', 'true')
    return adminSchedule({ env, data: options.authorized === false ? {} : { memberAdmin: { id: "staff", permission: "admin" } }, request: new Request(endpoint, { method: 'POST', body,
      headers: { ...(options.authorized === false ? {} : headers), Origin: options.origin ?? new URL(endpoint).origin },
    }) })
  }
  const publicGet = async (season = 'srh-1'): Promise<{ schedule: CupScheduleEvent[] }> =>
    (await publicCup({ env, request: new Request('https://www.grassrootsracing.org/api/cup?view=schedule&season=' + season) })).json()
  const logo = new Blob([Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAD8D+JaQAA3AAAAAA', 'base64')], { type: 'image/webp' })

  const initial = (await publicGet()).schedule
  assert.equal(initial[0].winner, 'Official Driver')
  assert.equal(initial[0].profilePhoto, null)
  assert.equal(initial[0].pole, 'Pole Driver')
  assert.equal(initial[0].poleProfilePhoto, null)
  assert.equal(initial[0].carNumber, '069')
  assert.equal(initial[1].winner, null)
  assert.equal(initial[1].status, 'scheduled')
  assert.equal(initial[0].chase, 1)
  sql.exec(`INSERT INTO member_accounts(id,discord_id,username,avatar,verified_at,created_at)
    VALUES ('winner','123456789012345678','Fixture Member','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',1,1),
      ('pole','123456789012345679','Pole Member','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',1,1);
    INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at)
    VALUES ('cup','7','winner','Different display name',1),('cup','9','pole','Different pole display name',1);`)
  assert.equal((await publicGet()).schedule[0].profilePhoto,
    'https://cdn.discordapp.com/avatars/123456789012345678/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png?size=128')
  const withPhotos = (await publicGet()).schedule[0]
  assert.equal(withPhotos.poleProfilePhoto,
    'https://cdn.discordapp.com/avatars/123456789012345679/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png?size=128')
  assert.equal(Object.hasOwn(withPhotos, 'poleDiscordId'), false)
  sql.exec("UPDATE member_accounts SET deletion_requested=1 WHERE id IN ('winner','pole')")
  assert.equal((await publicGet()).schedule[0].profilePhoto, null)
  assert.equal((await publicGet()).schedule[0].poleProfilePhoto, null)
  assert.equal((await post('srh-1-11', '', { finishPosition: 2 })).status, 400)
  assert.equal((await post('srh-1-11', '', { date: '2026-02-30' })).status, 400)
  assert.equal((await post('srh-1-11', '', { date: '2026-03-08', time: '02:30' })).status, 400)
  assert.equal((await post('srh-1-11', '', {}, { authorized: false, logo })).status, 403)
  assert.equal((await post('srh-1-11', '', {}, { origin: 'https://other.example', logo })).status, 403)
  assert.equal((await post('srh-1-11', '', { eventName: 'Custom', date: '2026-09-20', time: '19:30', status: 'cancelled' }, { logo })).status, 200)

  const changed = (await publicGet()).schedule
  assert.equal(changed[0].eventName, 'Custom')
  assert.equal(changed[0].date, '2026-09-20')
  assert.equal(changed[0].time, '19:30')
  assert.equal(changed[0].status, 'completed')
  assert.equal(changed[0].eventStatus, 'cancelled')
  assert.equal(changed[0].winnerId, 7)
  assert.deepEqual([...groupCupEvents(changed).keys()], ['2026-08', '2026-09'])
  assert.equal((await publicGet('srh-2')).schedule[0].eventName, 'Other season')

  const firstLogo = changed[0].logoId!
  assert.equal((await publicLogo({ env, params: { id: firstLogo } })).status, 200)
  const revision = (await adminGet()).schedule[0].revision
  assert.equal((await post('srh-1-11', '', { eventName: 'Stale' }, { logo })).status, 409)
  sql.exec("UPDATE cup_events SET event_name='Source refreshed' WHERE id='srh-1-11'")
  assert.equal((await publicGet()).schedule[0].eventName, 'Custom')
  assert.equal((await post('srh-1-11', revision, { time: '19:30' }, { logo })).status, 200)
  const replaced = (await publicGet()).schedule[0]
  assert.equal(replaced.eventName, 'Source refreshed')
  assert.notEqual(replaced.logoId, firstLogo)
  assert.equal(assets.size, 1)
  const refreshed = (await adminGet()).schedule[0].revision
  assert.equal((await post('srh-1-11', refreshed, {}, { remove: true })).status, 200)
  assert.equal(assets.size, 0)
  assert.equal((await publicGet()).schedule[0].time, '20:00')

  assert.equal((await post('srh-1-12', '', { status: 'postponed' })).status, 200)
  assert.equal((await publicGet()).schedule[1].date, null)
  assert.equal(nextCupEvent((await publicGet()).schedule, Date.UTC(2026, 6, 1)), undefined)
  const postponed = (await adminGet()).schedule[1].revision
  assert.equal((await post('srh-1-12', postponed, { status: 'postponed', date: '2026-09-12' })).status, 200)
  const rescheduled = (await publicGet()).schedule
  assert.equal(nextCupEvent(rescheduled, Date.UTC(2026, 8, 12))?.eventId, 'srh-1-12')
  assert.equal(cupScheduleState(initial[1], Date.UTC(2026, 8, 12)), 'Awaiting results')
  sql.exec("DELETE FROM cup_events WHERE id='srh-1-12'")
  assert.equal((await adminGet()).missing[0].eventId, 'srh-1-12')
})

test('reads the race-entry number by participant ID and preserves leading zeroes', () => {
  const html = '{id:89819,rpid:6768127,driver_number:69,fp:1},{id:123,rpid:6768200,driver_number:"007",fp:2}'
  assert.deepEqual([...parseCupCarNumbers(html)], [[6768127, '69'], [6768200, '007']])
})
