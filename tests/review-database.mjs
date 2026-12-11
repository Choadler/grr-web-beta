import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export function database(beforeMigration) {
  const sqlite = new DatabaseSync(':memory:')
  const migrations = new URL('../migrations/', import.meta.url)
  for (const file of readdirSync(migrations).sort().filter((name) => name.endsWith('.sql'))) {
    if (file === '0015_cup_playoffs.sql') {
      sqlite.exec("INSERT INTO cup_seasons(id,srh_season_id,name,source_url) VALUES ('srh-26393',26393,'Historical Cup','test')")
      const driver = sqlite.prepare('INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (?,?)')
      for (const id of [44367, 77857, 83549, 85070, 54030, 82944, 89819, 115093, 79248, 93172, 116462, 82593]) driver.run(id, String(id))
    }
    beforeMigration?.(sqlite,file)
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
