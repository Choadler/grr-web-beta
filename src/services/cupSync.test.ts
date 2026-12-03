import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { onRequestPost } from '../../functions/admin/api/cup/[[path]].js'

test('Cup sync reorders and inserts rounds without replacing linked events, and rolls back failed renumbering', async (t) => {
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
  let scheduleIds = [11, 12]
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    lss: { series_id: '12921', season_id: '1', season_name: 'Test' },
    tracks: { '9': { track_name: 'Track', config_name: 'Oval' } },
    schedules: scheduleIds.map((id) => ({ schedule_id: String(id), config_id: '9', race_date: 1 })),
  }))
  const sync = () => onRequestPost({ env: { INDYCAR_DB: db }, request: new Request('https://example.test/admin/api/cup', {
    method: 'POST', body: JSON.stringify({ action: 'sync', srhSeasonId: 1 }),
  }) })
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
