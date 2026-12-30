import {
  calculateAdvancement,
  calculateEventPoints,
  calculateSessionPoints,
  validateRaceFormat,
} from '../../../_shared/grrxRally.js'

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const one = (db, sql, ...values) => db.prepare(sql).bind(...values).first()
const many = async (db, sql, ...values) => (await db.prepare(sql).bind(...values).all()).results
const run = (db, sql, ...values) => db.prepare(sql).bind(...values).run()
const safeJson = (value, fallback) => {
  try { return JSON.parse(value) } catch { return fallback }
}
const randomId = () => crypto.randomUUID()
const text = (value) => typeof value === 'string' ? value.trim() : ''
const finite = (value, label) => {
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} must be a number.`)
  return number
}

function validateScoring(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('A scoring configuration is required.')
  if (!['cumulative', 'feature-only', 'best-session', 'selected-sessions'].includes(config.eventStrategy ?? 'cumulative')) {
    throw new Error('Choose a supported event scoring strategy.')
  }
  if (!config.tables || typeof config.tables !== 'object' || Array.isArray(config.tables)) throw new Error('Add at least one scoring table.')
  for (const [role, table] of Object.entries(config.tables)) {
    if (!table || !Array.isArray(table.positions)) throw new Error(`The ${role} scoring table needs position rows.`)
    const positions = new Set()
    for (const row of table.positions) {
      const position = Number(row.position)
      const points = Number(row.points)
      if (!Number.isInteger(position) || position < 1 || positions.has(position) || !Number.isFinite(points)) {
        throw new Error(`The ${role} scoring table has an invalid or duplicate position.`)
      }
      positions.add(position)
    }
    if (table.defaultPoints != null && !Number.isFinite(Number(table.defaultPoints))) throw new Error(`The ${role} default points must be a number.`)
    for (const [status, policy] of Object.entries(table.statuses ?? {})) {
      if (!['dns', 'dnf', 'dq', 'dnq', 'withdrawn', 'eliminated'].includes(status) || !['none', 'fixed', 'position'].includes(policy?.mode)) {
        throw new Error(`The ${role} table has an unsupported non-finish rule.`)
      }
      if (policy.mode === 'fixed' && !Number.isFinite(Number(policy.points))) throw new Error(`The ${role} ${status.toUpperCase()} score must be numeric.`)
    }
  }
  if (config.tiebreakers != null && (!Array.isArray(config.tiebreakers) || config.tiebreakers.some((key) => !['featureWins', 'podiums', 'heatWins', 'poles', 'fastestLaps', 'eventsEntered'].includes(key)))) {
    throw new Error('Choose supported championship tiebreakers.')
  }
  if (config.bonuses != null && !Array.isArray(config.bonuses)) throw new Error('Bonus rules must be a list.')
  for (const bonus of config.bonuses ?? []) {
    if (!text(bonus.id) || !text(bonus.name) || !Number.isFinite(Number(bonus.points)) || !['pole', 'fastest-lap', 'session-win', 'participation', 'manual'].includes(bonus.condition)) {
      throw new Error('Every bonus needs a name, ID, supported condition, and numeric points value.')
    }
  }
  return config
}

async function eventBundle(db, eventId) {
  const event = await one(db, `SELECT id,season_id AS seasonId,round_number AS round,name,track,track_config AS trackConfig,
    race_date AS date,race_time AS time,timezone,race_type AS raceType,status,description,format_template_id AS formatTemplateId,
    scoring_template_id AS scoringTemplateId,format_snapshot_json AS formatSnapshot,scoring_snapshot_json AS scoringSnapshot
    FROM grrx_events WHERE id=?`, eventId)
  if (!event) return null
  event.format = safeJson(event.formatSnapshot, { sessions: [], advancementRules: [] })
  event.scoring = safeJson(event.scoringSnapshot, { eventStrategy: 'cumulative', tables: {} })
  delete event.formatSnapshot
  delete event.scoringSnapshot
  event.sessions = await many(db, `SELECT event_id AS eventId,session_key AS key,session_order AS orderNumber,name,role,status,
    max_grid_size AS maxGridSize,laps,duration_minutes AS durationMinutes,scoring_mode AS scoringMode,definition_json AS definitionJson
    FROM grrx_event_sessions WHERE event_id=? ORDER BY session_order`, eventId)
  event.sessions = event.sessions.map((session) => ({ ...safeJson(session.definitionJson, {}), ...session, definitionJson: undefined }))
  event.entries = await many(db, `SELECT session_key AS sessionKey,driver_key AS driverKey,customer_id AS customerId,driver_name AS driverName,
    starting_position AS startingPosition,assignment_source AS assignmentSource,random_seed AS randomSeed
    FROM grrx_session_entries WHERE event_id=? ORDER BY session_key,starting_position,driver_name`, eventId)
  event.results = await many(db, `SELECT id,session_key AS sessionKey,driver_key AS driverKey,customer_id AS customerId,driver_name AS driverName,
    start_position AS startPosition,finish_position AS finishPosition,laps_completed AS lapsCompleted,fastest_lap AS fastestLap,
    status,bonus_flags_json AS bonusFlagsJson,progression_points AS progressionPoints,championship_points AS championshipPoints,
    bonus_points AS bonusPoints,manual_adjustment AS manualAdjustment,note
    FROM grrx_session_results WHERE event_id=? ORDER BY session_key,finish_position,driver_name`, eventId)
  event.results = event.results.map((row) => ({ ...row, fastestLap: Boolean(row.fastestLap), bonusFlags: safeJson(row.bonusFlagsJson, []), bonusFlagsJson: undefined }))
  event.eventPoints = await many(db, `SELECT driver_key AS driverKey,driver_name AS driverName,total_points AS totalPoints,breakdown_json AS breakdownJson
    FROM grrx_event_points WHERE event_id=? ORDER BY total_points DESC,driver_name`, eventId)
  event.eventPoints = event.eventPoints.map((row) => ({ ...safeJson(row.breakdownJson, {}), driverKey: row.driverKey, driverName: row.driverName, totalPoints: row.totalPoints }))
  return event
}

async function adminState(db, url) {
  const seasons = await many(db, `SELECT id,name,year,start_date AS startDate,end_date AS endDate,status,is_complete AS isComplete,
    default_format_template_id AS defaultFormatTemplateId,default_scoring_template_id AS defaultScoringTemplateId
    FROM grrx_seasons ORDER BY created_at DESC,id DESC`)
  const requestedSeason = url.searchParams.get('season')
  const season = seasons.find((item) => item.id === requestedSeason) ?? seasons.find((item) => item.status === 'active') ?? seasons[0] ?? null
  const [formatRows, scoringRows] = await Promise.all([
    many(db, 'SELECT id,name,race_type AS raceType,config_json AS configJson,archived FROM grrx_format_templates ORDER BY archived,name'),
    many(db, 'SELECT id,name,config_json AS configJson,archived FROM grrx_scoring_templates ORDER BY archived,name'),
  ])
  const formatTemplates = formatRows.map((row) => ({ ...row, archived: Boolean(row.archived), config: safeJson(row.configJson, {}) }))
  const scoringTemplates = scoringRows.map((row) => ({ ...row, archived: Boolean(row.archived), config: safeJson(row.configJson, {}) }))
  const sportingCode = await one(db, "SELECT value FROM grrx_league_settings WHERE setting_key='sporting-code'")
  if (!season) return { seasons, season: null, roster: [], events: [], formatTemplates, scoringTemplates, selectedEvent: null, sportingCode: sportingCode?.value ?? '' }
  const [roster, eventRows] = await Promise.all([
    many(db, `SELECT id,season_id AS seasonId,driver_key AS driverKey,customer_id AS customerId,driver_name AS driverName,active
      FROM grrx_roster_entries WHERE season_id=? ORDER BY active DESC,driver_name`, season.id),
    many(db, `SELECT id,season_id AS seasonId,round_number AS round,name,track,track_config AS trackConfig,race_date AS date,
      race_time AS time,timezone,race_type AS raceType,status,description,format_template_id AS formatTemplateId,scoring_template_id AS scoringTemplateId
      FROM grrx_events WHERE season_id=? ORDER BY race_date,round_number`, season.id),
  ])
  const selectedEventId = url.searchParams.get('event')
  return {
    seasons,
    season,
    roster: roster.map((item) => ({ ...item, active: Boolean(item.active) })),
    events: eventRows,
    formatTemplates,
    scoringTemplates,
    selectedEvent: selectedEventId ? await eventBundle(db, selectedEventId) : null,
    sportingCode: sportingCode?.value ?? '',
  }
}

async function writeAudit(db, request, eventId, action, before, after) {
  const actor = request.headers.get('Cf-Access-Authenticated-User-Email') || request.headers.get('cf-access-authenticated-user-email') || null
  await run(db, `INSERT INTO grrx_audit_log(id,event_id,actor,action,before_json,after_json) VALUES(?,?,?,?,?,?)`,
    randomId(), eventId ?? null, actor, action, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after))
}

async function persistFormatSessions(db, eventId, format) {
  const existing = await many(db, 'SELECT session_key AS key FROM grrx_event_sessions WHERE event_id=?', eventId)
  const wanted = new Set(format.sessions.map((session) => session.key))
  const removals = existing.filter((session) => !wanted.has(session.key))
  if (removals.length) {
    for (const row of removals) await run(db, 'DELETE FROM grrx_event_sessions WHERE event_id=? AND session_key=?', eventId, row.key)
  }
  const statements = format.sessions.map((session, index) => db.prepare(`INSERT INTO grrx_event_sessions
    (event_id,session_key,session_order,name,role,max_grid_size,laps,duration_minutes,scoring_mode,definition_json)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id,session_key) DO UPDATE SET
    session_order=excluded.session_order,name=excluded.name,role=excluded.role,max_grid_size=excluded.max_grid_size,
    laps=excluded.laps,duration_minutes=excluded.duration_minutes,scoring_mode=excluded.scoring_mode,definition_json=excluded.definition_json`)
    .bind(eventId, session.key, Number(session.order ?? index + 1), session.name, session.role, Number(session.maxGridSize),
      session.laps == null ? null : Number(session.laps), session.durationMinutes == null ? null : Number(session.durationMinutes),
      session.scoringMode ?? 'championship', JSON.stringify(session)))
  if (statements.length) await db.batch(statements)
}

async function recalculateEvent(db, eventId) {
  const event = await one(db, 'SELECT season_id AS seasonId,format_snapshot_json AS formatSnapshot,scoring_snapshot_json AS scoringSnapshot FROM grrx_events WHERE id=?', eventId)
  if (!event) throw new Error('That GRRx Rally event no longer exists.')
  const format = safeJson(event.formatSnapshot, { sessions: [], advancementRules: [] })
  const scoring = safeJson(event.scoringSnapshot, { eventStrategy: 'cumulative', tables: {} })
  const sessions = await many(db, `SELECT session_key AS key,name,role,session_order AS orderNumber,max_grid_size AS maxGridSize,
    scoring_mode AS scoringMode,definition_json AS definitionJson FROM grrx_event_sessions WHERE event_id=? ORDER BY session_order`, eventId)
  const results = await many(db, `SELECT id,session_key AS sessionKey,driver_key AS driverKey,driver_name AS driverName,
    start_position AS startPosition,finish_position AS finishPosition,laps_completed AS lapsCompleted,fastest_lap AS fastestLap,
    status,bonus_flags_json AS bonusFlagsJson,manual_adjustment AS manualAdjustment
    FROM grrx_session_results WHERE event_id=?`, eventId)
  const normalizedSessions = sessions.map((session) => ({ ...safeJson(session.definitionJson, {}), ...session }))
  const normalizedResults = results.map((row) => ({ ...row, fastestLap: Boolean(row.fastestLap), bonusFlags: safeJson(row.bonusFlagsJson, []) }))
  const scoredResults = normalizedSessions.flatMap((session) => calculateSessionPoints(session,
    normalizedResults.filter((row) => row.sessionKey === session.key), scoring))
  const points = calculateEventPoints(normalizedSessions, scoredResults, scoring)
  const adjustments = await many(db, 'SELECT driver_key AS driverKey,driver_name AS driverName,points,reason FROM grrx_event_adjustments WHERE event_id=?', eventId)
  const adjustmentByDriver = new Map(adjustments.map((row) => [row.driverKey, row]))
  for (const row of points) {
    const adjustment = adjustmentByDriver.get(row.driverKey)
    row.eventAdjustment = Number(adjustment?.points) || 0
    row.adjustmentReason = adjustment?.reason ?? ''
    row.totalPoints += row.eventAdjustment
  }
  const statements = scoredResults.map((row) => db.prepare(`UPDATE grrx_session_results SET progression_points=?,championship_points=?,bonus_points=?,manual_adjustment=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND event_id=?`)
    .bind(row.progressionPoints, row.championshipPoints, row.bonusPoints, row.manualAdjustment, row.id, eventId))
  statements.push(db.prepare('DELETE FROM grrx_event_points WHERE event_id=?').bind(eventId))
  for (const row of points) {
    statements.push(db.prepare(`INSERT INTO grrx_event_points(event_id,season_id,driver_key,driver_name,total_points,breakdown_json)
      VALUES(?,?,?,?,?,?)`).bind(eventId, event.seasonId, row.driverKey, row.driverName, row.totalPoints, JSON.stringify(row)))
  }
  statements.push(db.prepare(`UPDATE grrx_events SET status=CASE WHEN status='official' THEN 'provisional' ELSE status END,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(eventId))
  if (statements.length) await db.batch(statements)
  return { points, results: scoredResults }
}

async function getEvent(db, eventId) {
  return one(db, `SELECT id,season_id AS seasonId,round_number AS round,name,track,track_config AS trackConfig,race_date AS date,
    race_time AS time,timezone,race_type AS raceType,status,description,format_snapshot_json AS formatSnapshot,
    scoring_snapshot_json AS scoringSnapshot FROM grrx_events WHERE id=?`, eventId)
}

async function onAction(db, request, body) {
  if (body.action === 'saveSportingCode') {
    const content = typeof body.content === 'string' ? body.content.slice(0, 50000) : ''
    await run(db, `INSERT INTO grrx_league_settings(setting_key,value) VALUES('sporting-code',?)
      ON CONFLICT(setting_key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`, content)
    await writeAudit(db, request, null, 'sporting-code-saved', null, { length: content.length })
    return
  }

  if (body.action === 'saveManualAdvancement') {
    const event = await getEvent(db, text(body.eventId))
    if (!event) throw new Error('That GRRx Rally event no longer exists.')
    const format = safeJson(event.formatSnapshot, {})
    const rule = (format.advancementRules ?? []).find((item) => item.id === text(body.ruleId) && item.criteria === 'manual')
    if (!rule) throw new Error('That manual advancement rule is unavailable.')
    const keys = Array.isArray(body.driverKeys) ? [...new Set(body.driverKeys.filter((key) => typeof key === 'string' && key.trim()).map((key) => key.trim()))] : []
    if (keys.length > 128) throw new Error('Choose no more than 128 drivers for a manual advancement rule.')
    const roster = new Set((await many(db, 'SELECT driver_key FROM grrx_roster_entries WHERE season_id=? AND active=1', event.seasonId)).map((row) => row.driver_key))
    if (keys.some((key) => !roster.has(key))) throw new Error('Manual advancement selections must come from the active season roster.')
    const before = rule.manualDriverKeys ?? []
    const advancementRules = format.advancementRules.map((item) => item.id === rule.id ? { ...item, manualDriverKeys: keys } : item)
    await run(db, 'UPDATE grrx_events SET format_snapshot_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', JSON.stringify({ ...format, advancementRules }), event.id)
    await writeAudit(db, request, event.id, 'manual-advancement-saved', before, keys)
    return
  }

  if (body.action === 'saveSeason') {
    const item = body.season ?? {}
    const id = text(item.id) || randomId()
    const name = text(item.name)
    const status = item.status ?? 'draft'
    if (!name || !['draft', 'active', 'archived'].includes(status)) throw new Error('Enter a season name and valid season status.')
    for (const [field, table] of [['defaultFormatTemplateId', 'grrx_format_templates'], ['defaultScoringTemplateId', 'grrx_scoring_templates']]) {
      const templateId = text(item[field])
      if (templateId && !await one(db, `SELECT id FROM ${table} WHERE id=? AND archived=0`, templateId)) {
        throw new Error('Choose an available template for the season defaults.')
      }
    }
    if (status === 'active') await run(db, `UPDATE grrx_seasons SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE status='active' AND id<>?`, id)
    const existing = await one(db, 'SELECT id FROM grrx_seasons WHERE id=?', id)
    await run(db, `INSERT INTO grrx_seasons(id,name,year,start_date,end_date,status,is_complete,default_format_template_id,default_scoring_template_id)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,year=excluded.year,start_date=excluded.start_date,end_date=excluded.end_date,
      status=excluded.status,is_complete=excluded.is_complete,default_format_template_id=excluded.default_format_template_id,
      default_scoring_template_id=excluded.default_scoring_template_id,updated_at=CURRENT_TIMESTAMP`, id, name,
      text(item.year) || null, text(item.startDate) || null, text(item.endDate) || null, status, item.isComplete ? 1 : 0,
      text(item.defaultFormatTemplateId) || null, text(item.defaultScoringTemplateId) || null)
    if (!existing && body.copyRosterFrom) {
      const roster = await many(db, 'SELECT driver_key,customer_id,driver_name,active FROM grrx_roster_entries WHERE season_id=? AND active=1', body.copyRosterFrom)
      if (roster.length) await db.batch(roster.map((driver) => db.prepare(`INSERT INTO grrx_roster_entries(id,season_id,driver_key,customer_id,driver_name,active) VALUES(?,?,?,?,?,1)`)
        .bind(randomId(), id, driver.driver_key, driver.customer_id, driver.driver_name)))
    }
    await writeAudit(db, request, null, 'season-saved', null, { id, name, status })
    return
  }

  if (body.action === 'saveRosterEntry') {
    const entry = body.entry ?? {}
    const seasonId = text(entry.seasonId)
    const driverName = text(entry.driverName)
    const customerId = entry.customerId == null || entry.customerId === '' ? null : Number(entry.customerId)
    if (customerId != null && (!Number.isInteger(customerId) || customerId < 1 || customerId > 999999999999)) throw new Error('Enter a valid iRacing customer ID.')
    const driverKey = customerId != null ? String(customerId) : text(entry.driverKey) || `name:${driverName.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ')}`
    if (!seasonId || !driverName || !driverKey) throw new Error('Choose a season and enter a driver name.')
    const id = text(entry.id) || randomId()
    await run(db, `INSERT INTO grrx_roster_entries(id,season_id,driver_key,customer_id,driver_name,active) VALUES(?,?,?,?,?,?)
      ON CONFLICT(season_id,driver_key) DO UPDATE SET customer_id=excluded.customer_id,driver_name=excluded.driver_name,active=excluded.active,updated_at=CURRENT_TIMESTAMP`,
      id, seasonId, driverKey, customerId, driverName, entry.active === false ? 0 : 1)
    await writeAudit(db, request, null, 'roster-entry-saved', null, { seasonId, driverKey, driverName, active: entry.active !== false })
    return
  }

  if (body.action === 'saveFormatTemplate') {
    const template = body.template ?? {}
    const id = text(template.id) || randomId()
    const name = text(template.name)
    const raceType = template.raceType
    const config = template.config
    if (!name || !['standard', 'heat'].includes(raceType)) throw new Error('Enter a template name and race type.')
    if (config?.raceType && config.raceType !== raceType) throw new Error('Template race type and format race type do not match.')
    validateRaceFormat(config)
    await run(db, `INSERT INTO grrx_format_templates(id,name,race_type,config_json,archived) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,race_type=excluded.race_type,config_json=excluded.config_json,archived=excluded.archived,updated_at=CURRENT_TIMESTAMP`,
      id, name, raceType, JSON.stringify({ ...config, raceType }), template.archived ? 1 : 0)
    await writeAudit(db, request, null, 'format-template-saved', null, { id, name, raceType })
    return
  }

  if (body.action === 'saveScoringTemplate') {
    const template = body.template ?? {}
    const id = text(template.id) || randomId()
    const name = text(template.name)
    if (!name) throw new Error('Enter a scoring template name.')
    const config = validateScoring(template.config)
    await run(db, `INSERT INTO grrx_scoring_templates(id,name,config_json,archived) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,config_json=excluded.config_json,archived=excluded.archived,updated_at=CURRENT_TIMESTAMP`,
      id, name, JSON.stringify(config), template.archived ? 1 : 0)
    await writeAudit(db, request, null, 'scoring-template-saved', null, { id, name })
    return
  }

  if (body.action === 'saveEvent') {
    const item = body.event ?? {}
    const id = text(item.id) || randomId()
    const seasonId = text(item.seasonId)
    const name = text(item.name)
    const track = text(item.track)
    const raceType = item.raceType
    if (!seasonId || !name || !track || !text(item.date) || !['standard', 'heat'].includes(raceType)) throw new Error('Enter the season, event name, track, date, and race type.')
    if (!await one(db, 'SELECT id FROM grrx_seasons WHERE id=?', seasonId)) throw new Error('That GRRx Rally season no longer exists.')
    let format = item.format
    if (item.formatTemplateId) {
      const template = await one(db, 'SELECT race_type AS raceType,config_json AS configJson FROM grrx_format_templates WHERE id=? AND archived=0', item.formatTemplateId)
      if (!template) throw new Error('That race format template is not available.')
      if (template.raceType !== raceType) throw new Error('The selected template uses a different race type.')
      if (!format) format = safeJson(template.configJson, {})
    }
    if (!format && raceType === 'standard') format = { raceType, sessions: [{ key: 'race', name: 'Race', role: 'feature', order: 1, maxGridSize: 40, scoringMode: 'championship', primaryEvent: true }], advancementRules: [] }
    if (!format) throw new Error('Choose or build a heat racing format template first.')
    validateRaceFormat(format)
    if (format.raceType && format.raceType !== raceType) throw new Error('The selected format uses a different race type.')
    format = { ...format, raceType }
    const scoringTemplate = item.scoringTemplateId
      ? await one(db, 'SELECT config_json AS configJson FROM grrx_scoring_templates WHERE id=? AND archived=0', item.scoringTemplateId)
      : null
    if (item.scoringTemplateId && !scoringTemplate) throw new Error('That scoring configuration is not available.')
    const scoring = item.scoring ?? (scoringTemplate ? safeJson(scoringTemplate.configJson, null) : null) ?? { eventStrategy: 'cumulative', tables: {} }
    validateScoring(scoring)
    const prior = await getEvent(db, id)
    if (prior) {
      const results = await one(db, 'SELECT COUNT(*) AS count FROM grrx_session_results WHERE event_id=?', id)
      const formatChanged = prior.formatSnapshot !== JSON.stringify(format)
      const scoringChanged = prior.scoringSnapshot !== JSON.stringify(scoring)
      if (Number(results?.count) && formatChanged) return json({ error: 'This event has results. Changing its session structure needs an explicit result migration workflow.', resultsCount: Number(results.count) }, 409)
      if (Number(results?.count) && scoringChanged && body.confirmScoringRecalculation !== true) return json({ error: 'Scoring changes affect published results. Confirm recalculation to apply this event snapshot.', resultsCount: Number(results.count), requiresConfirmation: true }, 409)
    }
    await run(db, `INSERT INTO grrx_events(id,season_id,round_number,name,track,track_config,race_date,race_time,timezone,race_type,status,description,
      format_template_id,scoring_template_id,format_snapshot_json,scoring_snapshot_json)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET season_id=excluded.season_id,round_number=excluded.round_number,name=excluded.name,
      track=excluded.track,track_config=excluded.track_config,race_date=excluded.race_date,race_time=excluded.race_time,timezone=excluded.timezone,
      race_type=excluded.race_type,description=excluded.description,format_template_id=excluded.format_template_id,scoring_template_id=excluded.scoring_template_id,
      format_snapshot_json=excluded.format_snapshot_json,scoring_snapshot_json=excluded.scoring_snapshot_json,updated_at=CURRENT_TIMESTAMP`,
      id, seasonId, Number(item.round) || 1, name, track, text(item.trackConfig) || null, text(item.date), text(item.time) || null,
      text(item.timezone) || 'America/New_York', raceType, prior?.status ?? 'scheduled', text(item.description) || null,
      text(item.formatTemplateId) || null, text(item.scoringTemplateId) || null, JSON.stringify(format), JSON.stringify(scoring))
    await persistFormatSessions(db, id, format)
    if (prior && prior.scoringSnapshot !== JSON.stringify(scoring)) await recalculateEvent(db, id)
    await writeAudit(db, request, id, prior ? 'event-updated' : 'event-created', prior, { ...item, id, format, scoring })
    return
  }

  if (body.action === 'saveSessionEntries') {
    const event = await getEvent(db, text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const sessionKey = text(body.sessionKey)
    const session = await one(db, 'SELECT max_grid_size AS maxGridSize FROM grrx_event_sessions WHERE event_id=? AND session_key=?', event.id, sessionKey)
    if (!session) throw new Error('That session no longer exists.')
    const entries = Array.isArray(body.entries) ? body.entries : []
    if (entries.some((entry) => !entry || typeof entry !== 'object')) throw new Error('The session grid contains an invalid driver assignment.')
    if (entries.length > Number(session.maxGridSize)) throw new Error('The assigned drivers exceed this session’s grid size.')
    if (new Set(entries.map((row) => row.driverKey)).size !== entries.length) throw new Error('A driver can only be assigned once to a session.')
    const positions = entries.map((entry, index) => Number(entry.startingPosition) || index + 1)
    if (positions.some((position) => !Number.isInteger(position) || position < 1 || position > Number(session.maxGridSize)) || new Set(positions).size !== positions.length) {
      throw new Error('Session starting positions must be unique and within the configured grid size.')
    }
    const existingResults = await one(db, 'SELECT COUNT(*) AS count FROM grrx_session_results WHERE event_id=? AND session_key=?', event.id, sessionKey)
    if (Number(existingResults?.count) && body.confirmReplaceResults !== true) return json({ error: 'Changing this grid affects existing session results. Confirm the grid change first.', requiresConfirmation: true }, 409)
    const roster = new Set((await many(db, 'SELECT driver_key FROM grrx_roster_entries WHERE season_id=? AND active=1', event.seasonId)).map((row) => row.driver_key))
    for (const entry of entries) if (!roster.has(entry.driverKey)) throw new Error(`Driver “${entry.driverName}” is not on this season’s active roster.`)
    const prior = await many(db, 'SELECT driver_key AS driverKey,driver_name AS driverName,starting_position AS startingPosition FROM grrx_session_entries WHERE event_id=? AND session_key=?', event.id, sessionKey)
    await run(db, 'DELETE FROM grrx_session_entries WHERE event_id=? AND session_key=?', event.id, sessionKey)
    if (Number(existingResults?.count)) await run(db, 'DELETE FROM grrx_session_results WHERE event_id=? AND session_key=?', event.id, sessionKey)
    if (entries.length) await db.batch(entries.map((entry, index) => db.prepare(`INSERT INTO grrx_session_entries(event_id,session_key,driver_key,customer_id,driver_name,starting_position,assignment_source,random_seed)
      VALUES(?,?,?,?,?,?,?,?)`).bind(event.id, sessionKey, entry.driverKey, entry.customerId ?? null, text(entry.driverName),
      Number(entry.startingPosition) || index + 1, entry.assignmentSource ?? 'manual', entry.randomSeed ?? null)))
    await writeAudit(db, request, event.id, 'session-grid-saved', prior, entries)
    return
  }

  if (body.action === 'saveSessionResults') {
    const event = await getEvent(db, text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const sessionKey = text(body.sessionKey)
    const session = await one(db, 'SELECT max_grid_size AS maxGridSize FROM grrx_event_sessions WHERE event_id=? AND session_key=?', event.id, sessionKey)
    if (!session) throw new Error('That session no longer exists.')
    const rows = Array.isArray(body.results) ? body.results : []
    if (rows.some((row) => !row || typeof row !== 'object')) throw new Error('The session classification contains an invalid result row.')
    if (rows.length > Number(session.maxGridSize)) throw new Error('The result list exceeds this session’s grid size.')
    if (new Set(rows.map((row) => row.driverKey)).size !== rows.length) throw new Error('A driver can only have one result in a session.')
    const validStatuses = new Set(['finished', 'dns', 'dnf', 'dq', 'dnq', 'withdrawn', 'eliminated'])
    const roster = new Map((await many(db, 'SELECT driver_key,customer_id,driver_name FROM grrx_roster_entries WHERE season_id=? AND active=1', event.seasonId)).map((row) => [row.driver_key, row]))
    for (const row of rows) {
      if (!roster.has(row.driverKey)) throw new Error(`Driver “${row.driverName}” is not on this season’s active roster.`)
      if (!validStatuses.has(String(row.status ?? 'finished').toLowerCase())) throw new Error(`Driver “${row.driverName}” has an unsupported status.`)
      if (String(row.status ?? 'finished').toLowerCase() === 'finished' && (row.finishPosition == null || row.finishPosition === '')) throw new Error(`Enter a finishing position for ${row.driverName}.`)
      for (const key of ['finishPosition', 'startPosition']) if (row[key] != null && row[key] !== '' && (!Number.isInteger(Number(row[key])) || Number(row[key]) < 1 || Number(row[key]) > 128)) throw new Error(`Driver “${row.driverName}” has an invalid ${key === 'finishPosition' ? 'finish' : 'starting'} position.`)
      if (!Number.isInteger(Number(row.lapsCompleted ?? 0)) || Number(row.lapsCompleted ?? 0) < 0) throw new Error(`Driver “${row.driverName}” has an invalid lap count.`)
    }
    const prior = await many(db, `SELECT driver_key AS driverKey,driver_name AS driverName,start_position AS startPosition,finish_position AS finishPosition,
      status,manual_adjustment AS manualAdjustment FROM grrx_session_results WHERE event_id=? AND session_key=?`, event.id, sessionKey)
    if (prior.length && body.confirmReplaceResults !== true) return json({ error: 'Saving these results replaces the existing session classification. Confirm the correction first.', existingResultCount: prior.length, requiresConfirmation: true }, 409)
    const entries = await many(db, 'SELECT driver_key AS driverKey,starting_position AS startingPosition FROM grrx_session_entries WHERE event_id=? AND session_key=?', event.id, sessionKey)
    const entryMap = new Map(entries.map((row) => [row.driverKey, row]))
    const statements = [db.prepare('DELETE FROM grrx_session_results WHERE event_id=? AND session_key=?').bind(event.id, sessionKey)]
    for (const row of rows) {
      const driver = roster.get(row.driverKey)
      const start = row.startPosition || entryMap.get(row.driverKey)?.startingPosition || null
      const flags = Array.isArray(row.bonusFlags) ? row.bonusFlags.filter((value) => typeof value === 'string') : []
      statements.push(db.prepare(`INSERT INTO grrx_session_results(id,event_id,session_key,driver_key,customer_id,driver_name,start_position,finish_position,
        laps_completed,fastest_lap,status,bonus_flags_json,manual_adjustment,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(randomId(), event.id, sessionKey, row.driverKey, driver.customer_id, driver.driver_name, start,
          row.finishPosition == null || row.finishPosition === '' ? null : Number(row.finishPosition), Number(row.lapsCompleted ?? 0), row.fastestLap ? 1 : 0,
          String(row.status ?? 'finished').toLowerCase(), JSON.stringify(flags), finite(row.manualAdjustment ?? 0, 'Manual adjustment'), text(row.note) || null))
      statements.push(db.prepare(`INSERT INTO grrx_session_entries(event_id,session_key,driver_key,customer_id,driver_name,starting_position,assignment_source)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(event_id,session_key,driver_key) DO UPDATE SET starting_position=excluded.starting_position,assignment_source='result-entry'`)
        .bind(event.id, sessionKey, row.driverKey, driver.customer_id, driver.driver_name, start, 'result-entry'))
    }
    statements.push(db.prepare(`UPDATE grrx_event_sessions SET status='complete' WHERE event_id=? AND session_key=?`).bind(event.id, sessionKey))
    statements.push(db.prepare(`UPDATE grrx_events SET status='provisional',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status<>'cancelled'`).bind(event.id))
    await db.batch(statements)
    await recalculateEvent(db, event.id)
    await writeAudit(db, request, event.id, 'session-results-saved', prior, rows)
    return
  }

  if (body.action === 'setSessionStatus') {
    const status = body.status
    if (!['scheduled', 'in-progress', 'complete', 'cancelled'].includes(status)) throw new Error('Choose a valid session status.')
    const session = await one(db, 'SELECT status FROM grrx_event_sessions WHERE event_id=? AND session_key=?', text(body.eventId), text(body.sessionKey))
    if (!session) throw new Error('That session no longer exists.')
    if (status === 'complete') {
      const count = await one(db, 'SELECT COUNT(*) AS count FROM grrx_session_results WHERE event_id=? AND session_key=?', text(body.eventId), text(body.sessionKey))
      if (!Number(count?.count)) throw new Error('Enter or confirm session results before marking the session complete.')
    }
    await run(db, 'UPDATE grrx_event_sessions SET status=? WHERE event_id=? AND session_key=?', status, text(body.eventId), text(body.sessionKey))
    await writeAudit(db, request, text(body.eventId), 'session-status-changed', session, { status, sessionKey: body.sessionKey })
    return
  }

  if (body.action === 'applyAdvancement') {
    const event = await getEvent(db, text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const format = safeJson(event.formatSnapshot, {})
    const rules = format.advancementRules ?? []
    const sessionRows = await many(db, `SELECT session_key AS key,name,role,session_order AS orderNumber,max_grid_size AS maxGridSize,definition_json AS definitionJson
      FROM grrx_event_sessions WHERE event_id=? ORDER BY session_order`, event.id)
    const sessions = sessionRows.map((session) => ({ ...safeJson(session.definitionJson, {}), ...session }))
    const resultRows = await many(db, `SELECT session_key AS sessionKey,driver_key AS driverKey,driver_name AS driverName,start_position AS startPosition,
      finish_position AS finishPosition,progression_points AS progressionPoints,status FROM grrx_session_results WHERE event_id=?`, event.id)
    const randomSeeds = {}
    const seededRules = rules.map((rule) => {
      if ((rule.gridMethod ?? 'source-finish') !== 'random' || rule.randomSeed) return rule
      const seed = randomId()
      randomSeeds[rule.id] = seed
      return { ...rule, randomSeed: seed }
    })
    const manualDrivers = await many(db, 'SELECT driver_key AS driverKey,driver_name AS driverName FROM grrx_roster_entries WHERE season_id=? AND active=1', event.seasonId)
    const calculated = calculateAdvancement(sessions, seededRules, resultRows, { randomSeeds, manualDrivers })
    const touched = [...new Set(Object.keys(calculated.assignments))]
    for (const key of touched) {
      const existingResults = await one(db, 'SELECT COUNT(*) AS count FROM grrx_session_results WHERE event_id=? AND session_key=?', event.id, key)
      if (Number(existingResults?.count) && body.confirmReplaceResults !== true) return json({ error: `The destination “${key}” already has results. Confirm before replacing its grid.`, requiresConfirmation: true }, 409)
    }
    const prior = await many(db, 'SELECT session_key AS sessionKey,driver_key AS driverKey,driver_name AS driverName,starting_position AS startingPosition FROM grrx_session_entries WHERE event_id=?', event.id)
    const statements = []
    for (const key of touched) {
      statements.push(db.prepare('DELETE FROM grrx_session_entries WHERE event_id=? AND session_key=?').bind(event.id, key))
      if (body.confirmReplaceResults === true) statements.push(db.prepare('DELETE FROM grrx_session_results WHERE event_id=? AND session_key=?').bind(event.id, key))
      for (const entry of calculated.assignments[key]) statements.push(db.prepare(`INSERT INTO grrx_session_entries(event_id,session_key,driver_key,driver_name,starting_position,assignment_source,random_seed)
        VALUES(?,?,?,?,?,'advancement',?)`).bind(event.id, key, entry.driverKey, entry.driverName, entry.startingPosition, entry.randomSeed))
    }
    if (Object.keys(randomSeeds).length) {
      const updated = { ...format, advancementRules: seededRules }
      statements.push(db.prepare('UPDATE grrx_events SET format_snapshot_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(JSON.stringify(updated), event.id))
    }
    if (statements.length) await db.batch(statements)
    await writeAudit(db, request, event.id, 'advancement-calculated', prior, calculated.assignments)
    return { advancement: calculated }
  }

  if (body.action === 'saveManualAdjustment') {
    const event = await getEvent(db, text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const amount = finite(body.points, 'Manual event adjustment')
    const driverKey = text(body.driverKey)
    const reason = text(body.reason)
    if (!driverKey || !reason) throw new Error('Choose a driver and enter a reason for the event adjustment.')
    const before = await one(db, 'SELECT driver_name AS driverName,points,reason FROM grrx_event_adjustments WHERE event_id=? AND driver_key=?', event.id, driverKey)
    const name = await one(db, 'SELECT driver_name AS driverName FROM grrx_event_points WHERE event_id=? AND driver_key=?', event.id, driverKey)
    if (!name) throw new Error('Recalculate the event before adjusting a driver total.')
    await run(db, `INSERT INTO grrx_event_adjustments(event_id,driver_key,driver_name,points,reason) VALUES(?,?,?,?,?)
      ON CONFLICT(event_id,driver_key) DO UPDATE SET driver_name=excluded.driver_name,points=excluded.points,reason=excluded.reason,updated_at=CURRENT_TIMESTAMP`,
      event.id, driverKey, name.driverName, amount, reason)
    const recalculated = await recalculateEvent(db, event.id)
    const current = recalculated.points.find((row) => row.driverKey === driverKey)
    await writeAudit(db, request, event.id, 'event-points-adjusted', before, { driverKey, points: amount, totalPoints: current?.totalPoints, reason })
    return
  }

  if (body.action === 'setEventStatus') {
    const event = await getEvent(db, text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const next = body.status
    if (next === 'official') {
      const sessions = await many(db, `SELECT session_key AS key,name,role,status FROM grrx_event_sessions WHERE event_id=? ORDER BY session_order`, event.id)
      const incomplete = sessions.filter((session) => !['complete', 'cancelled'].includes(session.status))
      if (incomplete.length) return json({ error: `Complete or cancel these sessions before making the event official: ${incomplete.map((item) => item.name).join(', ')}.`, incompleteSessions: incomplete.map((item) => item.name) }, 409)
      const results = await many(db, 'SELECT session_key AS sessionKey,driver_key AS driverKey,driver_name AS driverName,finish_position AS finishPosition,status FROM grrx_session_results WHERE event_id=?', event.id)
      const format = safeJson(event.formatSnapshot, {})
      const missingSources = (format.advancementRules ?? []).flatMap((rule) => rule.criteria === 'manual' ? [] : rule.sourceSessionKeys.filter((key) => !results.some((row) => row.sessionKey === key)))
      if (missingSources.length) return json({ error: 'Resolve advancement rules with missing source results before making the event official.', missingSourceSessions: [...new Set(missingSources)] }, 409)
    } else if (!['scheduled', 'in-progress', 'awaiting-results', 'provisional', 'cancelled'].includes(next)) throw new Error('Choose a valid event status.')
    await run(db, 'UPDATE grrx_events SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', next, event.id)
    await writeAudit(db, request, event.id, next === 'provisional' && event.status === 'official' ? 'event-reopened' : 'event-status-changed', { status: event.status }, { status: next })
    return
  }

  throw new Error('Unknown GRRx Rally admin action.')
}

export async function onRequestGet({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'GRRx Rally storage is not configured.' }, 503)
  try {
    return json(await adminState(env.INDYCAR_DB, new URL(request.url)))
  } catch (error) {
    console.error(JSON.stringify({ message: 'GRRx Rally admin read failed.', error: error instanceof Error ? error.message : String(error) }))
    return json({ error: 'Could not load GRRx Rally administration.' }, 500)
  }
}

export async function onRequestPost({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'GRRx Rally storage is not configured.' }, 503)
  const db = env.INDYCAR_DB
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'A valid GRRx Rally action is required.' }, 400)
  try {
    if (body.action === 'recalculateEvent') {
      const before = await one(db, 'SELECT status FROM grrx_events WHERE id=?', text(body.eventId))
      if (!before) return json({ error: 'That event no longer exists.' }, 404)
      if (before.status === 'official' && body.confirmOfficialRecalculation !== true) return json({ error: 'Recalculating an official event reopens it as provisional. Confirm this scoring change first.', requiresConfirmation: true }, 409)
      const result = await recalculateEvent(db, text(body.eventId))
      await writeAudit(db, request, text(body.eventId), 'event-recalculated', before, { driverCount: result.points.length })
    } else {
      const result = await onAction(db, request, body)
      if (result instanceof Response) return result
      if (result?.advancement) return json({ ...await adminState(db, new URL(request.url)), advancement: result.advancement })
    }
    return json(await adminState(db, new URL(request.url)))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The GRRx Rally update failed.'
    console.error(JSON.stringify({ message: 'GRRx Rally admin update failed.', error: message }))
    return json({ error: message }, 400)
  }
}
