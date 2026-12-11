import {
  classify,
  decisionTypes,
  enrichParticipants,
  participantKey,
  raceRowsSql,
} from './gtClassification.js'
import { seasonTables } from './gtSeasonTables.js'

export const reply = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
export const bind = (db, sql, ...values) => db.prepare(sql).bind(...values)
export const clean = (value, max = 300) => {
  if (value == null) return ''
  if (typeof value !== 'string' || value.trim().length > max)
    throw Error('A text field exceeds its allowed length.')
  return value.trim()
}
export const requireValue = (condition, message) => {
  if (!condition) throw Error(message)
}
export const validId = (value) =>
  typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
export const jsonBody = async (request) => {
  requireValue(
    request.headers.get('Content-Type')?.split(';')[0] === 'application/json',
    'Expected JSON.',
  )
  const reader = request.body?.getReader()
  requireValue(reader, 'Empty request.')
  const decoder = new TextDecoder()
  let size = 0,
    text = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 96000) {
      await reader.cancel()
      throw Error('Request is too large.')
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}

export const settings = async (db) => {
  const row = await db.prepare('SELECT * FROM gt_steward_settings WHERE id=1').first()
  return { ...row, roster: JSON.parse(row.roster), announcements: JSON.parse(row.announcements) }
}
export const raceState = async (db, id) => {
  const [events, original, imports, decisions, frozen] = await db.batch([
    bind(
      db,
      `SELECT e.id,e.season_id AS seasonId,s.name AS seasonName,s.status AS seasonStatus,s.is_complete AS completedSeason,
      e.round_number AS round,e.track,e.track_config AS configuration,e.race_date AS raceDate,e.race_format AS format,
      e.classification_official AS official,e.classification_version AS version,coalesce(f.config,p.config_json) AS config
      FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id LEFT JOIN gt_format_points_configs p
      ON p.season_id=e.season_id AND p.format_key=e.race_format LEFT JOIN gt_steward_race_points f ON f.event_id=e.id WHERE e.id=?`,
      id,
    ),
    bind(db, raceRowsSql, id),
    bind(
      db,
      'SELECT raw_json FROM gt_imports WHERE event_id=? ORDER BY imported_at DESC LIMIT 1',
      id,
    ),
    bind(db, 'SELECT * FROM gt_steward_decisions WHERE event_id=? ORDER BY updated_at DESC,id', id),
    bind(
      db,
      'SELECT f.original FROM gt_steward_original_rows f JOIN gt_imports i ON i.id=f.import_id WHERE f.event_id=? ORDER BY f.result_id',
      id,
    ),
  ])
  const event = events.results[0]
  requireValue(event && original.results.length, 'Select a GT race with imported results.')
  const raw = JSON.parse(imports.results[0]?.raw_json ?? '{}')
  const rows = enrichParticipants(original.results, raw)
  return {
    event,
    original: rows,
    imported: enrichParticipants(
      frozen.results.map((row) => JSON.parse(row.original)),
      raw,
    ),
    config: JSON.parse(event.config || 'null'),
    decisions: decisions.results.map(parseDecision),
  }
}
export function parseDecision(row) {
  return {
    id: row.id,
    status: row.status,
    revision: row.revision,
    document: JSON.parse(row.document),
    privateInfo: JSON.parse(row.private_json),
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
  }
}
export function activeEffects(decisions) {
  return decisions
    .filter((row) => ['amended', 'published'].includes(row.status))
    .map((row) => row.document)
}
export const hasEffects = (docs) => docs.some((d) => ['time', 'points', 'dsq'].includes(d.kind))
export function formalDecision(kind, amount, details) {
  const descriptions = {
    time: 'A ' + amount + '-second penalty is added to the race classification.',
    dsq: 'Disqualified from the race classification.',
    points:
      'A deduction of ' +
      amount +
      ' championship point' +
      (amount === 1 ? '' : 's') +
      ' applies to the driver and their race-day team.',
    reprimand: 'A formal reprimand is issued.',
    warning: 'A formal warning is issued.',
    no_action: 'No further action.',
    served: 'Penalty served during the session. ' + details,
    other: details,
  }
  return descriptions[kind]
}
export function makeDocument(fields, event, participant, roster, sponsor, previous, submit) {
  const kind = clean(fields.kind)
  requireValue(decisionTypes.includes(kind), 'Select a supported decision type.')
  const amount = ['time', 'points'].includes(kind) ? Number(fields.amount) : 0
  if (submit || amount)
    requireValue(
      Number.isFinite(amount) &&
        (!['time', 'points'].includes(kind) ||
          (amount > 0 &&
            Number.isSafeInteger(Math.round(amount * 10000)) &&
            Math.abs(amount * 10000 - Math.round(amount * 10000)) < 0.00001 &&
            (kind !== 'points' || Number.isSafeInteger(amount)))),
      'Enter a positive penalty. Points must be whole numbers and time supports four decimal places.',
    )
  const ticket = clean(fields.ticket, 80)
  requireValue(
    ticket && (!previous || previous.ticket === ticket),
    'Enter the original, unique ticket number.',
  )
  const issuedAt = clean(fields.issuedAt, 32)
  requireValue(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{3})?)?Z$/.test(issuedAt) &&
      Number.isFinite(Date.parse(issuedAt)),
    'Enter a valid decision date and time in UTC.',
  )
  const driverKey = participantKey(participant)
  requireValue(
    !previous || previous.driverKey === driverKey,
    'A published decision must retain its driver identity.',
  )
  const names = Array.isArray(fields.stewards) ? fields.stewards : []
  const stewards = roster
    .filter((row) => row.active && names.includes(row.name))
    .map(({ name, column }) => ({ name, column }))
  for (const steward of previous?.stewards ?? [])
    if (names.includes(steward.name) && !stewards.some((s) => s.name === steward.name))
      stewards.push(steward)
  const details = clean(fields.details, 4000),
    fact = clean(fields.fact, 7000),
    reason = clean(fields.reason, 7000),
    infringement = clean(fields.infringement, 2000)
  const session = clean(fields.session),
    incidentTime = clean(fields.incidentTime, 100)
  requireValue(
    ['Race', 'Qualifying', 'Practice', 'Other'].includes(session),
    'Select a valid incident session.',
  )
  if (submit) {
    const required = [
      ['Time of incident', incidentTime],
      ['Fact', fact],
      ['Infringement', infringement],
      ['Reason', reason],
      ['Participating stewards', stewards.length],
    ]
    if (['served', 'other'].includes(kind)) required.push(['Written decision', details])
    const missing = required.filter(([, value]) => !value).map(([label]) => label)
    requireValue(
      !missing.length,
      'Complete these fields to preview the decision: ' + missing.join(', ') + '.',
    )
  }
  return {
    ticket,
    kind,
    amount,
    details,
    fact,
    reason,
    infringement,
    session,
    incidentTime,
    stewards,
    driverKey,
    eventId: event.id,
    seasonId: event.seasonId,
    season: previous?.season ?? event.seasonName,
    round: previous?.round ?? event.round,
    track: previous?.track ?? event.track,
    configuration: previous?.configuration ?? event.configuration,
    raceDate: previous?.raceDate ?? event.raceDate,
    sponsor: previous?.sponsor ?? sponsor,
    driver: previous?.driver ?? participant.driver,
    team: previous?.team ?? participant.team,
    classKey: previous?.classKey ?? participant.classKey,
    classLabel: previous?.classLabel ?? participant.classLabel ?? participant.classKey,
    carNumber: previous?.carNumber ?? participant.carNumber,
    from: clean(fields.from) || 'The Stewards',
    to: clean(fields.to) || participant.driver,
    rule: clean(fields.rule, 500),
    issuedAt: new Date(issuedAt).toISOString(),
    decision: formalDecision(kind, amount, details),
  }
}

export function privateInfo(fields = {}) {
  const video = clean(fields.video, 1500)
  if (video)
    requireValue(
      /^https:\/\//i.test(video) && new URL(video).protocol === 'https:',
      'Use an HTTPS video link.',
    )
  return {
    notes: clean(fields.notes, 7000),
    replay: clean(fields.replay, 500),
    video,
    appeal: clean(fields.appeal, 500),
  }
}

const seasonStamp = `SELECT coalesce(sum(classification_version),0) FROM gt_events WHERE season_id=?`
export const guard = (db, event, stamp) =>
  bind(
    db,
    `UPDATE gt_events SET classification_version=CASE WHEN
 classification_version=? AND (? IS NULL OR (${seasonStamp})=?) THEN classification_version+1 ELSE -1 END WHERE id=?`,
    event.version,
    stamp ?? null,
    event.seasonId,
    stamp ?? null,
    event.id,
  )

export async function forecast(db, state, decisions) {
  const { event, original, config } = state
  const current = classify(original, activeEffects(state.decisions), config)
  const proposed = classify(original, activeEffects(decisions), config)
  const result = await db.batch([
    bind(
      db,
      'SELECT id,round_number AS round,status,classification_version AS version FROM gt_events WHERE season_id=? ORDER BY round_number',
      event.seasonId,
    ),
    bind(
      db,
      'SELECT drop_weeks AS dropWeeks,drop_start_round AS dropStartRound FROM gt_seasons WHERE id=?',
      event.seasonId,
    ),
    bind(
      db,
      'SELECT * FROM gt_classified_results WHERE season_id=? AND event_id<>? ORDER BY event_id,class_key,class_position',
      event.seasonId,
      event.id,
    ),
  ])
  const events = result[0].results,
    season = result[1].results[0],
    others = result[2].results
  const standings = (rows) => {
    const all = [
      ...others,
      ...rows.map((r) => ({
        event_id: event.id,
        class_key: r.classKey,
        customer_id: r.customerId,
        driver_name: r.driver,
        class_position: r.classPosition,
        total_points: r.total,
        championship_deduction: r.deduction,
        team_name: r.team,
        car_name: r.car,
      })),
    ]
    return seasonTables(
      season,
      [...new Set(all.map((r) => r.class_key))],
      events,
      all.sort(
        (a, b) =>
          a.event_id.localeCompare(b.event_id) ||
          a.class_key.localeCompare(b.class_key) ||
          (a.class_position ?? Infinity) - (b.class_position ?? Infinity),
      ),
    )
  }
  const before = standings(current),
    after = standings(proposed)
  const changes = []
  for (const type of ['standings', 'teamStandings'])
    for (const [group, entries] of Object.entries(after[type])) {
      for (const row of entries) {
        const prior = before[type][group]?.find((item) => item.driver === row.driver)
        if (
          !prior ||
          prior.points !== row.points ||
          prior.rank !== row.rank ||
          prior.drops !== row.drops ||
          prior.wins !== row.wins ||
          prior.podiums !== row.podiums
        )
          changes.push({ type, group, name: row.driver, from: prior, to: row })
      }
    }
  return {
    current,
    proposed,
    changes,
    stamp: events.reduce((n, e) => n + e.version, 0),
    championshipChange: Boolean(
      event.completedSeason &&
      changes.some((c) => c.from?.rank !== c.to.rank && (c.from?.rank === 1 || c.to.rank === 1)),
    ),
  }
}
export const digest = async (obj) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(obj))),
    ),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('')
