import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { calculateWrapped, priorDate, rivalries, standings } from '../functions/_shared/wrapped-stats.js'
import { wrappedSource } from '../functions/_shared/wrapped-source.js'
import { previewPng } from '../functions/_shared/wrapped-social.js'
import { onRequest as administer } from '../functions/admin/api/wrapped/index.js'
import { onRequest as serve } from '../functions/api/wrapped/[[path]].js'
import { onRequest as middleware } from '../functions/_middleware.js'
import { hash } from '../functions/_shared/member-security.js'

const config = { start: '2026-01-01', cutoff: '2026-08-01', categories: ['performance','rankings','rivals','history'],
  enabled: ['performance','rankings','rivals','history'], minimum: 1, rivalMinimum: 5, personalityMinimum: 5,
  release: '', campaignEnd: '', headline: '', description: '', theme: 'grid' }
const row = (driver, extra = {}) => ({ driver, name: driver, league: 'cup', event: 'race1', season: '1', seasonName: 'Season 1',
  date: '2026-04-01', track: 'Daytona', finish: 2, laps: 100, ...extra })

test('GT rivalry uses event, historical season, and dynamic class, including midseason changes', () => {
  const rows = Array.from({ length: 10 }, (_, i) => [
    row('a', { event: String(i), league: 'gt', classKey: i < 5 ? 'gold' : 'silver', finish: 1 }),
    row('b', { event: String(i), league: 'gt', classKey: 'gold', finish: 2 }),
    row('c', { event: String(i), league: 'gt', classKey: 'bronze', finish: 1 }),
    row('d', { event: String(i), league: 'gt', season: 'other', classKey: 'gold', finish: 1 }),
  ]).flat()
  const rivals = [...rivalries(rows).values()]
  assert.deepEqual(rivals.map(({ overall }) => [overall.other.driver, overall.races]), [['b', 5], ['a', 5]])
  const data = calculateWrapped(rows, config)
  const a = data.drivers.find((driver) => driver.id === 'a')
  assert.equal(a.slides.find((slide) => slide.title === 'Best finish this year').rows[0].value, 'P1 in class')
  assert.match(a.slides.find((slide) => slide.title === 'Biggest rival this year').detail, /5 of 5 shared same-class/)
  assert.deepEqual([...rivalries(rows.filter((entry) => entry.driver === 'a' || entry.driver === 'c')).values()], [])
})

test('annual story pools seasons, labels league results, and presents one rival from valid yearly encounters', () => {
  const rows = Array.from({ length: 6 }, (_, index) => [
    row('corey', { event: 'cup-' + index, season: index < 3 ? 'winter' : 'regular', finish: index < 3 ? 8 : 3, track: index === 3 ? 'Daytona' : 'Michigan' }),
    row('rival', { event: 'cup-' + index, season: index < 3 ? 'winter' : 'regular', finish: index < 3 ? 9 : 4 }),
    row('corey', { event: 'gt-' + index, league: 'gt', classKey: 'gtp', className: 'GTP', finish: 14 }),
    row('other', { event: 'gt-' + index, league: 'gt', classKey: 'gt3-am', finish: 13 }),
  ]).flat()
  rows.push(row('corey', { event: 'historic', date: '2025-08-01', finish: 1 }))
  const { slides } = calculateWrapped(rows, config).drivers.find((driver) => driver.id === 'corey')
  const finishes = slides.find((item) => item.title === 'Best finishes by league')
  assert.deepEqual(finishes.rows.map(({ label, value }) => [label, value]), [['Cup Series','P3'],['GT League','P14 in class']])
  assert.match(finishes.rows[0].detail, /3 podiums/)
  assert.match(finishes.rows[1].detail, /GTP/)
  assert.deepEqual(slides.filter((item) => item.title === 'Biggest rival this year').map((item) => item.value), ['rival'])
  assert.match(slides.find((item) => item.title === 'Biggest rival this year').detail, /6 of 6 shared races/)
  assert.equal(slides[0].title, 'Your GRR Wrapped')
  assert.equal(slides.find((item) => item.title === 'Race starts').value, '12')
  assert.equal(slides.filter((item) => /finish/i.test(item.title)).length, 1)
})

test('overall rivalry combines valid meetings across leagues and the next card shows up to two rivals per league', () => {
  const rows = Array.from({ length: 6 }, (_, i) => [
    row('subject', { event: 'cup-' + i, finish: 3 }),
    row('across', { event: 'cup-' + i, finish: 4 }),
    row('cup rival', { event: 'cup-' + i, finish: 2 }),
    row('cup third', { event: 'cup-' + i, finish: 5 }),
    row('subject', { event: 'gt-' + i, league: 'gt', classKey: 'gold', finish: 3 }),
    row('across', { event: 'gt-' + i, league: 'gt', classKey: 'gold', finish: 4 }),
    row('gt rival', { event: 'gt-' + i, league: 'gt', classKey: 'gold', finish: 2 }),
    row('other class', { event: 'gt-' + i, league: 'gt', classKey: 'silver', finish: 3 }),
  ]).flat()
  const slides = calculateWrapped(rows, config).drivers.find((driver) => driver.id === 'subject').slides
  const index = slides.findIndex((item) => item.title === 'Biggest rival this year')
  assert.equal(slides[index].value, 'across')
  assert.match(slides[index].detail, /12 of 12 shared races/)
  const breakdown = slides[index + 1]
  assert.equal(breakdown.title, 'Rivals by league')
  assert.deepEqual(breakdown.rows.map(({ label, value }) => [label, value]), [
    ['Cup Series', 'across'], ['Cup Series', 'cup rival'], ['GT League', 'across'], ['GT League', 'gt rival'],
  ])
})

test('annual detail lists wins, repeat finishes, league laps, and comparable GT comeback positions', () => {
  const source = [
    row('driver', { event: 'old-cup', finish: 1, start: 9, track: 'First Circuit', date: '2026-02-01', laps: 40 }),
    row('driver', { event: 'new-cup', finish: 1, start: 4, track: 'Latest Circuit', date: '2026-03-01', laps: 60 }),
    row('driver', { event: 'gt', league: 'gt', classKey: 'gold', finish: 1, start: 11, overallFinish: 8, laps: 20 }),
  ]
  const { slides } = calculateWrapped(source, config).drivers[0]
  assert.equal(slides[0].title, 'Your GRR Wrapped')
  assert.deepEqual(slides.find((item) => item.title === 'Laps completed').bars.map((item) => item.value), [100, 20])
  assert.equal(slides.find((item) => item.title === 'Races won').rows.length, 3)
  assert.match(slides.find((item) => item.title === 'Best finishes by league').rows[0].detail, /2 times, most recently at Latest Circuit/)
  assert.deepEqual(slides.find((item) => item.title === 'Biggest comebacks by league').rows.map((item) => item.value), ['+8', '+3'])
  assert.deepEqual(slides[0].leagues, ['cup'])
  assert.deepEqual(slides.find((item) => item.title === 'Races won').leagues, ['cup', 'gt'])
})

test('general photos omit cameo leagues while preserving their stats and top-ten-percent starts earn a slide', () => {
  const corey = Array.from({ length: 41 }, (_, i) => row('corey', { event: 'cup-' + i, finish: 8 }))
  corey.push(row('corey', { event: 'gt', league: 'gt', classKey: 'gold', finish: 8, laps: 0 }))
  const rows = [...corey, ...Array.from({ length: 20 }, (_, i) => row('other-' + i))]
  const recap = calculateWrapped(rows, config).drivers.find((driver) => driver.id === 'corey')
  assert.deepEqual(recap.leagues, ['cup'])
  assert.deepEqual(recap.slides.find((slide) => slide.title === 'Race starts').bars.map((bar) => bar.value), [41,1])
  assert.deepEqual(recap.slides.find((slide) => slide.title === 'Laps completed').bars.map((item) => item.value), [4100, 0])
  assert.deepEqual(recap.slides.find((slide) => slide.title === 'Ironman').leagues, ['cup'])
  assert.equal(recap.slides.find((slide) => slide.title === 'Ironman').value, '42 starts')
})

test('drivers with multiple qualifications receive one award each and the selections are spread out', () => {
  const source = ['a','b'].flatMap((driver) => Array.from({ length: 5 }, (_, index) =>
    row(driver, { event: driver + index, finish: 1 })))
  const options = new Set(['Victory Collector','Podium Regular','Ironman','Distance Runner'])
  const awarded = calculateWrapped(source, config).drivers.map((driver) => driver.slides.filter((item) => options.has(item.title)))
  assert.deepEqual(awarded.map((slides) => slides.map((item) => item.title)), [['Victory Collector'],['Podium Regular']])
})

test('community charts count laps and starts per league while deduplicating overall drivers and tracks', () => {
  const source = [
    row('cross-league', { laps: 100, track: 'Daytona' }),
    row('cup-only', { laps: 90, track: 'Daytona' }),
    row('cross-league', { league: 'gt', classKey: 'gold', laps: 40, track: 'Daytona' }),
    row('gt-only', { league: 'gt', classKey: 'gold', event: 'race2', laps: 60, track: 'Sebring' }),
  ]
  const { slides } = calculateWrapped(source, config).community
  const verify = (title, total, values) => {
    const item = slides.find((entry) => entry.title === title)
    assert.equal(item.value, total)
    assert.deepEqual(item.bars.map((bar) => bar.value), values)
  }
  verify('Races hosted', '3', [2, 1])
  verify('Driver race starts', '4', [2, 2])
  verify('Drivers with recorded starts', '3', [2, 2])
  verify('Tracks visited', '2', [2, 1])
  verify('Laps completed', '290', [190, 100])
})

test('percentile thresholds use the last tied slot, small classes use ranks, and unknowns are excluded', () => {
  const sample = Array.from({ length: 21 }, (_, i) => ({ id: String(i), value: i < 2 ? 10 : 1 }))
  sample.push({ id: 'unknown', value: null })
  const ranks = standings(sample)
  assert.deepEqual(ranks.get('0'), { rank: 1, size: 21, top: 10, tied: true, positive: true })
  assert.equal(ranks.get('unknown'), undefined)
  assert.equal(standings([{ id: 'a', value: 1 }, { id: 'b', value: 0 }]).get('a').top, undefined)
  assert.equal(standings([{ id: 'a', value: 1 }, { id: 'b', value: 0 }]).get('b').positive, false)
})

test('one-race, mixed league, historical IndyCar, unknown laps, DNS, DQ, duplicates and cutoff', () => {
  const input = [row('cup'), row('gt', { league: 'gt', classKey: 'custom', laps: null }),
    row('mix', { league: 'gt', classKey: 'custom' }), row('mix', { league: 'indycar', event: 'indy1', finish: 1 }),
    row('mix', { league: 'indycar', date: '2024-04-01' }), row('mix', { event: 'late', date: '2026-08-02' }),
    row('dns', { status: 'Did Not Start' }), row('dq', { status: 'DQ/Scoring Invalidated', finish: 1 }),
    row('duplicate'), row('duplicate'), row(null)]
  const { drivers, coverage } = calculateWrapped(input, config, [
    { driver: 'mix', name: 'mix', league: 'indycar', seasonName: 'IndyCar 1' },
  ])
  assert.deepEqual(drivers.map((driver) => driver.id).sort(), ['cup','dq','gt','mix'])
  assert.equal(drivers.find((driver) => driver.id === 'mix').slides.find((item) => item.title === 'Race starts').value, '2')
  assert.ok(drivers.find((driver) => driver.id === 'mix').slides.some((slide) => slide.title === 'Championship winner'))
  assert.ok(!drivers.find((driver) => driver.id === 'gt').slides.some((slide) => slide.title === 'Laps completed'))
  assert.ok(!drivers.find((driver) => driver.id === 'dq').slides.some((slide) => slide.title === 'Best finish this year'))
  assert.ok(coverage.warnings.some((warning) => warning.includes('duplicate')))
  assert.deepEqual(calculateWrapped(input, { ...config, minimum: 2 }).drivers.map((driver) => driver.id), ['mix'])
})

test('equivalent periods clamp leap dates and only count prior starts at or before the equivalent cutoff', () => {
  assert.equal(priorDate('2028-02-29'), '2027-02-28')
  const rows = [row('a'), row('a', { event: 'race2' }), row('a', { event: 'old1', date: '2025-08-01' }),
    row('a', { event: 'old2', date: '2025-08-02' })]
  const [driver] = calculateWrapped(rows, config).drivers
  assert.equal(driver.slides.find((slide) => slide.title === 'More starts than last year').value, '+1')
  assert.ok(!calculateWrapped(rows.slice(0, 2), config).drivers[0].slides.some((item) => item.title.includes('last year')))
})

test('record reveals distinguish exceeding the recorded mark from tying it', () => {
  const entries = (name, year, count) => Array.from({ length: count }, (_, i) =>
    row(name, { date: year + '-02-01', event: year + '-' + i }))
  const history = [...entries('a', 2024, 5), ...entries('a', 2025, 4)]
  const slides = (count) => calculateWrapped([...history, ...entries('a', 2026, count)], config).drivers[0].slides
  assert.ok(slides(5).some((item) => item.title === 'Tied recorded participation mark'))
  assert.ok(slides(6).some((item) => item.title === 'Record Breaker'))
})

function database() {
  const sqlite = new DatabaseSync(':memory:')
  const migrations = new URL('../migrations/', import.meta.url)
  for (const file of readdirSync(migrations).sort().filter((name) => name.endsWith('.sql'))) {
    if (file === '0015_cup_playoffs.sql') {
      sqlite.exec("INSERT INTO cup_seasons(id,srh_season_id,name,source_url) VALUES ('srh-26393',26393,'Historical Cup','test')")
      const driver = sqlite.prepare('INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (?,?)')
      for (const id of [44367, 77857, 83549, 85070, 54030, 82944, 89819, 115093, 79248, 93172, 116462, 82593]) driver.run(id, String(id))
    }
    try { sqlite.exec('BEGIN; PRAGMA defer_foreign_keys=ON;\n' + readFileSync(new URL(file, migrations), 'utf8') + '\nCOMMIT;') }
    catch (error) { throw new Error(file, { cause: error }) }
  }
  const prepare = (query, args = []) => ({
    bind: (...values) => prepare(query, values),
    first: async (column) => {
      const row = sqlite.prepare(query).get(...args)
      return column && row ? row[column] : row ?? null
    },
    all: async () => ({ results: sqlite.prepare(query).all(...args) }),
    run: async () => ({ meta: sqlite.prepare(query).run(...args) }),
    execute: () => {
      const statement = sqlite.prepare(query)
      return statement.columns().length ? { results: statement.all(...args) } : { meta: statement.run(...args) }
    },
  })
  const db = { prepare, batch: async (statements) => {
    sqlite.exec('BEGIN')
    try {
      const results = statements.map((statement) => statement.execute())
      sqlite.exec('COMMIT')
      return results
    } catch (error) { sqlite.exec('ROLLBACK'); throw error }
  } }
  return { sqlite, db }
}

function seedCup(sqlite) {
  sqlite.exec(`
    INSERT INTO cup_seasons(id,srh_season_id,name,source_url,is_complete) VALUES ('s',1,'Cup 1','test',1);
    INSERT INTO cup_events(id,season_id,srh_schedule_id,round_number,race_date,track,source_url) VALUES ('e','s',1,1,'2026-04-01','Daytona','test');
    INSERT INTO cup_events(id,season_id,srh_schedule_id,round_number,race_date,track,source_url) VALUES ('duels','s',2,2,'2026-04-02','Daytona Duels','test');
    INSERT INTO cup_sessions(srh_race_id,event_id,session_type) VALUES (1,'e','RACE'),(2,'e','SEGMENT');
    INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (41,'Race Driver'),(43,'Unregistered');
    INSERT INTO cup_results(srh_race_participant_id,season_id,event_id,srh_race_id,srh_driver_id,finish_position,laps_completed)
    VALUES (1,'s','e',1,41,1,100),(2,'s','e',1,43,2,100),(3,'s','e',2,41,1,50);
    INSERT INTO cup_standings(season_id,srh_driver_id,championship_position) VALUES ('s',41,1);
    INSERT INTO member_accounts(id,discord_id,username,verified_at,created_at) VALUES
    ('member','12345678901234567','member',0,0),('other','12345678901234568','other',0,0);
    INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at) VALUES ('cup','41','member','Race Driver',0);
  `)
}

test('source reconciliation selects the official Cup race and distinguishes verified zero from missing laps', async (t) => {
  const { sqlite, db } = database()
  seedCup(sqlite)
  sqlite.exec(`
    INSERT INTO cup_sessions(srh_race_id,event_id,session_type) VALUES (4,'e','RACE');
    INSERT INTO cup_results(srh_race_participant_id,season_id,event_id,srh_race_id,srh_driver_id,finish_position,laps_completed)
      VALUES (4,'s','e',4,41,1,254);
    INSERT INTO gt_seasons(id,name,status) VALUES ('gt-s','GT','archived');
    INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps,status)
      VALUES ('gt-e','gt-s',1,'2026-04-01','Test Circuit',20,'completed');
  `)
  sqlite.prepare('INSERT INTO gt_imports(id,season_id,event_id,filename,raw_json) VALUES (?,?,?,?,?)').run(
    'gt-i','gt-s','gt-e','fixture.json',JSON.stringify({ data: { session_results: [
      { simsession_name: 'QUALIFY', results: [{ cust_id: 53, laps_complete: 0 }] },
      { simsession_name: 'RACE', results: [{ cust_id: 51, laps_complete: 0 }, { cust_id: 52 }, { cust_id: 53 },
        { cust_id: 54, laps_complete: 0 }, { cust_id: 54, laps_complete: 0 }] },
    ] } }))
  const add = sqlite.prepare(`INSERT INTO gt_results(import_id,season_id,event_id,customer_id,driver_name,class_key,
    class_position,overall_position,laps_completed) VALUES ('gt-i','gt-s','gt-e',?,?,'gtp',?,?,?)`)
  for (const [index, driver] of [51,52,53,54,55].entries()) add.run(driver, String(driver), index + 1, index + 1, driver === 55 ? 12 : 0)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    lss: { series_id: '12921', season_id: '1' },
    schedules: [{ schedule_id: '1', race_id: { '0.0': '1' } }],
  }))
  const { rows } = await wrappedSource(db, config)
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(rows.filter((row) => row.league === 'cup').map((row) => row.laps).sort(), [100,100])
  assert.deepEqual(rows.filter((row) => row.league === 'gt').map((row) => row.laps), [0,null,null,null,12])
  fetch.mock.mockImplementation(async () => Response.json({}, { status: 503 }))
  const unresolved = await wrappedSource(db, config)
  assert.equal(unresolved.rows.filter((row) => row.league === 'cup').length, 3)
  assert.match(calculateWrapped(unresolved.rows, config).coverage.warnings.join(' '), /duplicate driver\/race group/)
  sqlite.close()
})

test('D1 generation, manual launch, OAuth-backed ownership, public visibility and frozen correction', async () => {
  const { sqlite, db } = database()
  seedCup(sqlite)
  const env = { INDYCAR_DB: db }
  const adminOrigin = 'https://grassrootsracing.org'
  const publicOrigin = 'https://www.grassrootsracing.org'
  const post = (origin, path, input, token) => new Request(origin + path, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Cookie: '__Host-grr-member=' + token } : {}) },
    body: JSON.stringify(input),
  })
  const admin = (action, input = {}) => administer({ env, request: post(adminOrigin, '/admin/api/wrapped', { action, year: 2026, ...input }) })
  const get = (path, token) => serve({ env, params: { path: path.split('/') },
    request: new Request(publicOrigin + '/api/wrapped/' + path, { headers: token ? { Cookie: '__Host-grr-member=' + token } : {} }) })
  const mutation = (input, token) => serve({ env, params: { path: ['me','2026'] },
    request: post(publicOrigin, '/api/wrapped/me/2026', input, token) })
  sqlite.exec("UPDATE member_accounts SET verified_at=unixepoch(),next_sync=unixepoch()+600")
  sqlite.prepare('INSERT INTO member_sessions VALUES (?,?,?,?,?)').run(await hash('validtoken'), 'member', 'member', 0, 2147483647)
  sqlite.prepare('INSERT INTO member_sessions VALUES (?,?,?,?,?)').run(await hash('othertoken'), 'other', 'member', 0, 2147483647)
  const source = await wrappedSource(db, config)
  assert.equal(source.rows.length, 2)
  assert.equal(source.champions[0].driver, 'cup:41')
  assert.equal((await wrappedSource(db, { ...config, cutoff: '2026-03-31' })).champions.length, 0)
  assert.equal((await admin('save', { config })).status, 200)
  assert.equal((await get('community/2026')).status, 404)
  assert.equal((await middleware({ env,
    request: post(publicOrigin, '/admin/api/wrapped', {}), data: {}, next: () => { throw new Error('Unauthorized route') } })).status, 401)
  assert.equal((await admin('state', { state: 'soon', confirm: true })).status, 200)
  assert.equal((await (await get('catalog')).json())[0].state, 'soon')
  assert.equal((await get('community/2026')).status, 404)
  const generation = await (await admin('generate')).json()
  assert.equal(generation.eligible, 2)
  assert.equal(generation.generated, 0)
  assert.equal((await admin('launch', { version: generation.draft, confirm: true })).status, 409)
  assert.equal((await admin('resume', { version: generation.draft })).status, 200)
  assert.equal((await admin('resume', { version: generation.draft })).status, 200)
  assert.equal((await admin('launch', { version: generation.draft, confirm: true })).status, 200)
  assert.equal((await get('community/2026')).status, 200)
  assert.equal((await mutation({ action: 'unlock', driver: 'cup:41', confirm: true }, 'othertoken')).status, 403)
  const locked = await (await get('me/2026', 'validtoken')).json()
  assert.equal(locked.editions[0].recap, null)
  const guessed = '00000000-0000-0000-0000-000000000000'
  const social = (slug, image = false) => middleware({ env,
    request: new Request(publicOrigin + '/wrapped/2026/driver/' + slug + (image ? '/preview.png' : '')), data: {},
    next: () => new Response('<html><head><title>GRR</title></head></html>') })
  assert.equal((await get('driver/2026/' + guessed)).status, 404)
  assert.equal((await social(guessed, true)).status, 404)
  assert.equal((await admin('state', { state: 'archived', confirm: true })).status, 200)
  const unlocked = await (await mutation({ action: 'unlock', confirm: true }, 'validtoken')).json()
  const { slug } = unlocked.editions[0]
  const avatarHash = '0123456789abcdef0123456789abcdef'
  sqlite.prepare('UPDATE member_accounts SET avatar=? WHERE id=?').run(avatarHash, 'member')
  const signedIn = await (await get('me/2026', 'validtoken')).json()
  assert.match(signedIn.editions[0].avatar, new RegExp('^https://cdn[.]discordapp[.]com/avatars/[0-9]+/' + avatarHash + '[.]png'))
  assert.deepEqual((await (await get('me/2026')).json()).editions, [])
  const publicRecap = async () => (await get('driver/2026/' + slug)).json()
  assert.equal((await publicRecap()).name, 'Race Driver')
  assert.equal((await social(slug, true)).headers.get('Content-Type'), 'image/png')
  const previewTags = []
  globalThis.HTMLRewriter = class {
    on(selector, handler) {
      if (selector === 'head') handler.element({ append: (html) => previewTags.push(html) })
      return this
    }
    transform(response) { return response }
  }
  try {
    assert.equal((await social(slug)).status, 200)
    assert.match(previewTags[0], /og:title" content="Race Driver \| 2026 GRR Wrapped/)
    assert.match(previewTags[0], /og:description" content="Championship winner/)
    assert.match(previewTags[0], /og:image".*preview\.png/)
    assert.doesNotMatch(previewTags[0], /discord_id|12345678901234567/)
  } finally { delete globalThis.HTMLRewriter }
  assert.equal((await mutation({ action: 'visibility', visible: false }, 'validtoken')).status, 200)
  assert.equal((await get('driver/2026/' + slug)).status, 404)
  assert.equal((await get('avatar/2026/' + slug)).status, 401)
  assert.equal((await social(slug)).status, 404)
  assert.equal((await social(slug, true)).status, 404)
  assert.equal((await (await get('me/2026', 'validtoken')).json()).editions[0].recap.name, 'Race Driver')
  await mutation({ action: 'visibility', visible: true }, 'validtoken')
  sqlite.exec("UPDATE cup_drivers SET display_name='Corrected Driver' WHERE srh_driver_id=41")
  const correction = await (await admin('generate')).json()
  await admin('resume', { version: correction.draft })
  assert.equal((await publicRecap()).name, 'Race Driver')
  assert.equal((await admin('correct', { confirm: true, version: correction.draft })).status, 200)
  assert.equal((await publicRecap()).name, 'Corrected Driver')
  assert.equal((await admin('save', { config: { ...config, cutoff: '2026-08-02' } })).status, 409)
  assert.equal((await admin('state', { state: 'draft', confirm: true })).status, 200)
  assert.equal((await social(slug, true)).status, 404)
  assert.equal((await get('driver/2026/' + slug)).status, 404)
  sqlite.close()
})

test('server social graphic is a 1200 × 630 PNG', async () => {
  const png = await previewPng({ year: 2026, name: 'Driver', config, slides: [{ title: 'Race starts', value: '12' }] })
  const bytes = new Uint8Array(await png.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 8)], [137,80,78,71,13,10,26,10])
  const view = new DataView(bytes.buffer)
  assert.equal(view.getUint32(16), 1200)
  assert.equal(view.getUint32(20), 630)
})

