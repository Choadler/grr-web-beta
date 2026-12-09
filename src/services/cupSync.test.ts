import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { onRequestPost } from '../../functions/admin/api/cup/[[path]].js'

function fixture(t: Pick<import('node:test').TestContext, 'after'>) {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec('PRAGMA foreign_keys=OFF')
  for (const name of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
    sql.exec(readFileSync(`migrations/${name}`, 'utf8'))
  }
  sql.exec('PRAGMA foreign_keys=ON')
  const initialForeignKeyIssues = sql.prepare('PRAGMA foreign_key_check').all()
  const db = {
    prepare(query: string) {
      const statement = sql.prepare(query)
      const bound = (values: SQLInputValue[]) => ({
        execute: () => statement.run(...values),
        async run() { return statement.run(...values) },
        async all() { return { results: statement.all(...values) } },
      })
      return { ...bound([]), bind: (...values: SQLInputValue[]) => bound(values) }
    },
    async batch(statements: { execute: () => unknown }[]) {
      sql.exec('BEGIN')
      try {
        const results = statements.map((statement) => statement.execute())
        sql.exec('COMMIT')
        return results
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    },
  }
  const sync = () => onRequestPost({ env: { INDYCAR_DB: db }, request: new Request('https://example.test/admin/api/cup', {
    method: 'POST', body: JSON.stringify({ action: 'sync', srhSeasonId: 1 }),
  }) })
  return { sql, sync, initialForeignKeyIssues }
}

test('Cup sync reorders and inserts rounds without replacing linked events, and rolls back failed renumbering', async (t) => {
  const { sql, sync, initialForeignKeyIssues } = fixture(t)
  let scheduleIds = [11, 12]
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    lss: { series_id: '12921', season_id: '1', season_name: 'Test' },
    tracks: { '9': { track_name: 'Track', config_name: 'Oval' } },
    schedules: scheduleIds.map((id) => ({ schedule_id: String(id), config_id: '9', race_date: 1 })),
  }))
  const rounds = () => sql.prepare('SELECT srh_schedule_id,round_number FROM cup_events ORDER BY round_number').all()
    .map((row) => [row.srh_schedule_id, row.round_number])

  assert.equal((await sync()).status, 200)
  sql.exec(`INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES(7,'Test Driver');
    INSERT INTO cup_sessions(srh_race_id,event_id,session_type) VALUES(21,'srh-1-11','RACE');
    INSERT INTO cup_results(srh_race_participant_id,season_id,event_id,srh_race_id,srh_driver_id,finish_position)
      VALUES(101,'srh-1','srh-1-11',21,7,1);
    INSERT INTO cup_penalties(id,season_id,srh_driver_id,driver_name_snapshot,event_id,event_name_snapshot,adjustment,penalty_type,description)
      VALUES('penalty','srh-1',7,'Test Driver','srh-1-11','Test',-1,'ADMIN_ADJUSTMENT','Test')`)
  scheduleIds = [12, 11]
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rounds(), [[12, 1], [11, 2]])
  scheduleIds = [13, 11, 12]
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rounds(), [[13, 1], [11, 2], [12, 3]])
  sql.exec(`INSERT INTO cup_schedule_overrides (season_id,event_id,metadata,updated_by,revision)
    VALUES ('srh-1','srh-1-13','{"eventName":"Customized Race"}','admin','revision')`)
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rounds(), [[13, 1], [11, 2], [12, 3]])
  assert.equal(sql.prepare('SELECT event_id FROM cup_results WHERE srh_race_participant_id=101').get()?.event_id, 'srh-1-11')
  assert.equal(sql.prepare("SELECT event_id FROM cup_penalties WHERE id='penalty'").get()?.event_id, 'srh-1-11')

  // A real production failure: SRH replaces an unrun race's schedule ID at the same round.
  scheduleIds = [14, 11, 12]
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rounds(), [[14, 1], [11, 2], [12, 3]])
  assert.equal(sql.prepare('SELECT id FROM cup_events WHERE srh_schedule_id=13').get(), undefined)
  assert.equal(sql.prepare("SELECT json_extract(metadata,'$.eventName') AS name FROM cup_schedule_overrides WHERE event_id='srh-1-13'").get()?.name, 'Customized Race')
  assert.equal(sql.prepare("SELECT display_name FROM cup_effective_events WHERE id='srh-1-14'").get()?.display_name, 'Track')

  // A missing upstream race with results/penalties must never be deleted to free its round.
  scheduleIds = [14, 15, 12]
  t.mock.method(console, 'error', () => {})
  assert.equal((await sync()).status, 400)
  assert.deepEqual(rounds(), [[14, 1], [11, 2], [12, 3]])

  scheduleIds = []
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rounds(), [[14, 1], [11, 2], [12, 3]])

  sql.exec(`CREATE TRIGGER fail_round_update BEFORE UPDATE ON cup_events
    WHEN NEW.srh_schedule_id=11 AND NEW.round_number>0 BEGIN SELECT RAISE(ABORT,'test failure'); END`)
  scheduleIds = [12, 14, 11]
  assert.equal((await sync()).status, 400)
  assert.deepEqual(rounds(), [[14, 1], [11, 2], [12, 3]])
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), initialForeignKeyIssues)
})

test('Cup resync replaces a corrected upload, adds a race, and preserves returning driver aliases', async (t) => {
  const { sql, sync } = fixture(t)
  const event = (schedule: number, race: number, participant: number, points: number) => ({
    schedule_id: schedule, config_id: 9, race_id: { '0.0': race },
    drivers: { [race]: [{ race_participant_id: participant, driver_id: 7, finish_pos: 1, total_points: points }] },
  })
  let name = 'Driver, Test'
  let points = 20
  let races = [event(11, 21, 101, points)]
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    lss: { series_id: '12921', season_id: '1', season_name: 'Test' },
    rps: [{ drid: 7, name, tpts: points }], schedules: races,
  }))
  const rows = () => sql.prepare('SELECT srh_race_id,srh_race_participant_id,total_points FROM cup_results ORDER BY event_id').all()
    .map((row) => [row.srh_race_id, row.srh_race_participant_id, row.total_points])
  const aliases = () => sql.prepare("SELECT name FROM member_driver_names WHERE league='cup' AND driver_key='7' ORDER BY name").all()
    .map((row) => row.name)
  assert.equal((await sync()).status, 200)
  name = 'Driver, Renamed'
  assert.equal((await sync()).status, 200)
  name = 'Driver, Test'
  points = 65
  races = [event(11, 22, 102, 30), event(12, 23, 103, 35)]
  // A late failure on the new race must leave the prior results and standings intact.
  sql.exec("CREATE TRIGGER fail_second_race BEFORE INSERT ON cup_results WHEN NEW.srh_race_id=23 BEGIN SELECT RAISE(ABORT,'test failure'); END")
  t.mock.method(console, 'error', () => {})
  assert.equal((await sync()).status, 400)
  assert.deepEqual(rows(), [[21, 101, 20]])
  assert.equal(sql.prepare('SELECT points FROM cup_standings').get()?.points, 20)
  sql.exec('DROP TRIGGER fail_second_race')
  assert.equal((await sync()).status, 200)
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rows(), [[22, 102, 30], [23, 103, 35]])
  assert.deepEqual(sql.prepare('SELECT srh_race_id FROM cup_sessions ORDER BY srh_race_id').all().map((row) => row.srh_race_id), [22, 23])
  assert.deepEqual(aliases(), ['Renamed Driver', 'Test Driver'])
  assert.equal(sql.prepare('SELECT display_name FROM cup_drivers WHERE srh_driver_id=7').get()?.display_name, 'Test Driver')
  assert.equal(sql.prepare('SELECT points FROM cup_standings').get()?.points, 65)
  // SRH can also regenerate a participant ID without changing the session ID.
  races[0] = event(11, 22, 104, 30)
  assert.equal((await sync()).status, 200)
  assert.deepEqual(rows(), [[22, 104, 30], [23, 103, 35]])
})
