import { oauth, oauthOrigin, session, signOut, synchronize } from '../../_shared/member-auth.js'
import { driverMatchKey, linkMatchingDrivers, memberships, normalizeIndex, searchDrivers, settings, submitClaim } from '../../_shared/member-drivers.js'
import { AccountError, audit, bind, hash, json, limit, now, readInput } from '../../_shared/member-security.js'
import { racingProfile, searchHometowns, verifyRacingProfile } from '../../_shared/member-location.js'

async function recordWrappedClaim(db, env, account, year) {
  if (!Number.isInteger(year) || !/^20\d{2}$/.test(String(year))) return
  await bind(db, `INSERT OR IGNORE INTO wrapped_events(year,action,visitor)
    SELECT year,'claim',? FROM wrapped_editions WHERE year=? AND state='live'`,
  await hash(env.GRR_OAUTH_ENCRYPTION_KEY + ':wrapped-member:' + account.id), year).run()
}

async function dashboard(db, env, account, matching) {
  const config = await settings(db, env)
  const [links, claims] = await db.batch([
    bind(db, 'SELECT league,driver_key,name FROM member_display_driver_links WHERE account_id=? ORDER BY league', account.id),
    bind(db, 'SELECT id,league,name,status,reason,dispute,created_at FROM member_claims WHERE account_id=? ORDER BY created_at DESC LIMIT 25', account.id),
  ])
  const avatar = /^[a-z0-9_]+$/i.test(account.avatar ?? '') ?
    `https://cdn.discordapp.com/avatars/${account.discord_id}/${account.avatar}.png?size=64` : null
  return {
    name: account.nickname || account.display_name || account.username, avatar,
    memberships: memberships(JSON.parse(account.roles), config.mappings),
    verifiedAt: account.verified_at, admin: account.permission !== 'user',
    links: links.results, claims: claims.results,
    racingProfile: racingProfile(account.racing_profile),
    matching: matching ?? (driverMatchKey(account) ? 'unchecked' : 'name_required'),
  }
}

export async function onRequest({ request, env, params }) {
  const path = (params.path ?? []).join('/')
  try {
    if (request.method === 'GET' && (path === 'auth/start' || path === 'auth/callback')) {
      return oauth(request, env, 'member', path.slice(5))
    }
    if (new URL(request.url).origin !== oauthOrigin(env, 'member')) return json({ error: 'configuration' }, 503)
    if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method' }, 405)
    const input = request.method === 'POST' ? await readInput(request) : null
    if (input && path === 'sign-out') return json({}, 200, { 'Set-Cookie': await signOut(request, env, 'member') })
    const db = env.INDYCAR_DB
    const account = await session(request, env, 'member', { required: Boolean(input && ['claims', 'link-matches', 'racing-profile'].includes(path)), sync: path !== 'sync' && path !== 'delete' })
    if (!input && path === 'session') {
      const avatar = /^[a-z0-9_]+$/i.test(account.avatar ?? '') ?
        `https://cdn.discordapp.com/avatars/${account.discord_id}/${account.avatar}.png?size=64` : null
      const link = await bind(db, 'SELECT name FROM member_display_driver_links WHERE account_id=? ORDER BY league LIMIT 1', account.id).first()
      return json({ name: account.nickname || account.display_name || account.username, avatar, admin: account.permission !== 'user', driver: link?.name })
    }
    if (input && path === 'link-matches') {
      await limit(db, 'link-matches:' + account.id, 5)
      const wasLinked = input.wrappedYear && await bind(db, 'SELECT 1 FROM member_driver_links WHERE account_id=? LIMIT 1', account.id).first()
      const matching = await linkMatchingDrivers(db, account)
      const result = await dashboard(db, env, account, matching)
      if (!wasLinked && result.links.length) await recordWrappedClaim(db, env, account, input.wrappedYear)
      return json(result)
    }
    if (!input && path === '') return json(await dashboard(db, env, account))
    if (input && path === 'hometowns') {
      await limit(db, 'hometown-search:' + account.id, 2)
      return json({ places: await searchHometowns(env, request, input) })
    }
    if (input && path === 'racing-profile') {
      await limit(db, 'racing-profile:' + account.id, 2)
      const profile = await verifyRacingProfile(env, request, input, racingProfile(account.racing_profile))
      const stored = await bind(db, `UPDATE member_accounts SET racing_profile=?
        WHERE id=? AND status='active' AND membership='member' AND deletion_requested IS NULL
        RETURNING racing_profile`, JSON.stringify(profile), account.id).first()
      if (!stored) throw new AccountError('sign_in_required', 401)
      return json({ racingProfile: racingProfile(stored.racing_profile) })
    }
    if (!input && path === 'drivers') {
      await limit(db, 'search:' + account.id, 2)
      const query = new URL(request.url).searchParams.get('q') ?? ''
      if (query.trim().length < 2 || query.length > 100) throw new AccountError('invalid_search')
      return json(await searchDrivers(db, query))
    }
    if (input && path === 'sync') {
      await limit(db, 'sync:' + account.id, 30)
      const refreshed = await synchronize(env, account, true, true)
      const matching = await linkMatchingDrivers(db, refreshed)
      return json(await dashboard(db, env, refreshed, matching))
    }
    if (input && path === 'claims') {
      await limit(db, 'claim:' + account.id, 30)
      await normalizeIndex(db, 25)
      await submitClaim(db, env, account, input)
      await recordWrappedClaim(db, env, account, input.wrappedYear)
      return json(await dashboard(db, env, account), 201)
    }
    if (input && path === 'withdraw') {
      if (typeof input.id !== 'string') throw new AccountError('invalid_input')
      await db.batch([
        bind(db, "UPDATE member_claims SET status='withdrawn',reviewed_at=? WHERE id=? AND account_id=? AND status='pending'", now(), input.id, account.id),
        bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at)
          SELECT ?,?,'claim_withdrawn',json_object('id',?),? WHERE changes()=1`, account.id, account.id, input.id, now()),
      ])
      return json(await dashboard(db, env, account))
    }
    if (input && path === 'delete' && input.confirm === true) {
      await db.batch([
        bind(db, 'UPDATE member_accounts SET deletion_requested=?,oauth_cipher=NULL,racing_profile=NULL WHERE id=?', now(), account.id),
        bind(db, 'DELETE FROM member_sessions WHERE account_id=?', account.id),
        audit(db, account.id, account.id, 'deletion_requested'),
      ])
      return json({}, 200, { 'Set-Cookie': await signOut(request, env, 'member') })
    }
    return json({ error: 'not_found' }, 404)
  } catch (error) {
    if (error instanceof AccountError) return json({ error: error.message }, error.status)
    if (String(error).includes('last operational super admin')) return json({ error: 'last_super' }, 409)
    return json({ error: 'unavailable' }, 503)
  }
}
