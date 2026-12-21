import assert from 'node:assert/strict'
import test from 'node:test'
import { onRequest as memberStewarding } from '../functions/api/account/stewarding.js'
import { onRequest as attachment } from '../functions/admin/api/gt/evidence.js'
import { evidenceFile } from '../functions/_shared/gtEvidence.js'
import { hash, now } from '../functions/_shared/member-security.js'
import { database } from './review-database.mjs'
import { onRequest as admin } from '../functions/admin/api/gt/stewarding.js'
import { onRequestGet as publicDecisions } from '../functions/api/gt-stewarding.js'
import { onRequestPost as importRace } from '../functions/admin/api/gt/[[path]].js'
import { loadGt } from '../functions/api/gt.js'
import { classify, enrichParticipants } from '../functions/_shared/gtClassification.js'
import { scoreRows } from '../functions/_shared/gtRaceScoring.js'

const config = {
  positions: [
    { position: 1, points: 20 },
    { position: 2, points: 15 },
    { position: 3, points: 10 },
  ],
  poleBonus: 1,
  fastestLapBonus: 5,
  lapLedBonus: 1,
  mostLapsLedBonus: 2,
}
const source = [0, 1, 2, 3].map((i) => ({
  display_name: 'Test Driver ' + i,
  cust_id: 1500 + i,
  car_number: '0' + i,
  car_class_id: 1,
  finish_position: i,
  interval: i * 30000,
  class_interval: i * 30000,
  laps_complete: 20,
}))
const raw = { data: { session_results: [{ simsession_name: 'RACE', results: source }] } }
const drivers = source.map((r, i) => ({
  driver: r.display_name,
  customerId: r.cust_id,
  overallPosition: i + 1,
  start: i + 1,
  classKey: i === 3 ? 'test-other' : 'test-open',
  laps: 20,
  lapsLed: i === 0 ? 11 : i === 1 ? 7 : 2,
  incidents: 0,
  bestLapTime: 910000 + i * 500,
  status: 'Running',
  interval: String(16000000 + i * 30000),
  team: 'Team ' + i,
  car: 'Test car',
  penalty: 0,
}))
const original = enrichParticipants(scoreRows(drivers, config), raw)
const effect = (kind, amount = 0, driverKey = 'id:1500') => ({ driverKey, kind, amount })
const row = (rows, id) => rows.find((r) => r.key === 'id:' + id)

test('Cumulative exact timing, unmeasured lap gaps, stable ties, unaffected classes and independent deductions', () => {
  const originalJson = JSON.stringify(original)
  const tied = classify(original, [effect('time', 3)], config)
  assert.equal(row(tied, 1500).overallPosition, 1)
  const changed = classify(
    original,
    [effect('time', 5), effect('time', 5), effect('points', 7)],
    config,
  )
  assert.equal(row(changed, 1500).overallPosition, 4)
  assert.equal(row(changed, 1500).classPosition, 3)
  assert.equal(row(changed, 1500).fastestLap, true)
  assert.equal(row(changed, 1500).total, 10 + 1 + 5 + 1 + 2 - 7)
  assert.equal(row(changed, 1503).racePoints, 20)
  assert.equal(row(classify(original, [effect('time', 5)], config), 1500).overallPosition, 2)
  assert.equal(JSON.stringify(original), originalJson)
  for (const kind of ['warning', 'reprimand', 'no_action', 'served', 'other'])
    assert.equal(row(classify(original, [effect(kind)], config), 1500).total, original[0].total)
  const lapped = original.map((r) => (r.key === 'id:1503' ? { ...r, laps: 19, timing: null } : r))
  assert.equal(row(classify(lapped, [effect('time', 120)], config), 1503).overallPosition, 4)
  const missing = original.map((r) => ({ ...r, timing: null }))
  assert.throws(() => classify(missing, [effect('time', 5)], config), /Exact finish intervals/)
  assert.equal(row(classify(missing, [effect('dsq')], config), 1500).classPosition, null)
  const supplemented = enrichParticipants(scoreRows(drivers, config), {
    ...raw,
    grr_finish_timing: {
      reference: 'race_start',
      unit: 'seconds',
      source: 'finish line clock',
      entries: drivers.map((d, i) => ({
        customerId: d.customerId,
        laps: d.laps,
        elapsed: 1000 + i * 3,
      })),
    },
  })
  assert.equal(row(classify(supplemented, [effect('time', 5)], config), 1500).overallPosition, 2)
})

test('A timed finisher can fall behind a car on fewer laps when they share a finish clock', () => {
  const race = original.map((r, i) => ({
    ...r,
    laps: i === 0 ? 20 : 19,
    verifiedElapsed: 12000000 + i * 30000,
    timing: null,
  }))
  const result = classify(race, [effect('time', 6)], config)
  assert.deepEqual(result.map((r) => r.customerId), [1501, 1500, 1502, 1503])
  assert.equal(row(result, 1500).interval, row(result, 1502).interval)
  assert.equal(row(result, 1500).classPosition, 2)
  assert.equal(row(result, 1501).racePoints, 20)
  const retired = race.map((r, i) => i ? { ...r, status: 'Disconnected' } : r)
  assert.equal(row(classify(retired, [effect('time', 20)], config), 1500).overallPosition, 1)
})
test('An imported disqualification on a different lap retains its classification and awards during a time penalty', () => {
  const race = original.map((r) =>
    r.key === 'id:1502' || r.key === 'id:1503'
      ? { ...r, laps: 19, timing: null, status: r.key === 'id:1502' ? 'Disqualified' : r.status }
      : r,
  )
  const classified = classify(race, [effect('time', 60)], config)
  assert.equal(row(classified, 1500).classPosition, 2)
  assert.equal(row(classified, 1501).classPosition, 1)
  assert.equal(row(classified, 1501).racePoints, 20)
  assert.equal(row(classified, 1500).fastestLap, row(race, 1500).fastestLap)
  for (const [key, value] of Object.entries(row(race, 1502)))
    assert.deepEqual(row(classified, 1502)[key], value, key)
  assert.throws(
    () => classify(race, [effect('time', 60, 'id:1503')], config),
    /disqualification already recorded/,
  )
  assert.throws(() => classify(race, [effect('dsq')], config), /disqualification already recorded/)
  assert.equal(
    row(classify(race, [effect('points', 5)], config), 1500).total,
    row(race, 1500).total - 5,
  )
})

const origin = 'https://www.grassrootsracing.org'
async function fixture(t) {
  const { sqlite, db } = database()
  t.after(() => sqlite.close())
  sqlite.exec(`INSERT INTO gt_seasons(id,name,status,drop_weeks,drop_start_round) VALUES('steward-test','Steward test','active',1,1);
 INSERT INTO gt_season_classes(season_id,class_key,label,sort_order) VALUES ('steward-test','test-open','Open',1),('steward-test','test-other','Other',2);
 INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps,status) VALUES('event-a','steward-test',1,'2026-01-04','First track',20,'scheduled'),
 ('event-b','steward-test',2,'2026-01-11','Second track',20,'scheduled')`)
  sqlite
    .prepare('INSERT INTO gt_format_points_configs(season_id,format_key,config_json) VALUES(?,?,?)')
    .run('steward-test', 'standard', JSON.stringify(config))
  const env = { INDYCAR_DB: db }
  const ctx = (path, body) => ({
    env,
    data: { memberAdmin: { id: 'admin', permission: 'admin', discord_id: 'test' } },
    waitUntil: () => {},
    request: new Request(
      origin + path,
      body
        ? {
            method: 'POST',
            headers: { Origin: origin, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {},
    ),
  })
  const publish = async (items = drivers, rawJson = raw) =>
    importRace(
      ctx('/admin/api/gt', {
        action: 'publishResults',
        seasonId: 'steward-test',
        eventId: 'event-a',
        drivers: items,
        rawJson,
        preview: { subsessionId: 123 },
      }),
    )
  const imported = await publish()
  assert.equal(imported.status, 200, await imported.clone().text())
  const post = async (body) => {
    const response = await admin(
      ctx('/admin/api/gt/stewarding', {
        eventId: 'event-a',
        version: sqlite
          .prepare("SELECT classification_version v FROM gt_events WHERE id='event-a'")
          .get().v,
        requestId: crypto.randomUUID(),
        ...body,
      }),
    )
    return { code: response.status, ...(await response.json()) }
  }
  const publicGet = async (query) => {
    const res = await publicDecisions(ctx('/api/gt-stewarding?' + query))
    return { code: res.status, ...(await res.json()) }
  }
  const publicGt = async () => await (await loadGt(ctx('/api/gt?season=steward-test'))).json()
  const fields = (ticket, kind = 'points', amount = 8) => ({
    driverKey: 'id:1500',
    ticket,
    kind,
    amount,
    from: 'The Stewards',
    to: '',
    issuedAt: '2026-01-04T15:01:00Z',
    incidentTime: '08:25',
    session: 'Race',
    fact: 'Test fact',
    infringement: 'Test infringement',
    reason: 'Test reason',
    stewards: ['Blake Doyle'],
  })
  const submit = async (body) => {
    const preview = await post({ ...body, preview: true })
    assert.equal(preview.code, 200, preview.error)
    return post({ ...body, token: preview.token })
  }
  return { ctx, sqlite, db, post, publicGet, publicGt, fields, submit, publish }
}

test('Existing drafts preview and publish from a corrected mixed-lap order with missing lap-down intervals', async (t) => {
  const { post, sqlite, publicGt, publish, fields } = await fixture(t)
  // The last car on 19 laps has no interval. The two 20-lap cars have a
  // common class clock; one was moved behind a lapped car in race control.
  const laps = [20, 20, 19, 19]
  const raceSource = source.map((r, i) => ({
    ...r, laps_complete: laps[i], interval: -1, class_interval: i < 2 ? i * 30000 : -1,
  }))
  const raceRows = drivers.map((r, i) => ({
    ...r, overallPosition: [1, 3, 2, 4][i], laps: laps[i],
  }))
  assert.equal((await publish(raceRows, { session_results: [{ simsession_name: 'RACE', results: raceSource }] })).status, 200)
  for (let i = 0; i < 7; i++) {
    const saved = await post({
      action: 'draft', id: crypto.randomUUID(),
      fields: { ...fields(String(i + 1), 'time', 1), incidentTime: '00:0' + i, driverKey: i === 6 ? 'id:1503' : 'id:1500' },
    })
    assert.equal(saved.code, 200, saved.error)
  }
  const tickets = () => sqlite.prepare('SELECT * FROM gt_steward_decisions ORDER BY id').all()
  const before = tickets()
  const preview = await post({ action: 'publishAll', preview: true })
  assert.equal(preview.code, 200, preview.error)
  assert.deepEqual(tickets(), before)
  assert.deepEqual(preview.impact.proposed.map((r) => r.customerId), [1502, 1501, 1500, 1503])
  const submit = await post({ action: 'publishAll', token: preview.token })
  assert.equal(submit.code, 200, submit.error)
  assert.deepEqual(tickets().map((r) => r.id), before.map((r) => r.id))
  assert.ok(tickets().every((r) => r.status === 'published'))
  const overall = (await publicGt()).events[0].sessions[0].rows
  assert.deepEqual(overall.map((r) => r.driver), preview.impact.proposed.map((r) => r.driver))
  assert.equal(overall[2].timeSeconds, 6)
  assert.equal(overall[3].timeSeconds, 1)
})
test('Submit all previews one race, validates every draft and atomically publishes each decision once', async (t) => {
  const { post, ctx, sqlite, fields, publicGet, publicGt } = await fixture(t)
  const first = { action: 'draft', id: crypto.randomUUID(), fields: fields('B-1', 'time', 5) }
  const second = {
    action: 'draft',
    id: crypto.randomUUID(),
    fields: fields('B-2', 'points', 4),
    privateInfo: { notes: 'private batch note' },
  }
  const preview = () => post({ action: 'publishAll', preview: true })
  sqlite
    .prepare('UPDATE gt_steward_settings SET announcements=? WHERE id=1')
    .run(JSON.stringify({ publish: true }))
  assert.match((await preview()).error, /no saved drafts/i)
  assert.equal((await post(first)).code, 200)
  assert.equal((await post({ ...second, fields: { ...second.fields, reason: '' } })).code, 200)
  assert.match((await preview()).error, /B-2.*Reason/)
  assert.equal((await publicGet('id=' + first.id)).code, 404)
  const other = await importRace(
    ctx('/admin/api/gt', {
      action: 'publishResults',
      seasonId: 'steward-test',
      eventId: 'event-b',
      drivers,
      rawJson: raw,
      preview: { subsessionId: 124 },
    }),
  )
  assert.equal(other.status, 200)
  assert.equal(
    (
      await post({
        ...first,
        id: crypto.randomUUID(),
        fields: fields('OTHER'),
        eventId: 'event-b',
        version: sqlite
          .prepare("SELECT classification_version FROM gt_events WHERE id='event-b'")
          .get().classification_version,
      })
    ).code,
    200,
  )
  assert.equal((await post(second)).code, 200)
  const stale = await preview()
  assert.equal(stale.code, 200, stale.error)
  assert.deepEqual(new Set(stale.tickets.map((t) => t.id)), new Set([first.id, second.id]))
  assert.equal((await post({ ...first, fields: { ...first.fields, amount: 6 } })).code, 200)
  assert.match(
    (await post({ action: 'publishAll', token: stale.token, confirmAdditional: true })).error,
    /preview/i,
  )
  const ready = await preview()
  assert.equal(ready.code, 200, ready.error)
  assert.deepEqual(ready.overlaps.sort(), ['B-1', 'B-2'])
  assert.equal(row(ready.impact.proposed, 1500).timeSeconds, 6)
  assert.equal(row(ready.impact.proposed, 1500).deduction, 4)
  const send = { action: 'publishAll', token: ready.token, requestId: crypto.randomUUID() }
  assert.match((await post(send)).error, /overlapping/i)
  const approved = { ...send, confirmAdditional: true }
  sqlite.exec(
    "CREATE TEMP TRIGGER fail_version BEFORE INSERT ON gt_steward_versions WHEN json_extract(NEW.document,'$.ticket')='B-2' BEGIN SELECT RAISE(ABORT,'test version failure'); END",
  )
  assert.notEqual((await post(approved)).code, 200)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM gt_steward_versions').get().n, 0)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM gt_steward_adjustments').get().n, 0)
  assert.equal(
    sqlite.prepare("SELECT count(*) n FROM gt_steward_decisions WHERE status='draft'").get().n,
    3,
  )
  assert.equal(sqlite.prepare('SELECT count(*) n FROM gt_steward_deliveries').get().n, 0)
  sqlite.exec('DROP TRIGGER fail_version')
  assert.equal((await post(approved)).code, 200)
  assert.equal((await post(approved)).code, 200)
  assert.equal(
    sqlite.prepare("SELECT count(*) n FROM gt_steward_audit WHERE action='publish'").get().n,
    2,
  )
  assert.equal(
    sqlite.prepare('SELECT count(*) n FROM gt_steward_versions WHERE revision=1').get().n,
    2,
  )
  assert.equal(
    sqlite.prepare("SELECT status FROM gt_steward_decisions WHERE ticket='OTHER'").get().status,
    'draft',
  )
  assert.equal(
    sqlite.prepare("SELECT classification_official FROM gt_events WHERE id='event-a'").get()
      .classification_official,
    0,
  )
  const deliveries = sqlite.prepare('SELECT id,embed FROM gt_steward_deliveries').all()
  assert.equal(deliveries.length, 2)
  assert.deepEqual(
    new Set(deliveries.map((d) => JSON.parse(d.embed).url)),
    new Set([first, second].map((d) => origin + '/pages/gt-stewarding/' + d.id)),
  )
  const publicTicket = await publicGet('id=' + second.id)
  assert.equal(publicTicket.document.ticket, 'B-2')
  assert.doesNotMatch(JSON.stringify(publicTicket), /private batch note/)
  const gt = await publicGt()
  for (const change of ready.impact.changes) {
    assert.equal(
      gt[change.type][change.group].find((entry) => entry.driver === change.name).points,
      change.to.points,
    )
  }
  assert.equal((await post({ action: 'official', confirm: true })).code, 200)
})

test('Drafts, stale previews, team carry-over outside drops, amendments, DSQ promotion, immutable versions and lifecycle', async (t) => {
  const { post, ctx, sqlite, publicGet, publicGt, fields, submit, publish } = await fixture(t)
  const id = crypto.randomUUID(),
    body = {
      id,
      fields: fields('0004'),
      privateInfo: { notes: 'private test note', video: 'https://example.org/private' },
    }
  assert.equal(
    (await admin({ ...ctx('/admin/api/gt/stewarding?event=event-a'), data: {} })).status,
    403,
  )
  assert.equal((await post({ ...body, action: 'draft' })).code, 200)
  assert.equal((await publicGet('id=' + id)).code, 404)
  assert.notEqual((await post({ action: 'official', confirm: true })).code, 200)
  const a = await post({ ...body, action: 'publish', preview: true })
  assert.equal(a.code, 200, a.error)
  assert.equal((await post({ ...body, action: 'draft' })).code, 200)
  assert.notEqual((await post({ ...body, action: 'publish', token: a.token })).code, 200)
  const requestId = crypto.randomUUID(),
    decision = { ...body, action: 'publish', requestId }
  const preview = await post({ ...decision, preview: true })
  assert.equal(preview.code, 200, preview.error)
  assert.equal((await post({ ...decision, token: preview.token })).code, 200)
  assert.equal((await post({ ...decision, token: preview.token })).code, 200)
  const publicVersion = await publicGet('id=' + id)
  assert.equal(publicVersion.document.ticket, '0004')
  assert.equal(publicVersion.document.carNumber, '00')
  assert.doesNotMatch(JSON.stringify(publicVersion), /private test note|example.org\/private/)
  let gt = await publicGt()
  assert.equal(gt.season.provisional, true)
  assert.equal(gt.standings['test-open'].find((r) => r.driver === 'Test Driver 0').points, -8)
  assert.equal(gt.teamStandings['test-open'].find((r) => r.driver === 'Team 0').points, 21)
  assert.notEqual(
    (
      await post({
        ...decision,
        id: crypto.randomUUID(),
        requestId: crypto.randomUUID(),
        preview: true,
      })
    ).code,
    200,
  )
  const amend = await submit({
    ...body,
    action: 'amend',
    fields: fields('0004', 'dsq', 0),
    changeReason: 'Review',
  })
  assert.equal(amend.code, 200, amend.error)
  gt = await publicGt()
  const rows = gt.events[0].sessions[1].rows
  assert.equal(rows[0].driver, 'Test Driver 1')
  assert.equal(rows[0].fastestLap, 1)
  assert.equal(rows[0].pole, 1)
  assert.equal(rows.at(-1).position, 'DSQ')
  assert.equal(rows.at(-1).total, 0)
  assert.equal((await publicGet('id=' + id)).versions.length, 2)
  assert.equal((await post({ action: 'official', confirm: true })).code, 200)
  assert.equal((await publicGt()).season.provisional, false)
  assert.equal((await publish()).status, 200)
  assert.equal((await publish(drivers.slice(1))).status, 409)
  assert.notEqual(
    (await post({ ...body, action: 'rescind', changeReason: 'Appeal', preview: true })).code,
    200,
  )
  assert.notEqual((await post({ action: 'reopen', changeReason: '' })).code, 200)
  assert.equal((await post({ action: 'reopen', changeReason: 'Appeal review' })).code, 200)
  assert.equal((await publish(drivers.slice(1))).status, 409)
  assert.equal((await publish()).status, 200)
  assert.equal((await publicGt()).events[0].sessions[1].rows.at(-1).position, 'DSQ')
  assert.equal(
    (await submit({ ...body, action: 'rescind', changeReason: 'Appeal upheld' })).code,
    200,
  )
  assert.equal((await publicGt()).events[0].sessions[1].rows[0].driver, 'Test Driver 0')
  assert.equal((await publicGet('id=' + id)).versions.length, 3)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM gt_steward_adjustments').get().n, 0)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM gt_steward_import_history').get().n, 1)
  assert.equal(
    sqlite.prepare('SELECT count(*) n FROM gt_steward_settings,json_each(roster)').get().n,
    7,
  )
})
test('Private evidence, later driver claims, appeal ownership, and independent delivery retry', async (t) => {
  const { ctx, db, sqlite, post, publicGt, fields, submit, publicGet } = await fixture(t)
  const id = crypto.randomUUID(),
    decision = { id, fields: fields('0091') }
  await post({ ...decision, action: 'draft' })
  const objects = new Map(),
    env = {
      INDYCAR_DB: db,
      GALLERY_BUCKET: {
        put: async (k, v) => objects.set(k, v),
        get: async (k) => (objects.has(k) ? { body: objects.get(k) } : null),
        delete: async (k) => objects.delete(k),
      },
    }
  const attachments = (query, body, headers = {}) =>
    attachment({
      ...ctx('/'),
      env,
      request: new Request(origin + '/admin/api/gt/evidence?decision=' + id + query, {
        method: 'POST',
        headers: { Origin: origin, ...headers },
        body,
      }),
    })
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])
  const upload = await attachments('&name=local-test.png', bytes, {
    'Content-Length': String(bytes.length),
    'Content-Type': 'image/png',
  })
  assert.equal(upload.status, 200)
  const image = (await upload.json()).id
  assert.equal((await evidenceFile(env, image, true)).status, 404)
  assert.equal((await attachments('&id=' + image + '&public=1')).status, 200)
  assert.equal((await evidenceFile(env, image, true)).status, 404)
  const config = await (await admin(ctx('/admin/api/gt/stewarding?season=steward-test'))).json()
  assert.equal(
    (
      await post({
        action: 'settings',
        eventId: undefined,
        version: config.settings.version,
        roster: config.settings.roster,
        sponsor: '',
        announcements: { publish: true },
      })
    ).code,
    200,
  )
  assert.equal((await submit({ ...decision, action: 'publish' })).code, 200)
  assert.equal((await evidenceFile(env, image, true)).status, 200)
  assert.equal((await publicGet('id=' + id)).files.length, 1)
  await attachments('&id=' + image + '&remove=1')
  assert.equal(objects.size, 0)
  const when = now()
  sqlite
    .prepare(
      'INSERT INTO member_accounts(id,discord_id,username,verified_at,next_sync,created_at) VALUES(?,?,?,?,?,?)',
    )
    .run('test-account', '123456789012345679', 'Test', when, when + 400, when)
  sqlite
    .prepare('INSERT INTO member_sessions VALUES(?,?,?,?,?)')
    .run(await hash('test-session'), 'test-account', 'member', when, when + 600)
  const account = async (body) =>
    memberStewarding({
      env,
      request: new Request(origin + '/api/account/stewarding', {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          Cookie: '__Host-grr-member=test-session',
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    })
  assert.equal((await (await account()).json()).rows.length, 0)
  assert.equal((await account({ id, revision: 1, statement: 'Example appeal' })).status, 409)
  sqlite
    .prepare('INSERT INTO member_driver_links VALUES(?,?,?,?,?)')
    .run('gt', '1500', 'test-account', 'Test Driver 0', when)
  const claimed = await (await account()).json()
  assert.equal(claimed.rows[0].document.ticket, '0091')
  assert.equal(claimed.activity[0].status, 'published')
  const before = await publicGt()
  assert.equal((await account({ id, revision: 1, statement: 'Example appeal' })).status, 200)
  assert.equal((await account({ id, revision: 1, statement: 'Duplicate' })).status, 409)
  assert.deepEqual((await publicGt()).standings, before.standings)
  assert.notEqual((await post({ action: 'official', confirm: true })).code, 200)
  const appeal = sqlite.prepare('SELECT id FROM gt_steward_appeals').get()
  assert.equal(
    (await post({ action: 'resolveAppeal', id, appealId: appeal.id, changeReason: 'Reviewed' }))
      .code,
    200,
  )
  assert.equal(
    (await submit({ ...decision, action: 'rescind', changeReason: 'Appeal upheld' })).code,
    200,
  )
  assert.equal((await (await account()).json()).activity[0].status, 'rescinded')
  const delivery = sqlite.prepare('SELECT id,status FROM gt_steward_deliveries').get()
  assert.equal(delivery.status, 'failed')
  assert.equal((await post({ action: 'retry', deliveryId: delivery.id })).code, 200)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM gt_steward_versions').get().n, 2)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM gt_steward_adjustments').get().n, 0)
})

test('Migration classifies only existing results and labels its audit actor', (t) => {
  const { sqlite } = database((sql, file) => {
    if (!file.startsWith('0038_')) return
    sql.exec(
      "INSERT INTO gt_seasons(id,name,status) VALUES('historic','Historic','archived'); INSERT INTO gt_season_classes(season_id,class_key,label) VALUES('historic','h','H'); INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps) VALUES('past','historic',1,'2026-01-01','Track',1),('future','historic',2,'2026-01-10','Track',1); INSERT INTO gt_imports(id,season_id,event_id,filename,raw_json) VALUES('old','historic','past','test','{}'); INSERT INTO gt_results(import_id,season_id,event_id,customer_id,driver_name,class_key,class_position,overall_position) VALUES('old','historic','past',1,'Test','h',1,1)",
    )
  })
  t.after(() => sqlite.close())
  assert.deepEqual(
    sqlite
      .prepare(
        "SELECT classification_official AS flag FROM gt_events WHERE season_id='historic' ORDER BY id",
      )
      .all()
      .map((r) => r.flag),
    [0, 1],
  )
  assert.equal(
    sqlite.prepare("SELECT actor FROM gt_steward_audit WHERE event_id='past'").get().actor,
    'migration:0038',
  )
  assert.equal(
    sqlite.prepare("SELECT count(*) n FROM gt_steward_original_rows WHERE event_id='past'").get().n,
    1,
  )
})
