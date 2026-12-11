import { bind, reply } from '../_shared/gtStewarding.js'

export async function onRequestGet({ env, request }) {
  const db = env.INDYCAR_DB,
    p = new URL(request.url).searchParams
  const publicFrom =
    " FROM gt_steward_decisions d JOIN gt_seasons s ON s.id=d.season_id WHERE d.status<>'draft' AND s.status<>'draft'"
  if (p.has('catalog')) {
    const season = p.get('season') || ''
    const [seasons, races, classes] = await db.batch([
      db.prepare(
        "SELECT id,name FROM gt_seasons s WHERE status<>'draft' AND EXISTS(SELECT 1 FROM gt_steward_decisions d WHERE d.season_id=s.id AND d.status<>'draft') ORDER BY created_at DESC",
      ),
      bind(
        db,
        "SELECT e.id,e.round_number||' · '||e.track AS name FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id AND s.status<>'draft' WHERE e.season_id=? AND EXISTS(SELECT 1 FROM gt_steward_decisions d WHERE d.event_id=e.id AND d.status<>'draft') ORDER BY e.round_number",
        season,
      ),
      bind(
        db,
        "SELECT class_key AS id,label AS name FROM gt_public_classes c JOIN gt_seasons s ON s.id=c.season_id AND s.status<>'draft' WHERE c.season_id=? ORDER BY sort_order",
        season,
      ),
    ])
    return reply({ seasons: seasons.results, races: races.results, classes: classes.results })
  }
  const id = p.get('id')
  if (id) {
    const row = await bind(
      db,
      'SELECT d.id,d.status,d.document,d.revision,d.published_at AS publishedAt' +
        publicFrom +
        ' AND d.id=?',
      id,
    ).first()
    if (!row) return reply({ error: 'Decision not found.' }, 404)
    const [versions, files] = await db.batch([
      bind(
        db,
        'SELECT revision,status,document,reason,created_at AS createdAt FROM gt_steward_versions WHERE decision_id=? ORDER BY revision DESC',
        id,
      ),
      bind(db, 'SELECT id,filename FROM gt_steward_evidence WHERE decision_id=? AND public=1', id),
    ])
    return reply({
      ...row,
      document: JSON.parse(row.document),
      versions: versions.results.map((v) => ({ ...v, document: JSON.parse(v.document) })),
      files: files.results,
    })
  }
  const filters = [],
    values = []
  for (const [param, col] of Object.entries({
    event: 'event_id',
    season: 'season_id',
    driverKey: 'driver_key',
    class: 'class_key',
    kind: 'kind',
    status: 'status',
  })) {
    if (p.get(param)) {
      filters.push('d.' + col + '=?')
      values.push(p.get(param))
    }
  }
  for (const [param, col] of [
    ['ticket', 'd.ticket'],
    ['driver', "json_extract(d.document,'$.driver')"],
  ]) {
    if (p.get(param)) {
      filters.push('instr(lower(' + col + '),lower(?))>0')
      values.push(p.get(param).slice(0, 100))
    }
  }
  const page = Math.min(100000, Math.max(0, Math.trunc(Number(p.get('page')) || 0)))
  const order = p.get('sort') === 'oldest' ? 'ASC' : 'DESC'
  const rows = await bind(
    db,
    'SELECT d.id,d.status,d.document,d.updated_at AS updatedAt' +
      publicFrom +
      (filters.length ? ' AND ' + filters.join(' AND ') : '') +
      ' ORDER BY d.updated_at ' +
      order +
      ',d.id ' +
      order +
      ' LIMIT 26 OFFSET ?',
    ...values,
    page * 25,
  ).all()
  const result = {
    rows: rows.results.slice(0, 25).map((r) => ({ ...r, document: JSON.parse(r.document) })),
    more: rows.results.length > 25,
  }
  if (p.has('original') && p.get('event')) {
    const records = await bind(
      db,
      `SELECT f.original FROM gt_steward_original_rows f JOIN gt_imports i ON i.id=f.import_id JOIN gt_seasons s ON s.id=i.season_id
     WHERE f.event_id=? AND s.status<>'draft' ORDER BY f.original->>'$.overallPosition'`,
      p.get('event'),
    ).all()
    result.original = records.results.map((row) => {
      const { driver, classKey, overallPosition, classPosition, total, team, status } = JSON.parse(
        row.original,
      )
      return { driver, classKey, overallPosition, classPosition, total, team, status }
    })
  }
  return reply(result)
}
