import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { onRequestGet as readAdmin } from '../../functions/admin/api/grrx-rally/[[path]].js'
import { onRequestPost as writeAdmin } from '../../functions/admin/api/grrx-rally/[[path]].js'
import { onRequestPut as setLeagueStatus } from '../../functions/admin/api/league-status.js'
import { onRequestGet as readRally } from '../../functions/api/grrx-rally.js'
import { onRequestGet as readDriverHistory } from '../../functions/api/driver-comparison.js'
import { onRequestGet as readSitemap } from '../../functions/sitemap.xml.js'

function makeDb(sql: DatabaseSync) {
  const bind = (query: string, values: SQLInputValue[] = []) => {
    const statement = sql.prepare(query)
    return {
      async first() { return statement.get(...values) ?? null },
      async all() { return { results: statement.all(...values) } },
      async run() { return statement.run(...values) },
    }
  }
  return {
    prepare(query: string) {
      return { ...bind(query), bind: (...values: SQLInputValue[]) => bind(query, values) }
    },
    async batch(statements: ReturnType<typeof bind>[]) {
      sql.exec('BEGIN')
      try {
        const results = []
        for (const statement of statements) results.push(await statement.run())
        sql.exec('COMMIT')
        return results
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    },
  }
}

test('GRRx Rally admin scoring, advancement, public results, driver history, and activation stay connected', async (t) => {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec('PRAGMA foreign_keys=OFF')
  for (const name of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
    sql.exec(readFileSync(`migrations/${name}`, 'utf8'))
  }
  sql.exec('PRAGMA foreign_keys=ON')
  const env = { INDYCAR_DB: makeDb(sql) }
  const request = (path: string, method = 'GET', body?: unknown) => new Request(`https://www.grassrootsracing.org${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const post = (body: Record<string, unknown>) => writeAdmin({ env, request: request('/admin/api/grrx-rally?season=season-1&event=event-1', 'POST', body) })

  assert.equal((await readAdmin({ env, request: request('/admin/api/grrx-rally') })).status, 200)
  assert.equal((await post({ action: 'saveSeason', season: { id: 'season-1', name: 'Rally Season', year: '2027', status: 'active' } })).status, 200)
  assert.equal((await post({ action: 'saveSportingCode', content: 'Use the published race rules.' })).status, 200)
  assert.equal((await post({ action: 'saveRosterEntry', entry: { seasonId: 'season-1', driverName: 'Driver One', customerId: 1001 } })).status, 200)
  assert.equal((await post({ action: 'saveRosterEntry', entry: { seasonId: 'season-1', driverName: 'Driver Two', customerId: 1002 } })).status, 200)
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM member_driver_names WHERE league='grrx-rally'").get()?.count, 2)

  const format = {
    raceType: 'heat',
    sessions: [
      { key: 'heat-1', name: 'Heat 1', role: 'heat', order: 1, maxGridSize: 8, scoringMode: 'progression' },
      { key: 'feature', name: 'Feature', role: 'feature', order: 2, maxGridSize: 4, scoringMode: 'championship', primaryEvent: true },
    ],
    advancementRules: [{ id: 'heat-feature', sourceSessionKeys: ['heat-1'], destinationSessionKey: 'feature', criteria: 'finish-position', perSourceLimit: 1, maxAdvancing: 1 }],
  }
  assert.equal((await post({ action: 'saveFormatTemplate', template: { id: 'format-1', name: 'Two session format', raceType: 'heat', config: format } })).status, 200)
  const scoring = {
    eventStrategy: 'feature-only',
    tables: {
      heat: { positions: [{ position: 1, points: 5 }, { position: 2, points: 3 }], defaultPoints: 0, statuses: {} },
      feature: { positions: [{ position: 1, points: 25 }, { position: 2, points: 18 }], defaultPoints: 0, statuses: {} },
    },
    bonuses: [],
  }
  assert.equal((await post({ action: 'saveScoringTemplate', template: { id: 'score-1', name: 'Feature championship', config: scoring } })).status, 200)
  const invalidTemplate = await post({ action: 'saveEvent', event: { id: 'invalid-event', seasonId: 'season-1', name: 'Invalid template check', track: 'Test Track', date: '2027-01-10', raceType: 'heat', formatTemplateId: 'format-1', scoringTemplateId: 'missing-template' } })
  assert.equal(invalidTemplate.status, 400)
  assert.match((await invalidTemplate.json()).error, /scoring configuration is not available/)
  assert.equal((await post({ action: 'saveEvent', event: { id: 'event-1', seasonId: 'season-1', round: 1, name: 'Rally opener', track: 'Test Track', date: '2027-01-10', raceType: 'heat', formatTemplateId: 'format-1', scoringTemplateId: 'score-1' } })).status, 200)

  const missingFinish = await post({ action: 'saveSessionResults', eventId: 'event-1', sessionKey: 'heat-1', results: [
    { driverKey: '1001', driverName: 'Driver One', startPosition: 1, lapsCompleted: 8, status: 'finished' },
  ] })
  assert.equal(missingFinish.status, 400)

  const heatResults = await post({ action: 'saveSessionResults', eventId: 'event-1', sessionKey: 'heat-1', results: [
    { driverKey: '1001', driverName: 'Client Name', startPosition: 1, finishPosition: 1, lapsCompleted: 8, status: 'finished' },
    { driverKey: '1002', driverName: 'Client Name', startPosition: 2, finishPosition: 2, lapsCompleted: 8, status: 'finished' },
  ] })
  assert.equal(heatResults.status, 200)
  const heat = sql.prepare("SELECT driver_key,progression_points,championship_points FROM grrx_session_results WHERE session_key='heat-1' ORDER BY finish_position").all()
  assert.deepEqual(heat.map((row) => [row.driver_key, row.progression_points, row.championship_points]), [['1001', 5, 0], ['1002', 3, 0]])

  const advancement = await post({ action: 'applyAdvancement', eventId: 'event-1' })
  assert.equal(advancement.status, 200)
  assert.deepEqual(sql.prepare("SELECT driver_key,starting_position FROM grrx_session_entries WHERE session_key='feature'").all().map((row) => [row.driver_key, row.starting_position]), [['1001', 1]])
  const deniedReplacement = await post({ action: 'saveSessionResults', eventId: 'event-1', sessionKey: 'heat-1', results: [] })
  assert.equal(deniedReplacement.status, 409)

  assert.equal((await post({ action: 'saveSessionResults', eventId: 'event-1', sessionKey: 'feature', results: [
    { driverKey: '1001', driverName: 'Driver One', startPosition: 1, finishPosition: 1, lapsCompleted: 12, status: 'finished' },
  ] })).status, 200)
  assert.equal((await post({ action: 'setEventStatus', eventId: 'event-1', status: 'official' })).status, 200)
  const publicState = await (await readRally({ env, request: request('/api/grrx-rally') })).json()
  assert.equal(publicState.sportingCode, 'Use the published race rules.')
  assert.equal(publicState.events[0].status, 'official')
  assert.equal(publicState.events[0].sessions[0].rows[0].advancementStatus, 'advancing')
  assert.equal(publicState.events[0].sessions[0].rows[1].advancementStatus, 'eliminated')
  assert.equal(publicState.standings.find((row: { driverKey: string }) => row.driverKey === '1001').points, 25)
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM grrx_event_points WHERE event_id='event-1'").get()?.count, 2)

  const history = await (await readDriverHistory({ env, request: request('/api/driver-comparison') })).json()
  assert.equal(history['grrx-rally'].results.find((row: { driverKey: string }) => row.driverKey === '1001').featureWins, 1)
  assert.equal(history['grrx-rally'].results.find((row: { driverKey: string }) => row.driverKey === '1001').heatWins, 1)

  const enabledSitemap = await (await readSitemap({ env })).text()
  assert.match(enabledSitemap, /https:\/\/www\.grassrootsracing\.org\/grrx-rally\/results/)
  assert.equal((await setLeagueStatus({ env, request: request('/admin/api/league-status', 'PUT', { league: 'grrx-rally', active: false }) })).status, 200)
  const disabledSitemap = await (await readSitemap({ env })).text()
  assert.doesNotMatch(disabledSitemap, /grrx-rally/)
  assert.equal(sql.prepare("SELECT status FROM grrx_events WHERE id='event-1'").get()?.status, 'official')
})
