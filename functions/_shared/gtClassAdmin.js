const fail = (error, status = 400) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function changeSeasonClasses(db, body) {
  const seasonId = body.seasonId
  if (typeof seasonId !== 'string') return fail('Select a GT season.')
  const season = await db.prepare('SELECT status,is_complete FROM gt_seasons WHERE id=?').bind(seasonId).first()
  if (!season) return fail('That season no longer exists.', 404)
  if (season.status === 'archived' || season.is_complete) return fail('Class settings are locked for this season.', 409)
  if (body.action === 'createClass') {
    const label = typeof body.label === 'string' ? body.label.trim() : ''
    if (!label || label.length > 100 || (body.vehicleCategory != null && !['GT3','GTP'].includes(body.vehicleCategory)))
      return fail('Enter a class name and select a listed vehicle category or leave it unspecified.')
    const created = await db.prepare(`INSERT INTO gt_season_classes(season_id,class_key,label,sort_order,vehicle_category)
      SELECT ?,?,?,coalesce((SELECT max(sort_order) FROM gt_season_classes WHERE season_id=?),0)+1,?
      FROM gt_seasons WHERE id=? AND status<>'archived' AND is_complete=0
      AND NOT EXISTS (SELECT 1 FROM gt_season_classes WHERE season_id=? AND is_retired=0 AND lower(label)=lower(?))`)
      .bind(seasonId, 'class-' + crypto.randomUUID(), label, seasonId, body.vehicleCategory ?? null, seasonId, seasonId, label).run()
    return created.meta.changes ? null : fail('The season is locked or a current class already uses that name.', 409)
  }
  const source = body.classKey
  const { results: definitions } = await db.prepare('SELECT class_key FROM gt_season_classes WHERE season_id=? AND is_retired=0').bind(seasonId).all()
  const available = new Set(definitions.map(row => row.class_key))
  if (!available.delete(source)) return fail('This class is no longer current. Reload Class Settings.', 409)
  const [drivers, teams] = await db.batch([
    db.prepare('SELECT customer_id AS id FROM gt_driver_assignments WHERE season_id=? AND class_key=? AND is_active=1').bind(seasonId, source),
    db.prepare('SELECT id FROM gt_teams WHERE season_id=? AND class_key=?').bind(seasonId, source),
  ])
  for (const [rows, choices] of [[drivers.results, body.drivers], [teams.results, body.teams]]) {
    if (!choices || typeof choices !== 'object' || Array.isArray(choices) || Object.keys(choices).length !== rows.length ||
      rows.some(({ id }) => !Object.hasOwn(choices, id) || !available.has(choices[id])))
      return fail('Choose a replacement for every affected driver and team. Reload if the roster has changed.', 409)
  }
  const changes = []
  for (const { id } of drivers.results) {
    changes.push(
      db.prepare(`UPDATE gt_driver_assignments SET is_active=0,updated_at=CURRENT_TIMESTAMP
        WHERE season_id=? AND customer_id=? AND class_key=? AND is_active=1`).bind(seasonId,id,source),
      db.prepare(`INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key,team_name,car_name,is_active)
        SELECT season_id,customer_id,driver_name,?,team_name,car_name,1 FROM gt_driver_assignments
        WHERE season_id=? AND customer_id=? AND class_key=? AND changes()=1
        ON CONFLICT(season_id,customer_id,class_key) DO UPDATE SET is_active=1,driver_name=excluded.driver_name,
          team_name=excluded.team_name,car_name=excluded.car_name,updated_at=CURRENT_TIMESTAMP`)
        .bind(body.drivers[id],seasonId,id,source),
    )
  }
  for (const { id } of teams.results) {
    changes.push(db.prepare('UPDATE gt_teams SET class_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND season_id=? AND class_key=?')
      .bind(body.teams[id],id,seasonId,source))
  }
  changes.push(db.prepare('UPDATE gt_season_classes SET is_retired=1 WHERE season_id=? AND class_key=?').bind(seasonId,source))
  try {
    await db.batch(changes)
  } catch (error) {
    if (String(error).includes('UNIQUE constraint failed: gt_teams')) return fail('A team with that name already exists in its replacement class. Choose another class or resolve the team name first.', 409)
    return fail('The roster, team list, or season changed. Reload Class Settings and review the replacements.', 409)
  }
  return null
}
