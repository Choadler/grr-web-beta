import { classify, enrichParticipants, participantKey, projectionStatements, raceRowsSql } from '../../../_shared/gtClassification.js'
import { activeEffects, guard, hasEffects, parseDecision, raceState } from '../../../_shared/gtStewarding.js'
import { scoreRows } from '../../../_shared/gtRaceScoring.js'
import { canonicalGtTrackName } from '../../../_shared/gtTrackNames.js'
import { canonicalGtCarName } from '../../../_shared/gtCarNames.js'
import { automaticGroup, enqueueAutomatic, requestAnnouncementDelivery } from '../../../_shared/gtDiscord.js'
import { changeSeasonClasses } from '../../../_shared/gtClassAdmin.js'
import { deleteGtLogo } from '../../../_shared/gt-schedule-logo.js'

const json = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const defaultClasses = ['gt3-am', 'gt3-pro', 'gtp']

async function state(db) {
  const [seasons, seasonClasses, points, schedule, assignments, teams, imports, results] = await Promise.all([
    db
      .prepare(
        'SELECT id,name,status,is_complete AS isComplete,race_time AS raceTime,timezone,drop_weeks AS dropWeeks,drop_start_round AS dropStartRound,legacy_roster_fallback AS legacyRosterFallback FROM gt_seasons ORDER BY created_at DESC',
      )
      .all(),
    db.prepare('SELECT season_id,class_key,label,sort_order,vehicle_category,color,is_retired FROM gt_season_classes ORDER BY season_id,sort_order').all(),
    db.prepare('SELECT season_id,format_key,config_json FROM gt_format_points_configs').all(),
    db
      .prepare(
        `SELECT id,season_id AS seasonId,round_number AS round,race_date AS date,track,track_config AS trackConfig,laps,race_format AS format,status,
        classification_official AS official,subsession_id AS subsessionId,logo_id AS logoId,
        EXISTS(SELECT 1 FROM gt_steward_adjustments a WHERE a.event_id=gt_events.id) AS hasStewardingAdjustments
        FROM gt_events ORDER BY race_date,round_number`,
      )
      .all(),
    db
      .prepare(
        'SELECT id,season_id AS seasonId,customer_id AS customerId,driver_name AS driver,class_key AS classKey,team_name AS team,car_name AS car,is_active AS active FROM gt_display_assignments ORDER BY driver_name,is_active DESC,id DESC',
      )
      .all(),
    db
      .prepare(
        'SELECT id,season_id AS seasonId,team_name AS name,class_key AS classKey,car_name AS car,members_json AS membersJson FROM gt_teams ORDER BY team_name',
      )
      .all(),
    db
      .prepare(
        'SELECT id,season_id AS seasonId,event_id AS eventId,subsession_id AS subsessionId,filename,imported_at AS importedAt FROM gt_imports ORDER BY imported_at',
      )
      .all(),
    db
      .prepare(
        `SELECT id,event_id AS eventId,customer_id AS customerId,driver_name AS driver,class_key AS classKey,class_position AS classPosition,
      overall_position AS overallPosition,start_position AS start,finish_interval AS interval,laps_completed AS laps,laps_led AS lapsLed,incidents,status,
      best_lap_time AS bestLapTime,pole,fastest_lap AS fastestLap,team_name AS team,car_name AS car,base_points AS racePoints,bonus_points AS bonus,
      penalty_points AS penalty,total_points AS total FROM gt_display_results ORDER BY event_id,overall_position,id`,
      )
      .all(),
  ])
  const configs = {}
  for (const row of points.results)
    (configs[row.season_id] ??= {})[row.format_key] = JSON.parse(row.config_json)
  const classesBySeason = Object.fromEntries(seasons.results.map(season => [season.id, []]))
  for (const row of seasonClasses.results)
    (classesBySeason[row.season_id] ??= []).push({ key: row.class_key, label: row.label, sortOrder: row.sort_order, vehicleCategory: row.vehicle_category, color: row.color, ...(row.is_retired ? { retired: true } : {}) })
  const byEvent = {}
  for (const row of results.results) (byEvent[row.eventId] ??= []).push({ ...row, car: canonicalGtCarName(row.car) })
  return {
    seasons: seasons.results,
    classes: classesBySeason,
    points: configs,
    schedule: schedule.results,
    assignments: assignments.results.map((assignment) => ({
      ...assignment,
      car: canonicalGtCarName(assignment.car),
      active: Boolean(assignment.active),
    })),
    teams: teams.results.map((team) => {
      const members = JSON.parse(team.membersJson || '[]')
      return {
        ...team,
        car: canonicalGtCarName(team.car),
        memberIds: members.map((item) => Number(item.customerId)).filter(Boolean),
        memberNames: members.map((item) => String(item.driver || '')).filter(Boolean),
      }
    }),
    imports: imports.results,
    results: byEvent,
  }
}

const scoredStatements = (db,eventId,rows) => rows.map((driver) =>
      db
        .prepare(
          `UPDATE gt_results SET class_key=?,class_position=?,overall_position=?,pole=?,fastest_lap=?,team_name=?,car_name=?,base_points=?,bonus_points=?,penalty_points=?,total_points=? WHERE id=? AND event_id=?`,
        )
        .bind(
          driver.classKey,
          driver.classPosition,
          driver.overallPosition,
          driver.pole ? 1 : 0,
          driver.fastestLap ? 1 : 0,
          driver.team || '',
          canonicalGtCarName(driver.car),
          driver.racePoints,
          driver.bonus,
          driver.penalty,
          driver.total,
          driver.id,
          eventId,
        ),
    )

const rescoreSeasonFormat = async (db,seasonId,format,config) => {
  const events = await db.prepare("SELECT id FROM gt_events WHERE season_id=? AND race_format=? AND status='completed' AND classification_official=0").bind(seasonId,format).all()
  const statements=[]
  for(const event of events.results) {
    const state=await raceState(db,event.id)
    const scored=scoreRows(state.original,config)
    const active=activeEffects(state.decisions)
    const adjusted=classify(scored,active,config)
    statements.push(guard(db,state.event),db.prepare('DELETE FROM gt_steward_adjustments WHERE event_id=?').bind(event.id),
      ...scoredStatements(db,event.id,scored),...projectionStatements(db,event.id,adjusted,hasEffects(active)),
      db.prepare('INSERT OR REPLACE INTO gt_steward_race_points VALUES(?,?)').bind(event.id,JSON.stringify(config)))
  }
  return statements
}

export async function onRequestGet({ env, request }) {
  if (!env.INDYCAR_DB) return json({ error: 'INDYCAR_DB is not configured.' }, 503)
  const importId = new URL(request.url).searchParams.get('import')
  if (importId) {
    const source = await env.INDYCAR_DB.prepare(`SELECT i.id,i.season_id AS seasonId,i.event_id AS eventId,i.filename,i.imported_at AS importedAt,i.raw_json AS rawJson,
      s.name AS seasonName,e.round_number AS round,e.track FROM gt_imports i
      JOIN gt_seasons s ON s.id=i.season_id JOIN gt_events e ON e.id=i.event_id AND e.season_id=i.season_id WHERE i.id=?`).bind(importId).first()
    if (!source) return json({ error: 'That GT import was not found.' }, 404)
    return json({ ...source, rawJson: JSON.parse(source.rawJson) })
  }
  return json(await state(env.INDYCAR_DB))
}

export async function onRequestPost(context) {
  const { request, env } = context
  if (!env.INDYCAR_DB) return json({ error: 'INDYCAR_DB is not configured.' }, 503)
  const db = env.INDYCAR_DB
  const body = await request.json()
  const recordChange=(eventId,action,details)=>db.prepare('INSERT INTO gt_steward_audit(event_id,action,actor,details) VALUES(?,?,?,?)').bind(eventId,action,'discord:'+(context.data?.memberAdmin?.discord_id??'admin'),JSON.stringify(details))
  try {
    if (body.action === 'createClass' || body.action === 'removeClass') {
      const error = await changeSeasonClasses(db, body)
      if (error) return error
    } else if (body.action === 'saveClassPresentation') {
      if (typeof body.seasonId !== 'string' || !body.seasonId)
        return json({ error: 'Choose a GT season.' }, 400)
      const entries = Array.isArray(body.classes) ? body.classes.map((row) => ({
        key: typeof row?.key === 'string' ? row.key : '',
        label: typeof row?.label === 'string' ? row.label.trim() : '',
        color: row?.color,
      })) : []
      if (!entries.length || entries.some(({ key, label, color }) =>
        !key || !label || label.length > 100 || (color !== null && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))),
      )) return json({ error: 'Enter a class name of 1 to 100 characters and a valid class color.' }, 400)
      if (new Set(entries.map(({ label }) => label.toLowerCase())).size !== entries.length ||
        new Set(entries.map(({ key }) => key)).size !== entries.length)
        return json({ error: 'Class names and IDs must be unique within the season.' }, 400)
      const season = await db.prepare('SELECT id,status,is_complete FROM gt_seasons WHERE id=?').bind(body.seasonId).first()
      if (!season) return json({ error: 'That GT season does not exist.' }, 404)
      if (season.status === 'archived' || season.is_complete)
        return json({ error: 'Class settings are locked for completed and archived seasons.' }, 409)
      // Updating all rows in one statement also checks the class list at write time.
      const changed = await db.prepare(`WITH edits AS (
          SELECT json_extract(value,'$.key') AS class_key,json_extract(value,'$.label') AS label,
            json_extract(value,'$.color') AS color,CAST(key AS INTEGER)+1 AS sort_order FROM json_each(?)
        )
        UPDATE gt_season_classes AS c SET (label,color,sort_order)=(
          SELECT label,color,sort_order FROM edits WHERE edits.class_key=c.class_key
        )
        WHERE c.season_id=? AND c.is_retired=0 AND EXISTS (
          SELECT 1 FROM gt_seasons s WHERE s.id=c.season_id AND s.status<>'archived' AND s.is_complete=0
        ) AND (SELECT count(*) FROM gt_season_classes WHERE season_id=c.season_id AND is_retired=0)=?
        AND NOT EXISTS (SELECT class_key FROM edits EXCEPT SELECT class_key FROM gt_season_classes
          WHERE season_id=c.season_id AND is_retired=0)`).bind(JSON.stringify(entries),season.id,entries.length).run()
      if (!changed.meta.changes) return json({ error: 'The season or its classes changed. Reload and try again.' }, 409)
    } else if (body.action === 'saveSeason') {
      const item = body.season
      const dropWeeks = Math.max(0, Math.trunc(Number(item.dropWeeks) || 0))
      const dropStartRound = Math.max(1, Math.trunc(Number(item.dropStartRound) || 1))
      const existing = await db.prepare('SELECT id,status FROM gt_seasons WHERE id=?').bind(item.id).first()
      if (existing?.status === 'active' && item.status !== 'active') return json({ error: 'Set another GT season active before archiving the current public season.' }, 409)
      if (item.status === 'active')
        await db
          .prepare(
            "UPDATE gt_seasons SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE status='active' AND id<>?",
          )
          .bind(item.id)
          .run()
      await db
        .prepare(
          `INSERT INTO gt_seasons(id,name,status,is_complete,race_time,timezone,drop_weeks,drop_start_round) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,status=excluded.status,is_complete=excluded.is_complete,race_time=excluded.race_time,timezone=excluded.timezone,drop_weeks=excluded.drop_weeks,drop_start_round=excluded.drop_start_round,updated_at=CURRENT_TIMESTAMP`,
        )
        .bind(item.id, item.name, item.status, item.isComplete === true ? 1 : 0, item.raceTime, item.timezone, dropWeeks, dropStartRound)
        .run()
      if (!existing) {
        const sourceClasses = body.copyFrom
          ? await db.prepare('SELECT class_key,label,sort_order,vehicle_category,color FROM gt_season_classes WHERE season_id=? AND is_retired=0 ORDER BY sort_order').bind(body.copyFrom).all()
          : { results: defaultClasses.map((classKey, index) => ({ class_key: classKey, label: classKey === 'gtp' ? 'GTP' : classKey === 'gt3-am' ? 'GT3 AM' : 'GT3 Pro', sort_order: index + 1, vehicle_category: classKey === 'gtp' ? 'GTP' : 'GT3', color: null })) }
        if (sourceClasses.results.length) await db.batch(sourceClasses.results.map((entry) => db.prepare('INSERT INTO gt_season_classes(season_id,class_key,label,sort_order,vehicle_category,color) VALUES(?,?,?,?,?,?)').bind(item.id, entry.class_key, entry.label, entry.sort_order, entry.vehicle_category, entry.color)))
      }
      if (!existing && body.copyFrom) {
        const statements = []
        if (body.copy?.settings) {
          const sourceSeason = await db.prepare('SELECT drop_weeks AS dropWeeks,drop_start_round AS dropStartRound FROM gt_seasons WHERE id=?').bind(body.copyFrom).first()
          if (sourceSeason) statements.push(db.prepare('UPDATE gt_seasons SET drop_weeks=?,drop_start_round=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(sourceSeason.dropWeeks, sourceSeason.dropStartRound, item.id))
          const configs = await db.prepare('SELECT format_key,config_json FROM gt_format_points_configs WHERE season_id=?').bind(body.copyFrom).all()
          for (const config of configs.results) statements.push(db.prepare('INSERT INTO gt_format_points_configs(season_id,format_key,config_json) VALUES(?,?,?)').bind(item.id, config.format_key, config.config_json))
        }
        if (body.copy?.drivers || body.copy?.teams) {
          const drivers = await db.prepare('SELECT customer_id,driver_name,class_key,team_name,car_name FROM gt_driver_assignments WHERE season_id=? AND is_active=1').bind(body.copyFrom).all()
          for (const driver of drivers.results) statements.push(db.prepare('INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key,team_name,car_name) VALUES(?,?,?,?,?,?)').bind(item.id, driver.customer_id, driver.driver_name, driver.class_key, body.copy?.teams ? driver.team_name : '', driver.car_name))
        }
        if (body.copy?.teams) {
          const teams = await db.prepare('SELECT team_name,class_key,car_name,members_json FROM gt_teams WHERE season_id=?').bind(body.copyFrom).all()
          for (const team of teams.results) statements.push(db.prepare('INSERT INTO gt_teams(id,season_id,team_name,class_key,car_name,members_json) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(), item.id, team.team_name, team.class_key, team.car_name, team.members_json))
        }
        if (body.copy?.schedule) {
          const events = await db.prepare('SELECT round_number,race_date,track,track_config,laps,race_format FROM gt_events WHERE season_id=? ORDER BY round_number').bind(body.copyFrom).all()
          for (const event of events.results) statements.push(db.prepare("INSERT INTO gt_events(id,season_id,round_number,race_date,track,track_config,laps,race_format,status) VALUES(?,?,?,?,?,?,?,?,'scheduled')").bind(crypto.randomUUID(), item.id, event.round_number, event.race_date, event.track, event.track_config, event.laps, event.race_format))
        }
        if (statements.length) await db.batch(statements)
      }
    } else if (body.action === 'savePoints') {
      const config = body.points
      const changes = await rescoreSeasonFormat(db, body.seasonId, body.format, config)
      await db.batch([db.prepare('INSERT INTO gt_format_points_configs(season_id,format_key,config_json) VALUES(?,?,?) ON CONFLICT(season_id,format_key) DO UPDATE SET config_json=excluded.config_json,updated_at=CURRENT_TIMESTAMP')
        .bind(body.seasonId,body.format,JSON.stringify(config)), ...changes,recordChange(null,'rescore',{seasonId:body.seasonId,format:body.format})])
    } else if (body.action === 'saveTeam') {
      const team = body.team
      if (!team?.name || !team.classKey)
        return json({ error: 'Team name and class are required.' }, 400)
      const members = (team.memberNames ?? []).map((driver, index) => ({
        driver,
        customerId: Number(team.memberIds?.[index]) || null,
      }))
      const statements = [
        db
          .prepare(
            `INSERT INTO gt_teams(id,season_id,team_name,class_key,car_name,members_json) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET team_name=excluded.team_name,class_key=excluded.class_key,car_name=excluded.car_name,members_json=excluded.members_json,updated_at=CURRENT_TIMESTAMP`,
          )
          .bind(
            team.id,
            team.seasonId,
            team.name,
            team.classKey,
            canonicalGtCarName(team.car),
            JSON.stringify(members),
          ),
      ]
      for (const member of members) {
        if (member.customerId) {
          statements.push(
            db
              .prepare(
                "UPDATE gt_driver_assignments SET team_name=?,car_name=CASE WHEN ?<>'' THEN ? ELSE car_name END,updated_at=CURRENT_TIMESTAMP WHERE season_id=? AND customer_id=? AND is_active=1",
              )
              .bind(
                team.name,
                canonicalGtCarName(team.car),
                canonicalGtCarName(team.car),
                team.seasonId,
                member.customerId,
              ),
          )
          statements.push(
            db
              .prepare(
                "UPDATE gt_results SET team_name=?,car_name=CASE WHEN ?<>'' THEN ? ELSE car_name END WHERE season_id=? AND customer_id=?",
              )
              .bind(
                team.name,
                canonicalGtCarName(team.car),
                canonicalGtCarName(team.car),
                team.seasonId,
                member.customerId,
              ),
          )
        }
      }
      await db.batch(statements)
    } else if (body.action === 'deleteTeam') {
      const team = await db
        .prepare('SELECT season_id AS seasonId,team_name AS name FROM gt_teams WHERE id=?')
        .bind(body.teamId)
        .first()
      if (team)
        await db.batch([
          db.prepare('DELETE FROM gt_teams WHERE id=?').bind(body.teamId),
          db
            .prepare(
              "UPDATE gt_driver_assignments SET team_name='' WHERE season_id=? AND team_name=?",
            )
            .bind(team.seasonId, team.name),
        ])
    } else if (body.action === 'saveEvent') {
      const item = body.event
      await db
        .prepare(
          `INSERT INTO gt_events(id,season_id,round_number,race_date,track,track_config,laps,race_format,status,subsession_id) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET round_number=excluded.round_number,race_date=excluded.race_date,track=excluded.track,track_config=excluded.track_config,laps=excluded.laps,race_format=excluded.race_format,status=excluded.status,subsession_id=excluded.subsession_id,updated_at=CURRENT_TIMESTAMP`,
        )
        .bind(
          item.id,
          item.seasonId,
          item.round,
          item.date,
          canonicalGtTrackName(item.track),
          item.trackConfig || '',
          item.laps,
          item.format || 'standard',
          item.status,
          item.subsessionId ?? null,
        )
        .run()
    } else if (body.action === 'deleteEvent') {
      const event = await db.prepare('DELETE FROM gt_events WHERE id=? RETURNING logo_id').bind(body.eventId).first()
      await deleteGtLogo(env.GALLERY_BUCKET, event?.logo_id)
    } else if (body.action === 'saveAssignment') {
      const item = body.assignment
      await db
        .prepare(
          `INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key,team_name,car_name) VALUES(?,?,?,?,?,?) ON CONFLICT(season_id,customer_id,class_key) DO UPDATE SET driver_name=excluded.driver_name,team_name=excluded.team_name,car_name=excluded.car_name,updated_at=CURRENT_TIMESTAMP`,
        )
        .bind(
          item.seasonId,
          item.customerId,
          item.driver,
          item.classKey,
          item.team || '',
          canonicalGtCarName(item.car),
        )
        .run()
    } else if (body.action === 'moveAssignmentClass') {
      const item = body.assignment
      if (!item?.seasonId || !item.customerId || !item.driver || !item.classKey)
        return json({ error: 'A valid driver and destination class are required.' }, 400)
      if (!body.fromClassKey || body.fromClassKey === item.classKey)
        return json({ error: 'Choose a different destination class.' }, 400)
      const [targetAssignment, activeAssignment, historicalCar] = await db.batch([
        db.prepare('SELECT car_name AS car FROM gt_driver_assignments WHERE season_id=? AND customer_id=? AND class_key=?').bind(item.seasonId, item.customerId, item.classKey),
        db.prepare('SELECT car_name AS car FROM gt_driver_assignments WHERE season_id=? AND customer_id=? AND is_active=1').bind(item.seasonId, item.customerId),
        db.prepare("SELECT car_name AS car FROM gt_driver_assignments WHERE season_id=? AND customer_id=? AND trim(car_name)<>'' ORDER BY is_active DESC,updated_at DESC LIMIT 1").bind(item.seasonId, item.customerId),
      ])
      const car = canonicalGtCarName(item.car) || canonicalGtCarName(targetAssignment.results[0]?.car) || canonicalGtCarName(activeAssignment.results[0]?.car) || canonicalGtCarName(historicalCar.results[0]?.car)
      await db.batch([
        db
          .prepare(
            'UPDATE gt_driver_assignments SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE season_id=? AND customer_id=? AND is_active=1',
          )
          .bind(item.seasonId, item.customerId),
        db
          .prepare(
            `INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key,team_name,car_name,is_active) VALUES(?,?,?,?,?,?,1) ON CONFLICT(season_id,customer_id,class_key) DO UPDATE SET driver_name=excluded.driver_name,team_name=excluded.team_name,car_name=excluded.car_name,is_active=1,updated_at=CURRENT_TIMESTAMP`,
          )
          .bind(item.seasonId, item.customerId, item.driver, item.classKey, item.team || '', car),
      ])
    } else if (body.action === 'saveAssignments') {
      const items = Array.isArray(body.assignments)
        ? body.assignments.filter((item) => item.customerId && item.classKey)
        : []
      if (!items.length) return json({ error: 'No valid driver assignments were supplied.' }, 400)
      await db.batch(
        items.map((item) =>
          db.prepare(
            'INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key,team_name,car_name) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM gt_driver_assignments WHERE season_id=? AND customer_id=?)',
          ).bind(
            item.seasonId,
            item.customerId,
            item.driver,
            item.classKey,
            item.team || '',
            canonicalGtCarName(item.car),
            item.seasonId,
            item.customerId,
          ),
        ),
      )
    } else if (body.action === 'deleteAssignment')
      await db
        .prepare('DELETE FROM gt_driver_assignments WHERE season_id=? AND customer_id=? AND class_key=?')
        .bind(body.seasonId, body.customerId, body.classKey)
        .run()
    else if (body.action === 'deleteResults') {
      const event = await db
        .prepare('SELECT id,classification_official AS official FROM gt_events WHERE id=?')
        .bind(body.eventId)
        .first()
      if (!event) return json({ error: 'That event no longer exists.' }, 404)
      if (Number(event.official) === 1)
        return json({ error: 'Reopen this official classification in GT Stewarding before deleting its results.' }, 409)
      await db.batch([
        recordChange(body.eventId,'delete_results',{stewardingDecisionsPreserved:true}),
        db.prepare('DELETE FROM gt_steward_adjustments WHERE event_id=?').bind(body.eventId),
        db.prepare('DELETE FROM gt_results WHERE event_id=?').bind(body.eventId),
        db.prepare('DELETE FROM gt_imports WHERE event_id=?').bind(body.eventId),
        db
          .prepare(
            "UPDATE gt_events SET status='scheduled',subsession_id=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?",
          )
          .bind(body.eventId),
      ])
    }
    else if (body.action === 'publishResults') {
      const event = await db
        .prepare('SELECT id,season_id AS seasonId,race_format AS format,classification_official AS official,classification_version AS version,subsession_id AS subsessionId FROM gt_events WHERE id=? AND season_id=?')
        .bind(body.eventId, body.seasonId)
        .first()
      if (!event) return json({ error: 'That event no longer exists.' }, 404)
      const pointRow = await db
        .prepare(`SELECT coalesce((SELECT config FROM gt_steward_race_points WHERE event_id=? AND ?=1),
          (SELECT config_json FROM gt_format_points_configs WHERE season_id=? AND format_key=?)) AS config_json`)
        .bind(event.id,event.official,body.seasonId, event.format || 'standard')
        .first()
      if (!pointRow?.config_json) return json({ error: `Save the ${event.format || 'standard'} race format points table for this season before publishing.` }, 400)
      const drivers = body.drivers
      if (
        !Array.isArray(drivers) ||
        !drivers.length ||
        drivers.some((driver) => !driver.classKey)
      )
        return json({ error: 'Every driver must have a GRR class before publishing.' }, 400)
      const scored = scoreRows(drivers, pointRow ? JSON.parse(pointRow.config_json) : null)
      const [existing, decisions, source] = await db.batch([
        db.prepare(raceRowsSql).bind(event.id),
        db.prepare('SELECT * FROM gt_steward_decisions WHERE event_id=?').bind(event.id),
        db.prepare('SELECT raw_json FROM gt_imports WHERE event_id=? ORDER BY imported_at DESC LIMIT 1').bind(event.id)
      ])
      const raw = body.rawJson ?? body.preview
      if (event.official) {
        const fields = ['driver','customerId','classKey','classPosition','overallPosition','start','interval','laps','lapsLed','incidents','status','bestLapTime','team','car','racePoints','bonus','penalty','total']
        const comparable = rows => JSON.stringify([...rows].sort((a,b)=>a.overallPosition-b.overallPosition).map(row=>fields.map(key=>String(row[key]??''))))
        if (comparable(scored)===comparable(existing.results) && JSON.stringify(raw)===source.results[0]?.raw_json && event.subsessionId===(body.preview?.subsessionId??null)) return json(await state(db))
        return json({error:'Reopen this official classification in Penalties & Stewarding before replacing its import.'},409)
      }
      const newRows = enrichParticipants(scored,raw)
      for(const decision of decisions.results) if(newRows.filter(row=>participantKey(row)===decision.driver_key).length!==1)
        return json({error:'A driver referenced by a stewarding decision is missing or ambiguous in the replacement import.'},409)
      const records = decisions.results.map(parseDecision)
      for(const record of records.filter(row => ['published','amended'].includes(row.status) && ['dsq','points','time'].includes(row.document.kind))) {
        const driver = newRows.find(row => row.key === record.document.driverKey)
        const recordedTeam = String(record.document.team ?? '')
        driver.team = recordedTeam
        const importedDriver = scored.find(row => participantKey(row) === record.document.driverKey)
        if (importedDriver) importedDriver.team = recordedTeam
      }
      const active = activeEffects(records)
      const projected = classify(newRows,active,JSON.parse(pointRow.config_json))
      const importId = crypto.randomUUID()
      const statements = [
        enqueueAutomatic(db, body.eventId, body.seasonId),
        db.prepare('DELETE FROM gt_results WHERE event_id=?').bind(body.eventId),
        db.prepare('DELETE FROM gt_imports WHERE event_id=?').bind(body.eventId),
        db
          .prepare(
            'INSERT INTO gt_imports(id,season_id,event_id,subsession_id,filename,raw_json) VALUES(?,?,?,?,?,?)',
          )
          .bind(
            importId,
            body.seasonId,
            body.eventId,
            body.preview?.subsessionId ?? null,
            body.filename || 'results.json',
            JSON.stringify(body.rawJson ?? body.preview),
          ),
        db
          .prepare(
            "UPDATE gt_events SET status='completed',subsession_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
          )
          .bind(body.preview?.subsessionId ?? null, body.eventId),
      ]
      for (const driver of scored) {
        statements.push(
          db
            .prepare(
              `INSERT INTO gt_results(import_id,season_id,event_id,customer_id,driver_name,class_key,class_position,overall_position,start_position,finish_interval,laps_completed,laps_led,incidents,status,best_lap_time,pole,fastest_lap,team_name,car_name,base_points,bonus_points,penalty_points,total_points) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            )
            .bind(
              importId,
              body.seasonId,
              body.eventId,
              driver.customerId ?? null,
              driver.driver,
              driver.classKey,
              driver.classPosition,
              driver.overallPosition,
              driver.start,
              driver.interval || '-',
              driver.laps,
              driver.lapsLed,
              driver.incidents,
              driver.status,
              driver.bestLapTime,
              driver.pole ? 1 : 0,
              driver.fastestLap ? 1 : 0,
              driver.team || '',
              canonicalGtCarName(driver.car),
              driver.racePoints,
              driver.bonus,
              driver.penalty,
              driver.total,
            ),
        )
      }
      statements.unshift(guard(db,event))
      statements.push(db.prepare('INSERT OR REPLACE INTO gt_steward_race_points VALUES(?,?)').bind(event.id,pointRow.config_json))
      statements.push(...projectionStatements(db,event.id,projected,hasEffects(active)))
      statements.push(db.prepare("INSERT INTO gt_steward_audit(event_id,action,actor,details) VALUES(?,?,?,?)")
        .bind(event.id,existing.results.length?'reimport':'import','discord:'+(context.data?.memberAdmin?.discord_id??'admin'),JSON.stringify({importId})))
      const [,announcement] = await db.batch(statements)
      if (announcement.meta.changes) {
        context.waitUntil(requestAnnouncementDelivery(env, automaticGroup(body.eventId)).catch(() => {
          console.error('GT Discord delivery processing failed.')
        }))
      }
    } else if (body.action === 'saveResults') {
      const event = await db
        .prepare(`SELECT season_id AS seasonId,race_format AS format,classification_official AS official,
          EXISTS(SELECT 1 FROM gt_steward_adjustments a WHERE a.event_id=gt_events.id) AS hasStewardingAdjustments
          FROM gt_events WHERE id=?`)
        .bind(body.eventId)
        .first()
      if (!event) return json({ error: 'That event no longer exists.' }, 404)
      if (Number(event.official) === 1)
        return json({ error: 'This classification is official and locked. Reopen it in GT Stewarding before changing results.' }, 409)
      if (Number(event.hasStewardingAdjustments) === 1)
        return json({ error: 'This race has active stewarding adjustments. Re-import corrected JSON from the Import Race section to preserve them.' }, 409)
      const pointRow = await db
        .prepare(
          'SELECT config_json FROM gt_format_points_configs WHERE season_id=? AND format_key=?',
        )
        .bind(event.seasonId, event.format || 'standard')
        .first()
      const orderedResults = Array.isArray(body.results)
        ? body.results.map((row, index) => ({ ...row, overallPosition: index + 1 }))
        : []
      if (!orderedResults.length) return json({ error: 'No race results were supplied.' }, 400)
      const scored = scoreRows(
        orderedResults,
        pointRow ? JSON.parse(pointRow.config_json) : null,
      )
      await db.batch([...scoredStatements(db,body.eventId,scored),recordChange(body.eventId,'correct_results',{ids:scored.map(r=>r.id)})])
    } else return json({ error: 'Unknown admin action.' }, 400)
    return json(await state(db))
  } catch (error) {
    if (/Reopen classification|review the result correction|preserve stewarding/i.test(String(error))) return json({error:'This change affects a protected classification. Reopen the race in Penalties & Stewarding and reimport corrected results to retain active decisions.'},409)
    if (String(error).includes('Choose a current class')) return json({ error: 'This class is no longer available. Reload and choose a current class.' }, 409)
    console.error(JSON.stringify({ message: 'GT admin update failed.', error: error instanceof Error ? error.message : String(error) }))
    return json({ error: 'The GT update failed.' }, 400)
  }
}
