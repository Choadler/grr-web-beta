import { oauth, oauthOrigin, session, signOut, synchronize } from '../../../_shared/member-auth.js'
import { approveClaim, driverRecord, normalizeIndex, settings, validateMappings } from '../../../_shared/member-drivers.js'
import { AccountError, audit, bind, idPattern, json, now, readInput } from '../../../_shared/member-security.js'

const accountId = (value) => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)
const columns = 'id,discord_id,username,display_name,nickname,roles,membership,verified_at,status,permission,deletion_requested,created_at'
const superOnly = (actor) => {
  if (actor.permission !== 'super' || now() - actor.session_at > 3600) throw new AccountError('super_reauth_required', 403)
}

async function view(db, env, url) {
  const query = url.searchParams.get('q')?.trim().slice(0, 100) || ''
  const offset = Math.max(0, Math.min(10000, Number.parseInt(url.searchParams.get('offset') ?? '', 10) || 0))
  const cursor = Math.max(0, Number.parseInt(url.searchParams.get('before') ?? '', 10) || 0)
  const subject = url.searchParams.get('subject')
  const prefix = query.replace(/[\\%_]/g, '\\$&') + '%'
  const users = idPattern.test(query)
    ? bind(db, 'SELECT ' + columns + ' FROM member_accounts WHERE discord_id=?', query)
    : bind(db, `SELECT ${columns} FROM member_accounts WHERE username LIKE ? ESCAPE '\\'
        OR display_name LIKE ? ESCAPE '\\'
        OR nickname LIKE ? ESCAPE '\\'
      ORDER BY username COLLATE NOCASE,id LIMIT 26 OFFSET ?`, prefix, prefix, prefix, offset)
  const pending = bind(db, `SELECT c.*,a.username,a.nickname FROM member_claims c JOIN member_accounts a ON a.id=c.account_id
    WHERE c.status='pending' ORDER BY c.created_at DESC LIMIT 26 OFFSET ?`, offset)
  const activity = cursor
    ? bind(db, 'SELECT * FROM member_audit WHERE id<? ORDER BY id DESC LIMIT 26', cursor)
    : bind(db, 'SELECT * FROM member_audit ORDER BY id DESC LIMIT 26')
  const queries = [users, pending, activity]
  if (accountId(subject)) queries.push(
    bind(db, 'SELECT * FROM member_driver_links WHERE account_id=? ORDER BY league', subject),
    bind(db, 'SELECT * FROM member_claims WHERE account_id=? ORDER BY created_at DESC LIMIT 25', subject),
    bind(db, "SELECT created_at FROM member_audit WHERE subject_id=? AND action='sign_in' ORDER BY id DESC LIMIT 1", subject),
  )
  const [accounts, claims, logs, links, history, lastSignIn] = await db.batch(queries)
  return { accounts: accounts.results.slice(0, 25), claims: claims.results.slice(0, 25),
    more: accounts.results.length > 25 || claims.results.length > 25,
    logs: logs.results.slice(0, 25), nextLog: logs.results[25] ? logs.results[24].id : null,
    links: links?.results ?? [], history: history?.results ?? [], lastSignIn: lastSignIn?.results[0]?.created_at ?? null,
    config: await settings(db, env) }
}

async function manage(db, env, actor, input) {
  const { action, subject, id, reason } = input
  if (reason != null && (typeof reason !== 'string' || reason.length > 500)) throw new AccountError('invalid_reason')
  if (action === 'config') {
    superOnly(actor)
    const mappings = validateMappings(input.mappings)
    if (typeof input.automatic !== 'boolean' || (input.automatic && env.GRR_TRUST_DISCORD_NICKNAMES !== 'true')) {
      throw new AccountError('untrusted_nicknames')
    }
    const previous = await settings(db, env)
    await db.batch([
      bind(db, "INSERT INTO member_settings VALUES ('role_mappings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(mappings)),
      bind(db, "INSERT INTO member_settings VALUES ('automatic_claims',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(input.automatic)),
      audit(db, actor.id, null, 'discord_configuration_changed', { previous, mappings, automatic: input.automatic }),
    ])
    return
  }
  if (action === 'index') {
    await normalizeIndex(db, 100)
    return
  }
  if (action === 'approve' || action === 'deny') {
    if (!accountId(id)) throw new AccountError('invalid_input')
    const claim = await bind(db, 'SELECT account_id FROM member_claims WHERE id=?', id).first()
    if (!claim || claim.account_id === actor.id) throw new AccountError('claim_unavailable', 403)
    if (action === 'approve') return approveClaim(db, actor.id, id)
    if (!reason?.trim()) throw new AccountError('reason_required')
    const [result] = await db.batch([
      bind(db, "UPDATE member_claims SET status='denied',reason=?,reviewed_at=? WHERE id=? AND status='pending'", reason.trim(), now(), id),
      bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at)
        SELECT ?,?,'claim_denied',json_object('id',?,'reason',?),? WHERE changes()=1`, actor.id, claim.account_id, id, reason.trim(), now()),
    ])
    if (!result.meta.changes) throw new AccountError('claim_unavailable', 409)
    return
  }
  if (!accountId(subject)) throw new AccountError('invalid_input')
  const account = await bind(db, 'SELECT * FROM member_accounts WHERE id=?', subject).first()
  if (!account || subject === actor.id) throw new AccountError('invalid_subject', 403)
  if (account.permission !== 'user' || action === 'permission') superOnly(actor)
  if (action === 'refresh') return synchronize(env, account, true, true)
  if (action === 'link' || action === 'unlink') {
    const driver = await driverRecord(db, input.league, input.driver_key)
    if (!reason?.trim()) throw new AccountError('reason_required')
    const link = action === 'link'
    await db.batch([
      link
        ? bind(db, 'INSERT INTO member_driver_links VALUES (?,?,?,?,?)', driver.league, driver.driver_key, subject, driver.name, now())
        : bind(db, 'DELETE FROM member_driver_links WHERE league=? AND driver_key=? AND account_id=?', driver.league, driver.driver_key, subject),
      bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at)
        SELECT ?,?,?,json_object('league',?,'key',?,'reason',?),? WHERE changes()=1`,
        actor.id, subject, link ? 'driver_manually_linked' : 'driver_revoked', driver.league, driver.driver_key, reason.trim(), now()),
      bind(db, `UPDATE member_claims SET status='revoked',reason=?,reviewed_at=?
        WHERE account_id=? AND league=? AND driver_key=? AND status='approved' AND ?=0 AND changes()=1`,
        reason.trim(), now(), subject, driver.league, driver.driver_key, Number(link)),
    ])
    return
  }
  const mutations = []
  if (action === 'permission' && ['user', 'admin', 'super'].includes(input.permission)) {
    mutations.push(bind(db, 'UPDATE member_accounts SET permission=? WHERE id=?', input.permission, subject))
  } else if (action === 'suspend' || action === 'reinstate') {
    mutations.push(bind(db, "UPDATE member_accounts SET status=?,oauth_cipher=CASE WHEN ?='suspend' THEN NULL ELSE oauth_cipher END WHERE id=?",
      action === 'suspend' ? 'suspended' : 'active', action, subject))
  } else if (action === 'complete_deletion' && account.deletion_requested) {
    superOnly(actor)
    mutations.push(
      bind(db, `UPDATE member_accounts SET username='Deleted account',display_name=NULL,nickname=NULL,avatar=NULL,
        roles='[]',oauth_cipher=NULL,permission='user' WHERE id=? AND deletion_requested IS NOT NULL`, subject),
      bind(db, `UPDATE member_claims SET explanation='',reason=NULL,status=CASE WHEN status='pending'
        THEN 'withdrawn' ELSE status END WHERE account_id=?`, subject),
    )
  } else if (action !== 'revoke_sessions') throw new AccountError('invalid_action')
  mutations.push(
    bind(db, 'DELETE FROM member_sessions WHERE account_id=?', subject),
    audit(db, actor.id, subject, action, { previous: { status: account.status, permission: account.permission }, permission: input.permission, reason }),
  )
  await db.batch(mutations)
}

export async function onRequest({ request, env, params }) {
  const path = (params.path ?? []).join('/')
  try {
    if (request.method === 'GET' && (path === 'auth/start' || path === 'auth/callback')) return oauth(request, env, 'admin', path.slice(5))
    const url = new URL(request.url)
    if (url.origin !== oauthOrigin(env, 'admin')) throw new AccountError('configuration', 503)
    const input = request.method === 'POST' ? await readInput(request) : null
    if (input && path === 'sign-out') return json({}, 200, { 'Set-Cookie': await signOut(request, env, 'admin') })
    const actor = await session(request, env, 'admin', { required: Boolean(input) })
    if (request.method === 'GET' && path === 'session') return json({ permission: actor.permission, name: actor.nickname || actor.username })
    if (path === '' && request.method === 'GET') return json(await view(env.INDYCAR_DB, env, url))
    if (path === '' && input) {
      await manage(env.INDYCAR_DB, env, actor, input)
      return json({})
    }
    return json({ error: 'not_found' }, 404)
  } catch (error) {
    if (error instanceof AccountError) return json({ error: error.message }, error.status)
    if (String(error).includes('last operational super admin')) return json({ error: 'last_super' }, 409)
    if (/constraint|driver ownership/i.test(String(error))) return json({ error: 'ownership_conflict' }, 409)
    return json({ error: 'unavailable' }, 503)
  }
}
