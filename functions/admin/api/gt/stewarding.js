import {
  classify,
  participantKey,
  projectionStatements,
} from '../../../_shared/gtClassification.js'
import {
  activeEffects,
  bind,
  clean,
  digest,
  forecast,
  guard,
  hasEffects,
  jsonBody,
  makeDocument,
  privateInfo,
  raceState,
  reply,
  requireValue,
  settings,
  validId,
} from '../../../_shared/gtStewarding.js'
import { configuration, deliverDiscord } from '../../../_shared/gtDiscord.js'

const announcementKinds = ['publish', 'amend', 'rescind', 'official', 'reopen']
const audit = (db, key, event, id, action, actor, reason, details) =>
  bind(
    db,
    'INSERT INTO gt_steward_audit(request_id,event_id,decision_id,action,actor,reason,details) VALUES(?,?,?,?,?,?,?)',
    key,
    event,
    id,
    action,
    actor,
    reason,
    JSON.stringify(details),
  )
async function deliver(env, id) {
  const db = env.INDYCAR_DB
  const row = await bind(
    db,
    "UPDATE gt_steward_deliveries SET status='sending',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('pending','failed') RETURNING embed",
    id,
  ).first()
  if (!row) return
  const config = configuration(env)
  const result = await deliverDiscord({ ...config, roles: [] }, JSON.parse(row.embed))
  await db.batch([
    bind(
      db,
      'UPDATE gt_steward_deliveries SET status=?,error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',
      result.status,
      result.error ?? '',
      id,
    ),
    bind(
      db,
      "INSERT INTO gt_steward_audit(event_id,action,actor,details) SELECT event_id,'discord','delivery',? FROM gt_steward_deliveries WHERE id=?",
      JSON.stringify(result),
      id,
    ),
  ])
}
function announcement(db, body, event, doc, status, count) {
  const origin = 'https://www.grassrootsracing.org'
  const race =
    origin +
    '/pages/gt-race-results?' +
    new URLSearchParams({ season: event.seasonId, event: event.id })
  const url = doc ? origin + '/pages/gt-stewarding/' + body.id : race
  const embed = {
    color: 0x83cc16,
    thumbnail: { url: origin + '/assets/branding/grr-logo.webp' },
    title: doc ? 'GT Stewarting · Ticket ' + doc.ticket : 'GT race classification',
    url,
    description: doc
      ? [
          doc.carNumber ? '#' + doc.carNumber : '',
          doc.driver,
          doc.classLabel,
          '—',
          doc.infringement,
          doc.decision,
        ]
          .join(' ')
          .slice(0, 2000)
      : count + ' published decisions.',
    fields: [
      { name: 'Event', value: 'Round ' + event.round + ' · ' + event.track },
      { name: 'Status', value: status },
      {
        name: 'Classification',
        value:
          '[Race results](' +
          race +
          ') · [Standings](' +
          origin +
          '/pages/gt-standings?season=' +
          encodeURIComponent(event.seasonId) +
          ')',
      },
    ],
    footer: { text: 'Grassroots Racing · GT League' },
  }
  return bind(
    db,
    'INSERT INTO gt_steward_deliveries(id,event_id,embed,updated_at) VALUES(?,?,?,?)',
    body.requestId,
    event.id,
    JSON.stringify(embed),
    new Date().toISOString(),
  )
}
function sharesIncident(decisions, id, doc) {
  return decisions.some(
    (row) =>
      row.id !== id &&
      row.status !== 'rescinded' &&
      row.document.driverKey === doc.driverKey &&
      row.document.incidentTime === doc.incidentTime &&
      row.document.session === doc.session,
  )
}

function recordVersion(db, id, version, status, doc, reason, now) {
  return bind(
    db,
    'INSERT INTO gt_steward_versions(decision_id,revision,status,document,reason,created_at) VALUES(?,?,?,?,?,?)',
    id,
    version,
    status,
    JSON.stringify(doc),
    reason,
    now,
  )
}

async function publishAll(context, state, config, body, actor) {
  const db = context.env.INDYCAR_DB,
    { event } = state
  requireValue(!event.official, 'Reopen the official classification before publishing drafts.')
  requireValue(
    event.seasonStatus !== 'draft',
    'Publish the season before issuing public decisions.',
  )
  const drafts = state.decisions.filter((row) => row.status === 'draft')
  requireValue(drafts.length, 'There are no saved drafts for this race.')
  const classes = await bind(
    db,
    'SELECT class_key,label FROM gt_season_classes WHERE season_id=?',
    event.seasonId,
  ).all()
  const labels = new Map(classes.results.map((row) => [row.class_key, row.label]))
  const documents = new Map()
  const issues = []
  for (const draft of drafts) {
    try {
      const saved = draft.document
      const matches = state.original.filter((row) => participantKey(row) === saved.driverKey)
      requireValue(matches.length === 1, 'Select an unambiguous historical race participant.')
      const participant = {
        ...matches[0],
        classLabel: labels.get(matches[0].classKey) ?? matches[0].classKey,
      }
      const doc = makeDocument(
        { ...saved, stewards: saved.stewards.map((s) => s.name) },
        event,
        participant,
        config.roster,
        config.sponsor,
        null,
        true,
      )
      documents.set(draft.id, doc)
    } catch (error) {
      issues.push('Ticket ' + draft.document.ticket + ' — ' + error.message)
    }
  }
  requireValue(!issues.length, issues.join('\n'))
  const decisions = state.decisions.map((row) =>
    documents.has(row.id) ? { ...row, status: 'published', document: documents.get(row.id) } : row,
  )
  const tickets = drafts.map((draft) => ({ id: draft.id, document: documents.get(draft.id) }))
  const overlaps = tickets
    .filter(
      ({ id, document }) =>
        ['time', 'dsq', 'points'].includes(document.kind) &&
        sharesIncident(decisions, id, document),
    )
    .map(({ document }) => document.ticket)
  const impact = await forecast(db, state, decisions)
  const token = await digest({
    action: body.action,
    event: event.id,
    version: event.version,
    rosterVersion: config.version,
    tickets,
    impact,
  })
  if (body.preview === true) return reply({ tickets, overlaps, impact, token })
  requireValue(
    body.token === token,
    'Preview all current drafts and their combined scoring impact before publishing.',
  )
  requireValue(
    !overlaps.length || body.confirmAdditional === true,
    'Confirm the overlapping tickets before publishing.',
  )
  const now = new Date().toISOString()
  const operations = [
    guard(db, event, impact.stamp),
    ...projectionStatements(db, event.id, impact.proposed, hasEffects(activeEffects(decisions))),
  ]
  const deliveries = []
  for (const draft of drafts) {
    const doc = documents.get(draft.id),
      revision = draft.revision + 1
    const key = body.requestId + '/' + draft.id
    operations.push(
      bind(
        db,
        `UPDATE gt_steward_decisions SET class_key=?,document=?,status='published',revision=?,published_at=?,updated_at=?
        WHERE id=? AND event_id=? AND status='draft'`,
        doc.classKey,
        JSON.stringify(doc),
        revision,
        now,
        now,
        draft.id,
        event.id,
      ),
      recordVersion(db, draft.id, revision, 'published', doc, '', now),
      audit(db, key, event.id, draft.id, 'publish', actor, '', {
        batch: body.requestId,
        version: event.version + 1,
        previous: draft,
        document: doc,
        status: 'published',
      }),
    )
    if (config.announcements.publish) {
      operations.push(
        announcement(db, { id: draft.id, requestId: key }, event, doc, 'published', 0),
      )
      deliveries.push(key)
    }
  }
  operations.push(
    audit(db, body.requestId, event.id, null, body.action, actor, '', {
      tickets: drafts.map((d) => d.id),
    }),
  )
  await db.batch(operations)
  if (deliveries.length)
    context.waitUntil(
      (async () => {
        for (const key of deliveries) {
          try {
            await deliver(context.env, key)
          } catch {
            console.error('GT stewarding announcement delivery failed.')
          }
        }
      })(),
    )
  return reply({ saved: true })
}

async function read(db, params) {
  const config = await settings(db)
  if (params.has('archive')) {
    const filters = ['d.season_id=?'],
      values = [params.get('season') ?? '']
    for (const [param, col] of Object.entries({
      race: 'd.event_id',
      kind: 'd.kind',
      status: 'd.status',
      official: 'e.classification_official',
    })) {
      if (params.get(param)) {
        filters.push(col + '=?')
        values.push(params.get(param))
      }
    }
    for (const [param, col] of Object.entries({
      driver: "d.document->>'$.driver'",
      class: "d.document->>'$.classLabel'",
      ticket: 'd.ticket',
    })) {
      if (params.get(param)) {
        filters.push('instr(lower(' + col + '),lower(?))>0')
        values.push(clean(params.get(param), 100))
      }
    }
    const page = Math.max(0, Math.min(10000, Math.trunc(Number(params.get('page')) || 0)))
    const rows = await bind(
      db,
      "SELECT d.id,d.status,d.ticket,d.event_id AS eventId,e.round_number AS round,e.track,d.kind,d.document->>'$.driver' AS driver FROM gt_steward_decisions d JOIN gt_events e ON e.id=d.event_id WHERE " +
        filters.join(' AND ') +
        ' ORDER BY d.updated_at DESC,d.id LIMIT 26 OFFSET ?',
      ...values,
      25 * page,
    ).all()
    return reply({ rows: rows.results.slice(0, 25), more: rows.results.length > 25 })
  }
  const eventId = params.get('event')
  if (!eventId) {
    const rows = await bind(
      db,
      `SELECT e.id,e.track,e.round_number AS round,e.classification_official AS official,
      count(d.id) AS decisions,count(DISTINCT CASE WHEN d.status IN ('published','amended') AND d.kind IN ('time','dsq','points') THEN d.driver_key END) AS penalized,
      sum(CASE WHEN d.status='draft' THEN 1 ELSE 0 END) AS drafts,
      (SELECT count(*) FROM gt_steward_appeals a JOIN gt_steward_decisions t ON t.id=a.decision_id WHERE t.event_id=e.id AND a.status='pending') AS pendingAppeals,
      (SELECT max(a.created_at) FROM gt_steward_audit a WHERE a.event_id=e.id AND a.action='reopen') AS reopened
      FROM gt_events e LEFT JOIN gt_steward_decisions d ON d.event_id=e.id WHERE e.season_id=?
      AND EXISTS(SELECT 1 FROM gt_results WHERE event_id=e.id) GROUP BY e.id ORDER BY e.round_number DESC`,
      params.get('season') ?? '',
    ).all()
    return reply({ races: rows.results, settings: config })
  }
  const state = await raceState(db, eventId)
  const [history, deliveries, evidence, classes, appeals] = await db.batch([
    bind(
      db,
      'SELECT id,created_at,action,actor,reason,details FROM gt_steward_audit WHERE event_id=? AND id<? ORDER BY id DESC LIMIT 51',
      eventId,
      Number(params.get('before')) || Number.MAX_SAFE_INTEGER,
    ),
    bind(
      db,
      'SELECT id,status,error FROM gt_steward_deliveries WHERE event_id=? ORDER BY updated_at DESC LIMIT 50',
      eventId,
    ),
    bind(
      db,
      'SELECT f.* FROM gt_steward_evidence f JOIN gt_steward_decisions d ON d.id=f.decision_id WHERE d.event_id=?',
      eventId,
    ),
    bind(
      db,
      'SELECT class_key,label FROM gt_season_classes WHERE season_id=?',
      state.event.seasonId,
    ),
    bind(
      db,
      'SELECT a.* FROM gt_steward_appeals a JOIN gt_steward_decisions d ON d.id=a.decision_id WHERE d.event_id=? ORDER BY a.created_at DESC',
      eventId,
    ),
  ])
  for (const row of state.original)
    row.classLabel =
      classes.results.find((c) => c.class_key === row.classKey)?.label ?? row.classKey
  return reply({
    ...state,
    settings: config,
    current: classify(state.original, activeEffects(state.decisions), state.config),
    audit: history.results,
    deliveries: deliveries.results,
    evidence: evidence.results,
    appeals: appeals.results,
  })
}
export async function onRequest(context) {
  const { env, request, data } = context,
    db = env.INDYCAR_DB
  if (!['admin', 'super'].includes(data?.memberAdmin?.permission))
    return reply({ error: 'Sign in as a GRR administrator.' }, 403)
  const actor = 'discord:' + data.memberAdmin.discord_id
  try {
    if (request.method === 'GET') return await read(db, new URL(request.url).searchParams)
    if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
    if (request.headers.get('Origin') !== new URL(request.url).origin)
      return reply({ error: 'Use the GT admin dashboard.' }, 403)
    const body = await jsonBody(request),
      action = body.action
    requireValue(validId(body.requestId), 'Missing operation ID.')
    const duplicate = await bind(
      db,
      'SELECT actor,action,event_id,decision_id FROM gt_steward_audit WHERE request_id=?',
      body.requestId,
    ).first()
    if (duplicate) {
      requireValue(
        duplicate.actor === actor &&
          duplicate.action === action &&
          duplicate.event_id === (body.eventId ?? null) &&
          duplicate.decision_id === (body.id ?? null),
        'Operation ID already used.',
      )
      return reply({ saved: true, id: duplicate.decision_id })
    }
    const config = await settings(db)
    if (action === 'settings') {
      const roster = body.roster
      requireValue(
        Array.isArray(roster) && roster.length > 0 && roster.length <= 50,
        'Enter a steward roster.',
      )
      const entries = roster.map((s) => ({
        name: clean(s.name, 100),
        column: Number(s.column),
        active: s.active === true,
      }))
      requireValue(
        entries.every((s) => s.name && [1, 2].includes(s.column)) &&
          new Set(entries.map((s) => s.name)).size === entries.length,
        'Use unique steward names and valid columns.',
      )
      const flags = Object.fromEntries(
        announcementKinds.map((k) => [k, body.announcements?.[k] === true]),
      )
      await db.batch([
        bind(
          db,
          'UPDATE gt_steward_settings SET version=CASE WHEN version=? THEN version+1 ELSE -1 END,roster=?,sponsor=?,announcements=? WHERE id=1',
          body.version,
          JSON.stringify(entries),
          clean(body.sponsor),
          JSON.stringify(flags),
        ),
        audit(db, body.requestId, null, null, action, actor, '', {
          before: config,
          roster: entries,
          sponsor: body.sponsor,
          announcements: flags,
        }),
      ])
      return reply({ saved: true })
    }
    if (action === 'retry') {
      const id = clean(body.deliveryId),
        eventId = clean(body.eventId)
      const item = await bind(
        db,
        'SELECT status,updated_at FROM gt_steward_deliveries WHERE id=? AND event_id=?',
        id,
        eventId,
      ).first()
      requireValue(item, 'Delivery unavailable.')
      if (body.checkedChannel === true)
        await bind(
          db,
          `UPDATE gt_steward_deliveries SET status='pending' WHERE id=? AND
        (status='uncertain' OR (status='sending' AND julianday(updated_at)<julianday('now','-10 minutes')))`,
          id,
        ).run()
      await deliver(env, id)
      await audit(db, body.requestId, eventId, null, action, actor, '', {
        deliveryId: id,
        checkedChannel: body.checkedChannel === true,
      }).run()
      return reply({ saved: true })
    }
    const state = await raceState(db, clean(body.eventId)),
      event = state.event
    requireValue(
      body.version === event.version,
      'The race changed. Reload and review its current classification.',
    )
    if (action === 'publishAll') return await publishAll(context, state, config, body, actor)
    const previous = state.decisions.find((row) => row.id === body.id)
    const reason = clean(body.changeReason, 3000)
    const operations = []
    let doc,
      forecastStamp = null,
      newStatus,
      notify = false
    if (action === 'official' || action === 'reopen') {
      requireValue(
        action === 'reopen' ? event.official && reason : !event.official && body.confirm === true,
        'Confirm finalization or provide a reopening reason.',
      )
      requireValue(
        action !== 'official' || !state.decisions.some((item) => item.status === 'draft'),
        'Resolve all draft decisions before finalization.',
      )
      if (action === 'official') {
        if (state.config)
          operations.push(
            bind(
              db,
              'INSERT OR REPLACE INTO gt_steward_race_points VALUES(?,?)',
              event.id,
              JSON.stringify(state.config),
            ),
          )
        const pending = await bind(
          db,
          "SELECT count(*) AS n FROM gt_steward_appeals a JOIN gt_steward_decisions d ON d.id=a.decision_id WHERE d.event_id=? AND a.status='pending'",
          event.id,
        ).first()
        requireValue(
          !pending.n || body.ackAppeals === true,
          'Acknowledge the outstanding appeals before finalizing.',
        )
        const active = activeEffects(state.decisions)
        operations.push(
          ...projectionStatements(
            db,
            event.id,
            classify(state.original, active, state.config),
            hasEffects(active),
          ),
        )
      }
      newStatus = action === 'official' ? 'Official' : 'Unofficial'
      operations.push(
        bind(
          db,
          'UPDATE gt_events SET classification_official=? WHERE id=?',
          action === 'official' ? 1 : 0,
          event.id,
        ),
      )
      notify = true
    } else if (action === 'discard') {
      requireValue(previous?.status === 'draft', 'Only drafts can be discarded.')
      requireValue(
        !(await bind(
          db,
          'SELECT 1 AS present FROM gt_steward_evidence WHERE decision_id=? LIMIT 1',
          body.id,
        ).first()),
        'Remove the draft attachments before discarding this decision.',
      )
      operations.push(bind(db, 'DELETE FROM gt_steward_decisions WHERE id=?', body.id))
    } else if (action === 'resolveAppeal') {
      requireValue(previous && reason, 'Select the decision and enter the appeal outcome.')
      requireValue(
        await bind(
          db,
          "SELECT id FROM gt_steward_appeals WHERE id=? AND decision_id=? AND status='pending'",
          clean(body.appealId),
          body.id,
        ).first(),
        'This appeal is no longer pending.',
      )
      operations.push(
        bind(
          db,
          "UPDATE gt_steward_appeals SET status='resolved',outcome=? WHERE id=? AND decision_id=?",
          reason,
          clean(body.appealId),
          body.id,
        ),
      )
    } else {
      requireValue(
        ['draft', 'publish', 'amend', 'rescind'].includes(action) && validId(body.id),
        'Unknown stewarding action.',
      )
      requireValue(
        !event.official,
        'Reopen the official classification before issuing or changing a decision.',
      )
      const revision = action === 'amend' || action === 'rescind'
      requireValue(
        revision
          ? previous && ['published', 'amended'].includes(previous.status) && reason
          : !previous || previous.status === 'draft',
        'The decision status changed or a revision reason is missing.',
      )
      const key = revision ? previous.document.driverKey : clean(body.fields?.driverKey)
      const matches = state.original.filter((row) => participantKey(row) === key)
      requireValue(matches.length === 1, 'Select an unambiguous historical race participant.')
      const participant = matches[0]
      const label = await bind(
        db,
        'SELECT label FROM gt_season_classes WHERE season_id=? AND class_key=?',
        event.seasonId,
        participant.classKey,
      ).first()
      participant.classLabel = label?.label ?? participant.classKey
      doc =
        action === 'rescind'
          ? previous.document
          : makeDocument(
              body.fields,
              event,
              participant,
              config.roster,
              config.sponsor,
              revision ? previous.document : null,
              action !== 'draft',
            )
      const priv = privateInfo(body.privateInfo ?? previous?.privateInfo)
      const existing = await bind(
        db,
        'SELECT id FROM gt_steward_decisions WHERE ticket=? COLLATE NOCASE',
        doc.ticket,
      ).first()
      requireValue(!existing || existing.id === body.id, 'That GT ticket number is already in use.')
      newStatus = { draft: 'draft', publish: 'published', amend: 'amended', rescind: 'rescinded' }[
        action
      ]
      const decisions = [
        ...state.decisions.filter((item) => item.id !== body.id),
        { id: body.id, document: doc, status: newStatus },
      ]
      const now = new Date().toISOString(),
        version = (previous?.revision ?? 0) + (action === 'draft' ? 0 : 1)
      if (action !== 'draft') {
        requireValue(
          event.seasonStatus !== 'draft',
          'Publish the season before issuing a public decision.',
        )
        const impact = await forecast(db, state, decisions)
        forecastStamp = impact.stamp
        const token = await digest({
          action,
          id: body.id,
          doc,
          reason,
          version: event.version,
          impact,
          rosterVersion: config.version,
        })
        const duplicateIncident = sharesIncident(state.decisions, body.id, doc)
        if (body.preview) return reply({ document: doc, token, impact, duplicateIncident })
        if (
          duplicateIncident &&
          action !== 'rescind' &&
          ['time', 'dsq', 'points'].includes(doc.kind)
        )
          requireValue(
            body.confirmAdditional === true,
            'Confirm this is an additional sanction after reviewing the existing ticket and the imported result.',
          )
        requireValue(
          token === body.token,
          'Preview the current document and scoring impact before submitting.',
        )
        operations.push(
          ...projectionStatements(
            db,
            event.id,
            impact.proposed,
            hasEffects(activeEffects(decisions)),
          ),
        )
        notify = true
      }
      operations.push(
        bind(
          db,
          `INSERT INTO gt_steward_decisions(id,event_id,season_id,ticket,driver_key,class_key,kind,status,revision,document,private_json,updated_at,published_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ${
          previous
            ? `ON CONFLICT(id) DO UPDATE SET ticket=excluded.ticket,driver_key=excluded.driver_key,class_key=excluded.class_key,kind=excluded.kind,status=excluded.status,
        revision=excluded.revision,document=excluded.document,private_json=excluded.private_json,updated_at=excluded.updated_at,published_at=coalesce(gt_steward_decisions.published_at,excluded.published_at)
        WHERE gt_steward_decisions.event_id=excluded.event_id`
            : ''
        }`,
          body.id,
          event.id,
          event.seasonId,
          doc.ticket,
          key,
          doc.classKey,
          doc.kind,
          newStatus,
          version,
          JSON.stringify(doc),
          JSON.stringify(priv),
          now,
          action === 'draft' ? null : now,
        ),
      )
      if (action !== 'draft')
        operations.push(recordVersion(db, body.id, version, newStatus, doc, reason, now))
    }
    operations.unshift(guard(db, event, forecastStamp))
    operations.push(
      audit(db, body.requestId, event.id, body.id ?? null, action, actor, reason, {
        version: event.version + 1,
        previous: previous ?? null,
        document: doc,
        status: newStatus,
        privateInfo: body.privateInfo,
      }),
    )
    if (notify && config.announcements[action])
      operations.push(
        announcement(
          db,
          body,
          event,
          doc,
          newStatus,
          state.decisions.filter((r) => r.status !== 'draft').length,
        ),
      )
    await db.batch(operations)
    if (notify && config.announcements[action]) context.waitUntil(deliver(env, body.requestId))
    return reply({ saved: true, id: body.id })
  } catch (error) {
    const msg = String(error.message)
    if (/D1_ERROR|constraint|SQLITE/i.test(msg))
      return reply({ error: 'The race, ticket or settings changed. Reload before retrying.' }, 409)
    return reply({ error: msg }, 400)
  }
}
