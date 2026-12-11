import { loadGt } from '../api/gt.js'

const medals = ['🥇', '🥈', '🥉']
const divider = '━━━━━━━━━━━━━━━━━━'
const snowflake = /^\d{17,20}$/
const maxAttempts = 4
const historySize = 30

export const automaticGroup = (eventId) => 'auto:' + eventId

// Run before replacing the results, in the same transaction as publication.
export function enqueueAutomatic(db, eventId, seasonId) {
  const group = automaticGroup(eventId)
  return db.prepare(`
    INSERT INTO gt_discord_announcements (id,group_id,event_id,season_id,race_label,kind,trigger_source,depends_on)
    SELECT ? || ':' || kinds.kind, ?, e.id, e.season_id, 'Round ' || e.round_number || ' — ' || e.track,
           kinds.kind, 'automatic', CASE WHEN kinds.kind='standings' THEN ? || ':results' END
    FROM gt_events e CROSS JOIN (SELECT 'results' AS kind UNION ALL SELECT 'standings') kinds
    WHERE e.id=? AND e.season_id=? AND e.status='scheduled'
      AND NOT EXISTS (SELECT 1 FROM gt_discord_publication_baseline b WHERE b.event_id=e.id)
    ON CONFLICT DO NOTHING
  `).bind(group, group, group, eventId, seasonId)
}

const escapeText = (value, limit = 100) => [...String(value ?? '').replace(/\s+/g, ' ').trim()]
  .slice(0, limit).join('').replace(/[\\*_`~|<>\[\]()]/g, '\\$&')

export function buildEmbeds(data, race, currentStandings) {
  const event = data.events.find((entry) => entry.sourceEventId === race.eventId)
  const sessions = new Map(data.classes.map(({ key }, index) => [key, event?.sessions[index + 1]?.rows ?? []]))
  const raceContext = `Round ${race.round} | ${escapeText(race.track)}`
  const date = race.date ? `\n${escapeText(race.date, 24)}` : ''
  const standingsContext = currentStandings
    ? `Current standings for ${escapeText(data.season.name)}`
    : `Standings Following ${raceContext}${date}`
  const resultsSections = []
  const standingsSections = []
  for (const { key, label } of data.classes) {
    const rows = sessions.get(key) ?? []
    const podium = rows.filter(({ position }) => position >= 1 && position <= 3)
      .map(({ position, driver }) => `${medals[position - 1]} ${escapeText(driver)}`)
    const fastest = rows.filter((row) => row.fastestLap).map((row) => escapeText(row.driver, 100))
    if (fastest.length) podium.push(`🟣 Fastest Lap: ${fastest.join(', ').slice(0, 240)}`)
    if (podium.length) resultsSections.push(`🏆 **${escapeText(label ?? key)} CLASS**\n${podium.join('\n')}`)

    const leaders = (data.standings[key] ?? []).slice(0, 3)
      .map(({ rank, driver, points }) => `${medals[rank - 1] ?? rank} ${escapeText(driver)} — ${points} PTS`)
    if (leaders.length) standingsSections.push(`🏆 **${escapeText(label ?? key)} CHAMPIONSHIP**\n${leaders.join('\n')}`)
  }
  const makeEmbed = (path, title, context, sections, linkLabel) => {
    const url = new URL(`/pages/${path}`, 'https://www.grassrootsracing.org')
    url.searchParams.set('season', data.season.id)
    if (path === 'gt-race-results') url.searchParams.set('event', race.eventId)
    return {
      title, color: 0xf2c94c, url: url.href,
      description: [context, ...sections, `[${linkLabel}](${url.href})`].join(`\n\n${divider}\n\n`),
    }
  }
  return {
    results: makeEmbed('gt-race-results', event?.official === false ? '🏁 GRR GT LEAGUE — UNOFFICIAL RACE RESULTS' : '🏁 GRR GT LEAGUE — OFFICIAL RACE RESULTS', raceContext + date, resultsSections, '🏁 VIEW FULL RACE RESULTS'),
    standings: makeEmbed('gt-standings', `🏆 GRR GT LEAGUE — ${data.season.provisional ? 'PROVISIONAL ' : currentStandings ? 'CURRENT ' : ''}CHAMPIONSHIP STANDINGS`,
      standingsContext, standingsSections, '📊 VIEW FULL CHAMPIONSHIP STANDINGS'),
  }
}

export function configuration(env) {
  if (!env.GT_RESULTS_DISCORD_WEBHOOK_URL) return { error: 'Set the GT_RESULTS_DISCORD_WEBHOOK_URL secret.' }
  const roles = [env.DISCORD_GT3_ROLE_ID, env.DISCORD_GTP_ROLE_ID]
  if (roles.some((id) => !snowflake.test(id ?? '')) || roles[0] === roles[1])
    return { error: 'Configure two distinct Discord role IDs in DISCORD_GT3_ROLE_ID and DISCORD_GTP_ROLE_ID.' }
  let url
  try {
    url = new URL(env.GT_RESULTS_DISCORD_WEBHOOK_URL)
  } catch {
    return { error: 'The GT Discord webhook URL is invalid.' }
  }
  if (url.origin !== 'https://discord.com' || url.username || url.password ||
      !/^\/api\/(?:v\d+\/)?webhooks\/\d{17,20}\/[\w-]+$/.test(url.pathname))
    return { error: 'Use the Discord channel webhook URL from discord.com.' }
  url.search = '?wait=true'
  url.hash = ''
  return { url, roles }
}

export const discordConfigured = (env) => !configuration(env).error

export async function verifyDiscordWebhook(env) {
  const config = configuration(env)
  if (config.error) return 503
  const url = new URL(config.url)
  url.search = ''
  try {
    const response = await fetch(url, {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return response.status
    const webhook = await response.json()
    return webhook?.type === 1 && snowflake.test(webhook.channel_id ?? '') ? 204 : 502
  } catch {
    return 502
  }
}

export async function deliverDiscord(config, embed) {
  if (config.error) return { status: 'failed', error: config.error }
  try {
    const response = await fetch(config.url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: config.roles.map((id) => `<@&${id}>`).join(' '),
        allowed_mentions: { parse: [], roles: config.roles },
        embeds: [embed],
      }),
    })
    if (response.status === 429) {
      const header = Number(response.headers.get('Retry-After') ?? response.headers.get('X-RateLimit-Reset-After'))
      const body = header > 0 ? null : await response.json().catch(() => null)
      const delay = header > 0 ? header : Number(body?.retry_after)
      return { status: 'pending', delay: Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) + 1 : 60, error: 'Discord rate limited delivery.' }
    }
    if (response.status >= 500) return { status: 'uncertain', error: `Discord returned HTTP ${response.status}. Check the channel before reposting.` }
    if (response.status >= 300 && response.status < 400)
      return { status: 'failed', error: `Discord redirected the webhook (HTTP ${response.status}). Check the configured Discord webhook URL.` }
    if (!response.ok) return { status: 'failed', error: `Discord rejected the message (HTTP ${response.status}). Check the webhook and channel permissions.` }
    const message = await response.json()
    if (!snowflake.test(message?.id ?? '')) return { status: 'uncertain', error: 'Discord did not return a message ID. Check the channel before reposting.' }
    return { status: 'sent', messageId: message.id }
  } catch {
    return { status: 'uncertain', error: 'Discord delivery could not be confirmed. Check the channel before reposting.' }
  }
}

async function prepareGroup(env, row) {
  const db = env.INDYCAR_DB
  const url = new URL('https://www.grassrootsracing.org/api/gt')
  url.searchParams.set('season', row.season_id)
  const response = await loadGt({ env, request: new Request(url) }, true)
  if (!response.ok) return false
  const data = await response.json()
  const race = data.schedule.find((entry) => entry.eventId === row.event_id && entry.status === 'completed')
  const event = data.events.find((entry) => entry.sourceEventId === row.event_id)
  if (!race?.track?.trim() || !Number.isInteger(race.round) || race.round < 1 || !event?.sessions[0]?.rows.length) return false
  if (data.classes.some(({ key }, index) => event.sessions[index + 1]?.rows.length && !data.standings[key]?.length)) return false

  // There are no historical standings snapshots in the public API.
  const current = data.schedule.some((entry) => entry.status === 'completed' &&
    (entry.date > race.date || (entry.date === race.date && entry.round > race.round)))
  const embeds = buildEmbeds(data, race, current)
  await db.prepare(`UPDATE gt_discord_announcements SET embed_json=CASE kind WHEN 'results' THEN ? ELSE ? END
    WHERE group_id=? AND status='pending' AND embed_json IS NULL`)
    .bind(JSON.stringify(embeds.results), JSON.stringify(embeds.standings), row.group_id).run()
  return true
}

const ready = `a.status='pending' AND a.next_at<=unixepoch()
  AND NOT EXISTS (SELECT 1 FROM gt_discord_webhook_pause WHERE id=1 AND until_at>unixepoch())
  AND (a.embed_json IS NULL OR EXISTS (
    SELECT 1 FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id
    WHERE e.id=a.event_id AND e.status='completed' AND s.status<>'draft'
      AND EXISTS (SELECT 1 FROM gt_results r WHERE r.event_id=e.id)
  ))
  AND (a.depends_on IS NULL OR EXISTS (
    SELECT 1 FROM gt_discord_announcements parent WHERE parent.id=a.depends_on AND parent.status='sent'
  ))`

async function processAnnouncement(env, row, config) {
  const db = env.INDYCAR_DB
  if (!row.embed_json && !(await prepareGroup(env, row))) {
    await db.prepare(`UPDATE gt_discord_announcements SET next_at=unixepoch()+300,
      status=CASE WHEN next_at>=COALESCE(retried_at,created_at)+604800 THEN 'failed' ELSE 'pending' END,
      error='Completed public GT results and standings were not available.'
      WHERE id=? AND status='pending' AND embed_json IS NULL`).bind(row.id).run()
    return false
  }
  const claimed = await db.prepare(`UPDATE gt_discord_announcements AS a
    SET status='sending', claimed_at=unixepoch(), attempts=attempts+1
    WHERE id=? AND ${ready} AND embed_json IS NOT NULL RETURNING attempts,embed_json`).bind(row.id).first()
  if (!claimed) return false
  const outcome = await deliverDiscord(config, JSON.parse(claimed.embed_json))
  const delay = outcome.delay ?? 0
  const status = outcome.status === 'pending' && claimed.attempts >= maxAttempts ? 'failed' : outcome.status
  const statements = [db.prepare(`UPDATE gt_discord_announcements SET status=?,message_id=?,error=?,
      sent_at=CASE WHEN ?='sent' THEN unixepoch() END,next_at=unixepoch()+?
    WHERE id=? AND status='sending'`)
    .bind(status, outcome.messageId ?? null, outcome.error ?? null, status, delay, row.id)]
  if (delay) statements.push(db.prepare(`INSERT INTO gt_discord_webhook_pause(id,until_at) VALUES(1,unixepoch()+?)
    ON CONFLICT(id) DO UPDATE SET until_at=MAX(until_at,excluded.until_at)`).bind(delay))
  await db.batch(statements)
  return status === 'sent'
}

export async function processAnnouncementGroup(env, group) {
  const db = env.INDYCAR_DB
  const config = configuration(env)
  // Re-read each row after the preceding delivery so a pair can progress in order.
  for (const kind of ['results', 'standings']) {
    const row = await db.prepare(`SELECT a.* FROM gt_discord_announcements a WHERE group_id=? AND kind=? AND ${ready}`)
      .bind(group, kind).first()
    if (row && !(await processAnnouncement(env, row, config))) break
  }
}

export async function requestAnnouncementDelivery(env, group) {
  if (!env.GT_DISCORD_DELIVERY) return processAnnouncementGroup(env, group)
  const response = await env.GT_DISCORD_DELIVERY.fetch('https://gt-discord.internal/deliver', {
    method: 'POST',
    body: group,
  })
  if (!response.ok) throw new Error('The GT Discord delivery Worker could not process the request.')
}

export async function processDueAnnouncements(env) {
  const db = env.INDYCAR_DB
  await db.prepare(`UPDATE gt_discord_announcements SET status='uncertain',
    error='Delivery was interrupted. Check the Discord channel before reposting.'
    WHERE status='sending' AND claimed_at<unixepoch()-120`).run()
  const { results } = await db.prepare(`SELECT a.group_id FROM gt_discord_announcements a
    WHERE ${ready} ORDER BY a.next_at,a.id LIMIT 5`).all()
  for (const { group_id: group } of results) {
    try {
      await processAnnouncementGroup(env, group)
    } catch {
      console.error('GT Discord delivery processing failed.')
    }
  }
}

export async function enqueueManual(db, { eventId, kind, requestId }, actor) {
  const group = 'manual:' + requestId
  const result = await db.prepare(`
    INSERT INTO gt_discord_announcements (id,group_id,event_id,season_id,race_label,kind,trigger_source,actor,depends_on)
    SELECT ?1 || ':' || kinds.kind,?1,e.id,e.season_id,'Round ' || e.round_number || ' — ' || e.track,
      kinds.kind,'manual',?4,CASE WHEN ?3='both' AND kinds.kind='standings' THEN ?1 || ':results' END
    FROM gt_events e JOIN gt_seasons s ON s.id=e.season_id
      CROSS JOIN (SELECT 'results' AS kind UNION ALL SELECT 'standings') kinds
    WHERE e.id=?2 AND e.status='completed' AND s.status<>'draft'
      AND (?3='both' OR kinds.kind=?3)
      AND EXISTS (SELECT 1 FROM gt_results r WHERE r.event_id=e.id)
      AND NOT EXISTS (SELECT 1 FROM gt_discord_announcements WHERE group_id=?1)
      AND NOT EXISTS (SELECT 1 FROM gt_discord_announcements
        WHERE trigger_source='manual' AND actor=?4 AND created_at>unixepoch()-10)
    ON CONFLICT DO NOTHING
  `).bind(group, eventId, kind, actor).run()
  return { group, inserted: result.meta.changes > 0 }
}

export async function retryAnnouncement(db, id, actor) {
  return db.prepare(`UPDATE gt_discord_announcements SET status='pending',next_at=unixepoch(),error=NULL,
    retry_actor=?1,retried_at=unixepoch()
    WHERE id=?2 AND status='failed' AND attempts<?3 AND next_at<=unixepoch()
      AND NOT EXISTS (SELECT 1 FROM gt_discord_announcements WHERE retry_actor=?1 AND retried_at>unixepoch()-10)
    RETURNING group_id`).bind(actor, id, maxAttempts).first()
}

export async function announcementHistory(db, { before, group, id } = {}) {
  const fields = `a.id,a.race_label AS race,a.kind,a.trigger_source AS trigger,a.status,a.sent_at AS sentAt,a.error,
    a.attempts,a.message_id AS messageId,a.created_at AS createdAt,
    CASE WHEN a.status='failed' AND a.attempts<? AND a.next_at<=unixepoch() THEN 1 ELSE 0 END AS retryable,
    (SELECT parent.status FROM gt_discord_announcements parent WHERE parent.id=a.depends_on) AS prerequisite`
  const from = 'FROM gt_discord_announcements a'
  if (id) {
    const row = await db.prepare(`SELECT ${fields} ${from} WHERE a.id=?`).bind(maxAttempts, id).first()
    return { rows: row ? [row] : [] }
  }
  if (group) {
    const { results } = await db.prepare(`SELECT ${fields} ${from} WHERE a.group_id=? AND a.actor=? ORDER BY a.kind`)
      .bind(maxAttempts, group.id, group.actor).all()
    return { rows: results }
  }
  const query = db.prepare(`SELECT ${fields} ${from}
    ${before ? 'WHERE (a.created_at,a.id)<(?,?)' : ''} ORDER BY a.created_at DESC,a.id DESC LIMIT ${historySize + 1}`)
  const { results } = await (before ? query.bind(maxAttempts, ...before) : query.bind(maxAttempts)).all()
  const rows = results.slice(0, historySize)
  const last = rows.at(-1)
  return { rows, next: results.length > historySize ? [last.createdAt, last.id] : null }
}
