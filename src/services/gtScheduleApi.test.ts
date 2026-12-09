import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import test from 'node:test'
import { loadGt } from '../../functions/api/gt.js'
import { onRequest as manageLogo } from '../../functions/admin/api/gt/schedule-logo.js'
import { onRequestGet as publicLogo } from '../../functions/api/gt-logo/[id].js'
import { onRequestPost as gtAdminPost } from '../../functions/admin/api/gt/[[path]].js'
import type { GtSchedulePayload } from '../types/gtSchedule.ts'

test('GT schedule honors respect season classes, official results, and public avatars', async (t) => {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec('PRAGMA foreign_keys=OFF')
  for (const migration of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
    if (!migration.startsWith('0037_')) sql.exec(readFileSync('migrations/' + migration, 'utf8'))
  }
  sql.exec(`INSERT INTO gt_seasons(id,name,status) VALUES ('current','Current','active'),('past','Past','archived');
    INSERT INTO gt_season_classes(season_id,class_key,label,sort_order) VALUES
      ('current','gtp','Prototype',2),('current','gt3-am','GT3',1),('past','gt3-pro','Pro',1);
    INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps,status,race_format) VALUES
      ('completed','current',1,'2026-01-01','Track One',20,'completed','standard'),
      ('scheduled','current',2,'2026-02-01','Track Two',40,'scheduled','endurance'),
      ('archived','past',1,'2025-01-01','Track One',20,'completed','standard');
    INSERT INTO gt_imports(id,season_id,event_id,filename,raw_json) VALUES
      ('import','current','completed','completed.json','{}'),
      ('pending','current','scheduled','pending.json','{}'),
      ('old','past','archived','archived.json','{}');
    INSERT INTO gt_results(import_id,season_id,event_id,customer_id,driver_name,class_key,class_position,overall_position,start_position,pole) VALUES
      ('import','current','completed',492142,'Raw Name','gt3-am',1,3,4,0),
      ('import','current','completed',102,'Pole Driver','gt3-am',2,4,3,1),
      ('import','current','completed',103,'Prototype Driver','gtp',1,1,1,1),
      ('import','current','completed',104,'Unassigned Class','gt3-pro',1,2,2,1),
      ('pending','current','scheduled',103,'Unpublished Driver','gtp',1,1,1,1),
      ('old','past','archived',105,'Archived Driver','gt3-pro',1,1,1,1);
    INSERT INTO member_accounts(id,discord_id,username,avatar,verified_at,created_at) VALUES
      ('pole','123456789012345678','Member','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',1,1),
      ('winner','123456789012345679','Winner','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',1,1);
    INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at) VALUES
      ('gt','102','pole','Different display name',1),('gt','492142','winner','Winner',1);
    UPDATE member_accounts SET deletion_requested=1 WHERE id='winner';`)
  // The fixture includes an orphan result produced under the legacy schema.
  sql.exec(readFileSync('migrations/0037_gt_custom_classes.sql', 'utf8'))
  type Query = { all: () => Promise<{ results: unknown[] }> }
  const db = {
    prepare(query: string) {
      const statement = sql.prepare(query)
      const bound = (values: SQLInputValue[]) => ({
        async first() { return statement.get(...values) },
        async all() { return { results: statement.all(...values) } },
      })
      return { ...bound([]), bind: (...values: SQLInputValue[]) => bound(values) }
    },
    batch: (queries: Query[]) => Promise.all(queries.map((query) => query.all())),
  }
  const get = async (params = ''): Promise<GtSchedulePayload> => {
    const response = await loadGt({
      env: { INDYCAR_DB: db },
      request: new Request('https://www.grassrootsracing.org/api/gt?view=schedule&honors=1' + params),
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const current = await get()
  assert.deepEqual(current.classes.map(({ label }) => label), ['GT3', 'Prototype'])
  const [completed, scheduled] = current.schedule
  assert.equal(completed.format, 'standard')
  assert.equal(scheduled.format, 'endurance')
  assert.deepEqual(completed.honors['gt3-am'], {
    winner: { name: 'Nathan Palmer3', photo: null },
    pole: { name: 'Pole Driver', photo: 'https://cdn.discordapp.com/avatars/123456789012345678/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png?size=128' },
  })
  assert.equal(completed.honors.gtp.pole?.name, 'Prototype Driver')
  assert.equal(completed.honors['gt3-pro'], undefined)
  assert.deepEqual(scheduled.honors, {})
  const archived = await get('&season=past')
  assert.deepEqual(archived.classes.map(({ key }) => key), ['gt3-pro'])
  assert.equal(archived.schedule[0].honors['gt3-pro'].winner?.name, 'Archived Driver')

  await t.test('logos stay tied to their race through upload, replacement, removal and deletion', async () => {
    const assets = new Map<string, Uint8Array>()
    const env = { INDYCAR_DB: db, GALLERY_BUCKET: {
      async put(key: string, bytes: Uint8Array) { assets.set(key, bytes) },
      async get(key: string) {
        const body = assets.get(key)
        return body && { body, httpEtag: '"gt-logo"' }
      },
      async delete(key: string) { assets.delete(key) },
    } }
    const admin = { memberAdmin: { id: 'admin', permission: 'admin' } }
    const url = 'https://www.grassrootsracing.org/admin/api/gt/schedule-logo?event=scheduled'
    const logo = new Blob([Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAD8D+JaQAA3AAAAAA', 'base64')], { type: 'image/webp' })
    const post = (previous = '', file: Blob | null = logo, data: object = admin) => {
      const body = new FormData()
      body.set('previousLogo', previous)
      if (file) body.set('logo', file, 'logo.webp')
      else body.set('removeLogo', 'true')
      return manageLogo({ env, data, request: new Request(url, { method: 'POST', body }) })
    }
    const lookup = (id: string) => publicLogo({ env, params: { id } })
    assert.equal((await post('', logo, {})).status, 403)
    assert.equal((await post('', new Blob(['invalid'], { type: 'image/webp' }))).status, 400)
    assert.equal(assets.size, 0)

    const first = await post()
    assert.equal(first.status, 200)
    const { logoId } = await first.json()
    assert.equal((await get()).schedule[1].logoId, logoId)
    assert.equal((await lookup(logoId)).headers.get('Content-Type'), 'image/webp')
    sql.exec("UPDATE gt_seasons SET status='draft' WHERE id='current'")
    assert.equal((await lookup(logoId)).status, 404)
    assert.equal((await manageLogo({ env, data: admin, request: new Request(url) })).status, 200)
    sql.exec("UPDATE gt_seasons SET status='active' WHERE id='current'")
    assert.equal((await post()).status, 409)

    const replacement = await post(logoId)
    assert.equal(replacement.status, 200)
    const { logoId: newId } = await replacement.json()
    assert.equal(assets.has('gt-schedule/' + logoId), false)
    assert.equal((await lookup(logoId)).status, 404)
    assert.equal((await lookup(newId)).status, 200)
    assert.equal((await post(newId, null)).status, 200)
    assert.equal((await get()).schedule[1].logoId, null)
    assert.equal(assets.size, 0)

    assert.equal((await post()).status, 200)
    const removed = await gtAdminPost({ env, request: new Request(url, {
      method: 'POST', body: JSON.stringify({ action: 'deleteEvent', eventId: 'scheduled' }),
    }) })
    assert.equal(removed.status, 200)
    assert.equal(assets.size, 0)
    assert.equal((await get()).schedule.length, 1)
  })
})
