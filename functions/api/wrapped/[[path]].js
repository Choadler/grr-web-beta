import { session } from '../../_shared/member-auth.js'
import { AccountError, bind, hash, json, limit, readInput } from '../../_shared/member-security.js'
import { fail, publicOwner, publicRecap, published, snapshotPayload, today, verifiedCupAlias, wrappedError, yearPattern } from '../../_shared/wrapped.js'

const available = `SELECT e.*,CASE WHEN e.state='soon' THEN e.config ELSE COALESCE(v.config,e.config) END AS visible_config FROM wrapped_editions e
  LEFT JOIN wrapped_versions v ON v.id=e.published`
const own = `SELECT e.year,e.state,v.config,s.snapshot,u.slug,u.visible,s.driver FROM wrapped_editions e
  JOIN wrapped_versions v ON v.id=e.published JOIN wrapped_snapshots s ON s.version=v.id
  JOIN member_driver_links l ON l.account_id=? AND (CASE WHEN l.league='cup' THEN 'cup:' ELSE 'ir:' END)||l.driver_key=s.driver
  LEFT JOIN wrapped_unlocks u ON u.year=e.year AND u.driver=s.driver AND u.account=l.account_id
  WHERE ${published} AND ${verifiedCupAlias('l.account_id')}`

const campaign = (row) => {
  const config = JSON.parse(row.visible_config)
  return { year: row.year, state: row.state, config, banner: Boolean(row.banner && row.state !== 'archived' &&
    (!config.campaignEnd || config.campaignEnd >= today())) }
}

async function record(db, year, action, visitor, target = '') {
  await bind(db, `INSERT OR IGNORE INTO wrapped_events(year,action,visitor,target)
    SELECT year,?,?,? FROM wrapped_editions WHERE year=? AND state='live'`, action, visitor, target, year).run()
}

async function me(db, request, env, year, input) {
  let account
  try { account = await session(request, env, 'member', { required: Boolean(input) }) }
  catch (error) {
    if (!(error instanceof AccountError) || input || error.message !== 'sign_in_required') throw error
    return json({ status: 'guest', editions: [] })
  }
  const [results, claims] = await db.batch([
    bind(db, own + (year ? ' AND e.year=? ORDER BY s.driver' : ' ORDER BY e.year DESC,s.driver'), account.id, ...(year ? [year] : [])),
    bind(db, `SELECT EXISTS(SELECT 1 FROM member_driver_links WHERE account_id=?) AS linked,
      EXISTS(SELECT 1 FROM member_claims WHERE account_id=? AND status='pending') AS pending`, account.id, account.id),
  ])
  const rows = [...new Map(results.results.map((row) => [row.year + ':' + row.driver, row])).values()]
  if (input) {
    const row = rows.find((entry) => entry.driver === input.driver) ?? (rows.length === 1 ? rows[0] : null)
    if (!row) fail('A verified driver claim and eligible recap are required.', 403)
    if (input.action === 'unlock') {
      if (input.confirm !== true) fail('Confirm the public visibility setting before unlocking.')
      await bind(db, `INSERT INTO wrapped_unlocks(year,driver,account,slug)
        SELECT e.year,s.driver,l.account_id,? FROM wrapped_editions e
        JOIN wrapped_snapshots s ON s.version=e.published AND s.driver=?
        JOIN member_driver_links l ON l.account_id=? AND (CASE WHEN l.league='cup' THEN 'cup:' ELSE 'ir:' END)||l.driver_key=s.driver
        JOIN member_accounts a ON a.id=l.account_id AND a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
        WHERE e.year=? AND ${published} AND ${verifiedCupAlias('l.account_id')}
        ON CONFLICT(year,driver) DO UPDATE SET account=excluded.account,slug=excluded.slug,visible=1
          WHERE wrapped_unlocks.account<>excluded.account`, crypto.randomUUID(), row.driver, account.id, year).run()
    } else if (input.action === 'visibility' && typeof input.visible === 'boolean' && row.slug) {
      await bind(db, `UPDATE wrapped_unlocks SET visible=? WHERE year=? AND driver=? AND account=?
        AND EXISTS (SELECT 1 FROM member_driver_links l WHERE l.account_id=?
          AND (CASE WHEN l.league='cup' THEN 'cup:' ELSE 'ir:' END)||l.driver_key=wrapped_unlocks.driver)`,
      Number(input.visible), year, row.driver, account.id, account.id).run()
    } else fail('Invalid recap action.')
    return me(db, request, env, year)
  }
  const { linked, pending } = claims.results[0]
  return json({
    status: rows.some((row) => row.slug) ? 'unlocked' : rows.length ? 'eligible' : linked ? 'ineligible' : pending ? 'pending' : 'claim',
    editions: rows.map((row) => ({
      year: row.year, driver: row.driver, slug: row.slug, visible: Boolean(row.visible),
      recap: row.slug ? snapshotPayload(row) : null,
      avatar: row.slug && /^\d{17,20}$/.test(account.discord_id) && /^(?:a_)?[a-f0-9]{32}$/i.test(account.avatar ?? '') ?
        'https://cdn.discordapp.com/avatars/' + account.discord_id + '/' + account.avatar + '.png?size=256' : null,
    })),
  })
}

async function analytics(db, request, env, year, input) {
  if (!['personal_view','public_view','community_view','complete','share','export','shared_entry'].includes(input.action)) fail('Unknown event.')
  const salt = env.GRR_OAUTH_ENCRYPTION_KEY
  if (!salt) return json({})
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local'
  // Avoid storing network addresses or collecting cross-site identifiers.
  const visitor = await hash(salt + ':wrapped:' + year + ':' + ip)
  if (input.target === 'community') {
    if (['personal_view','public_view','shared_entry'].includes(input.action)) fail('Invalid target.')
  } else if (typeof input.target === 'string' && input.target !== 'personal') {
    if (!await publicRecap(db, year, input.target) || ['personal_view','community_view'].includes(input.action)) fail('Invalid target.', 404)
  } else {
    if (['public_view','community_view','shared_entry'].includes(input.action)) fail('Invalid target.')
    const account = await session(request, env, 'member', { sync: false })
    const unlocked = await bind(db, own + ' AND e.year=? AND u.slug IS NOT NULL LIMIT 1', account.id, year).first()
    if (!unlocked) fail('Recap unavailable.', 404)
    await record(db, year, input.action, await hash(salt + ':wrapped-member:' + account.id), '')
    return json({})
  }
  if (input.action === 'shared_entry') await limit(db, 'wrapped-entry:' + visitor, 2)
  await record(db, year, input.action, visitor, input.action === 'community_view' ? '' : input.target)
  return json({})
}

async function avatar(db, request, env, year, slug) {
  let row = await publicRecap(db, year, slug)
  if (!row) {
    const account = await session(request, env, 'member', { sync: false })
    const owned = await bind(db, own + ' AND e.year=? AND u.slug=?', account.id, year, slug).first()
    if (owned) row = account
  }
  if (!row || !/^\d{17,20}$/.test(row.discord_id) || !/^\w+$/.test(row.avatar ?? '')) fail('Image unavailable.', 404)
  const response = await fetch('https://cdn.discordapp.com/avatars/' + row.discord_id + '/' + row.avatar + '.png?size=256',
    { redirect: 'error', signal: AbortSignal.timeout(4000) })
  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/png') fail('Image unavailable.', 404)
  return new Response(response.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff' } })
}

export async function onRequest({ request, env, params }) {
  try {
    const db = env.INDYCAR_DB
    const [action = 'catalog', rawYear, slug, extra] = params.path ?? []
    const year = yearPattern.test(rawYear ?? '') ? Number(rawYear) : null
    if (extra || (rawYear && !year)) fail('Edition unavailable.', 404)
    if (request.method === 'POST') {
      const input = await readInput(request)
      if (year && action === 'me' && !slug) return await me(db, request, env, year, input)
      if (year && action === 'event' && !slug) return await analytics(db, request, env, year, input)
      fail('Unknown action.', 404)
    }
    if (request.method !== 'GET') fail('Method unavailable.', 405)
    if (action === 'catalog' && !rawYear) {
      const rows = await db.prepare(available + " WHERE e.state IN ('live','soon','archived') ORDER BY e.year DESC").all()
      return json(rows.results.map(campaign))
    }
    if (action === 'me' && !slug) return await me(db, request, env, year)
    if (action === 'profile' && !rawYear) {
      const keys = (new URL(request.url).searchParams.get('drivers') ?? '').split(',')
      if (!keys.length || keys.length > 16 || keys.some((key) => !/^(cup|ir):[1-9]\d{0,11}$/.test(key))) fail('Invalid driver profile.')
      const matches = await bind(db, `SELECT u.year,u.slug,s.snapshot FROM json_each(?) k
        JOIN wrapped_unlocks u ON u.driver=k.value AND u.visible=1
        JOIN wrapped_editions e ON e.year=u.year
        JOIN wrapped_snapshots s ON s.version=e.published AND s.driver=u.driver
        JOIN member_accounts a ON a.id=u.account
        WHERE ${published} AND ${publicOwner} ORDER BY u.year DESC LIMIT 40`, JSON.stringify(keys)).all()
      return json(matches.results.map((row) => ({ year: row.year, slug: row.slug,
        name: JSON.parse(row.snapshot).name, slides: JSON.parse(row.snapshot).slides.slice(0, 3) })))
    }
    if (year && action === 'avatar' && slug) return await avatar(db, request, env, year, slug)
    if (year && action === 'community' && !slug) {
      const row = await bind(db, `SELECT e.year,v.config,v.community AS snapshot
        FROM wrapped_editions e JOIN wrapped_versions v ON v.id=e.published WHERE e.year=? AND ${published}`, year).first()
      if (row) return json(snapshotPayload(row))
    }
    if (year && action === 'driver' && slug) {
      const row = await publicRecap(db, year, slug)
      if (row) {
        const history = await bind(db, `SELECT x.year,x.slug FROM wrapped_unlocks u
          JOIN wrapped_unlocks x ON x.driver=u.driver AND x.account=u.account AND x.visible=1
          JOIN wrapped_editions e ON e.year=x.year JOIN wrapped_snapshots s ON s.version=e.published AND s.driver=x.driver
          WHERE u.year=? AND u.slug=? AND ${published} ORDER BY x.year DESC`, year, slug).all()
        return json({ ...snapshotPayload(row), history: history.results, avatar: '/api/wrapped/avatar/' + year + '/' + slug })
      }
    }
    fail('Wrapped is unavailable.', 404)
  } catch (error) { return wrappedError(error) }
}
