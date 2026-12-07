import { AccountError, bind, json, readInput } from '../../../_shared/member-security.js'
import { calculateWrapped } from '../../../_shared/wrapped-stats.js'
import { wrappedSource } from '../../../_shared/wrapped-source.js'
import { fail, settings, snapshotPayload, today, wrappedError, yearPattern } from '../../../_shared/wrapped.js'

const stats = `SELECT e.*,v.eligible,v.coverage,v.generated_at,
  (SELECT count(*) FROM wrapped_snapshots s WHERE s.version=e.draft) AS generated,
  (SELECT count(*) FROM wrapped_jobs j WHERE j.version=e.draft) AS pending,
  (SELECT count(*) FROM wrapped_unlocks u WHERE u.year=e.year) AS unlocked
  FROM wrapped_editions e LEFT JOIN wrapped_versions v ON v.id=e.draft`

async function get(db, params) {
  const year = params.get('year')
  if (!year) return json((await db.prepare(stats + ' ORDER BY e.year DESC').all()).results)
  if (!yearPattern.test(year)) fail('Invalid edition.')
  const edition = await bind(db, stats + ' WHERE e.year=?', Number(year)).first()
  if (!edition) fail('Edition unavailable.', 404)
  if (params.has('preview') || params.has('drivers')) {
    const version = params.get('version') === 'published' ? edition.published : edition.draft
    if (!version) fail('Generate the edition to preview it.', 404)
    if (params.has('drivers')) {
      const search = params.get('drivers').trim().toLowerCase().slice(0, 80)
      const rows = await bind(db, `SELECT driver AS id,name FROM wrapped_snapshots WHERE version=?
        AND instr(lower(name),?)>0 ORDER BY name,driver LIMIT 50`, version, search).all()
      return json(rows.results)
    }
    const driver = params.get('preview')
    const row = driver === 'community' ?
      await bind(db, 'SELECT year,config,community AS snapshot FROM wrapped_versions WHERE id=?', version).first() :
      await bind(db, `SELECT v.year,v.config,s.snapshot FROM wrapped_versions v JOIN wrapped_snapshots s ON s.version=v.id
        WHERE v.id=? AND s.driver=?`, version, driver).first()
    if (!row) fail('Recap unavailable.', 404)
    return json(snapshotPayload(row))
  }
  const events = await bind(db, 'SELECT action,count(*) AS total FROM wrapped_events WHERE year=? GROUP BY action', Number(year)).all()
  return json({ ...edition, analytics: Object.fromEntries(events.results.map((row) => [row.action, row.total])) })
}

async function generate(db, edition, onlyDriver) {
  if (edition.pending) fail('Resume the current generation first.', 409)
  const config = JSON.parse(edition.config)
  if (config.cutoff > today()) fail('Wait until the reporting cutoff to generate this edition.')
  const frozenMap = edition.published && await bind(db, 'SELECT identity_map FROM wrapped_versions WHERE id=?', edition.published).first('identity_map')
  const source = await wrappedSource(db, config, frozenMap ? JSON.parse(frozenMap) : null)
  const { drivers, community, coverage } = calculateWrapped(source.rows, config, source.champions)
  if (onlyDriver) {
    const [base, peers] = await db.batch([
      bind(db, 'SELECT config,community,eligible FROM wrapped_versions WHERE id=?', edition.draft),
      bind(db, 'SELECT driver,snapshot FROM wrapped_snapshots WHERE version=? AND driver<>?', edition.draft, onlyDriver),
    ])
    const prior = base.results[0]
    const now = new Map(drivers.map(({ id, ...recap }) => [id, JSON.stringify(recap)]))
    if (!prior || prior.config !== edition.config || prior.eligible !== drivers.length || !now.has(onlyDriver) ||
      prior.community !== JSON.stringify(community) || peers.results.length + 1 !== drivers.length ||
      peers.results.some((row) => now.get(row.driver) !== row.snapshot)) {
      fail('The correction changes shared statistics or eligibility. Regenerate the entire edition.', 409)
    }
  }
  const version = crypto.randomUUID()
  const statements = [bind(db, 'INSERT INTO wrapped_versions(id,year,config,community,eligible,coverage,identity_map) VALUES (?,?,?,?,?,?,?)',
    version, edition.year, edition.config, JSON.stringify(community), drivers.length, JSON.stringify({ ...coverage, calculation: 8 }), JSON.stringify(source.identityMap))]
  if (onlyDriver) statements.push(bind(db, `INSERT INTO wrapped_snapshots(version,driver,name,snapshot,cup_alias)
    SELECT ?,driver,name,snapshot,cup_alias FROM wrapped_snapshots WHERE version=? AND driver<>?`, version, edition.draft, onlyDriver))
  const pending = onlyDriver ? drivers.filter((row) => row.id === onlyDriver) : drivers
  const cupAliases = new Map(source.rows.filter((row) => row.league === 'cup' && row.driver?.startsWith('ir:'))
    .map((row) => [row.driver, String(row.key)]))
  for (let offset = 0; offset < pending.length; offset += 25) {
    const rows = pending.slice(offset, offset + 25).map(({ id, ...recap }) => ({
      id, name: recap.name, snapshot: JSON.stringify(recap), cupAlias: cupAliases.get(id) ?? null,
    }))
    statements.push(bind(db, 'INSERT INTO wrapped_jobs(version,batch,payload) VALUES (?,?,?)', version, offset, JSON.stringify(rows)))
  }
  // A concurrent settings change or generation can never replace the active draft.
  statements.push(bind(db, 'UPDATE wrapped_editions SET draft=?,generation_error=NULL WHERE year=? AND config=? AND draft IS ?',
    version, edition.year, edition.config, edition.draft))
  const results = await db.batch(statements)
  if (!results.at(-1).meta.changes) {
    await db.batch([
      bind(db, 'DELETE FROM wrapped_jobs WHERE version=?', version),
      bind(db, 'DELETE FROM wrapped_snapshots WHERE version=?', version),
      bind(db, 'DELETE FROM wrapped_versions WHERE id=?', version),
    ])
    fail('Edition changed. Reload before generating again.', 409)
  }
}

async function resume(db, edition, version) {
  if (!edition.draft || edition.draft !== version) fail('Generation version changed.', 409)
  await db.batch([
    bind(db, `INSERT INTO wrapped_snapshots(version,driver,name,snapshot,cup_alias)
      SELECT j.version,json_extract(item.value,'$.id'),json_extract(item.value,'$.name'),json_extract(item.value,'$.snapshot'),json_extract(item.value,'$.cupAlias')
      FROM wrapped_jobs j,json_each(j.payload) item
      WHERE j.version=? AND j.batch=(SELECT MIN(batch) FROM wrapped_jobs WHERE version=?)
      ON CONFLICT(version,driver) DO NOTHING`, version, version),
    bind(db, 'DELETE FROM wrapped_jobs WHERE version=? AND batch=(SELECT MIN(batch) FROM wrapped_jobs WHERE version=?)', version, version),
    bind(db, 'UPDATE wrapped_editions SET generation_error=NULL WHERE year=? AND draft=?', edition.year, version),
  ])
}

async function mutate(db, input) {
  if (!Number.isInteger(input.year) || !yearPattern.test(String(input.year))) fail('Invalid edition year.')
  const { year, action } = input
  if (action === 'save') {
    const config = JSON.stringify(settings(input.config ?? {}))
    const result = await bind(db, `INSERT INTO wrapped_editions(year,config) VALUES (?,?)
      ON CONFLICT(year) DO UPDATE SET config=excluded.config
      WHERE NOT EXISTS(SELECT 1 FROM wrapped_jobs j WHERE j.version=wrapped_editions.draft)
      AND (wrapped_editions.published IS NULL OR EXISTS(SELECT 1 FROM wrapped_versions v WHERE v.id=wrapped_editions.published
        AND json_extract(v.config,'$.start')=json_extract(excluded.config,'$.start')
        AND json_extract(v.config,'$.cutoff')=json_extract(excluded.config,'$.cutoff')))`, year, config).run()
    if (!result.meta.changes) fail('The reporting period is frozen after publication. Resume any pending generation before editing.', 409)
  } else {
    const edition = await bind(db, stats + ' WHERE e.year=?', year).first()
    if (!edition) fail('Create the edition first.', 404)
    if (action === 'generate') await generate(db, edition)
    else if (action === 'regenerate_driver' && /^(cup|ir):[1-9]\d{0,11}$/.test(input.driver ?? '')) {
      await generate(db, edition, input.driver)
    }
    else if (action === 'resume') await resume(db, edition, input.version)
    else if (action === 'launch' || action === 'correct') {
      if (input.confirm !== true || !input.version) fail('Publication requires confirmation.')
      const result = await bind(db, `UPDATE wrapped_editions SET state=CASE WHEN ?='launch' THEN 'live' ELSE state END,
        published=draft,published_at=CASE WHEN published IS draft THEN published_at ELSE CURRENT_TIMESTAMP END
        WHERE year=? AND draft=? AND generation_error IS NULL AND EXISTS(SELECT 1 FROM wrapped_versions v WHERE v.id=draft AND v.config=wrapped_editions.config
          AND v.eligible>0 AND v.eligible=(SELECT count(*) FROM wrapped_snapshots s WHERE s.version=v.id)
          AND NOT EXISTS(SELECT 1 FROM wrapped_jobs j WHERE j.version=v.id))
        AND (?='launch' OR state IN ('live','archived'))`, action, year, input.version, action).run()
      if (!result.meta.changes) fail('Publication requires a complete generation for the current settings.', 409)
    } else if (action === 'banner' && typeof input.visible === 'boolean') {
      await bind(db, 'UPDATE wrapped_editions SET banner=? WHERE year=?', Number(input.visible), year).run()
    } else if (action === 'state' && ['draft','soon','archived'].includes(input.state) && input.confirm === true) {
      if (input.state === 'archived' && !['live','archived'].includes(edition.state)) fail('Publish the edition before archiving.')
      await bind(db, 'UPDATE wrapped_editions SET state=? WHERE year=? AND state=?', input.state, year, edition.state).run()
    } else fail('Unknown Wrapped action.')
  }
  return get(db, new URLSearchParams({ year: String(year) }))
}

export async function onRequest({ request, env }) {
  try {
    const db = env.INDYCAR_DB
    if (request.method === 'GET') return await get(db, new URL(request.url).searchParams)
    if (request.method === 'POST') {
      const input = await readInput(request)
      try { return await mutate(db, input) }
      catch (error) {
        if (!(error instanceof AccountError) && ['generate','resume','regenerate_driver'].includes(input.action)) {
          await bind(db, 'UPDATE wrapped_editions SET generation_error=? WHERE year=?',
            'Generation stopped. Resume pending batches or regenerate the edition.', input.year).run().catch(() => {})
        }
        throw error
      }
    }
    return json({ error: 'Method unavailable.' }, 405)
  } catch (error) { return wrappedError(error) }
}
