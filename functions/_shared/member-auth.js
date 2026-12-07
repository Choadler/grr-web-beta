import { AccountError, audit, bind, cookie, hash, idPattern, limit, now, random, redirect, sessionCookie, setCookie, tokenCipher } from './member-security.js'

const clientId = '1577439253086863571'
const tokenEndpoint = 'https://discord.com/api/v10/oauth2/token'
const stateCookie = '__Host-grr-oauth'
const returnCookie = '__Host-grr-oauth-accounts'
const durations = { member: 30 * 86400, admin: 8 * 3600 }
const bound = (value, fallback, min, max) => Math.max(min, Math.min(max, Number(value) || fallback))

export function oauthOrigin(env, audience) {
  const configured = audience === 'admin' ? env.GRR_ADMIN_ORIGIN : env.GRR_ACCOUNT_ORIGIN
  const origin = configured || (audience === 'admin' ? 'https://grassrootsracing.org' : 'https://www.grassrootsracing.org')
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$|^http:\/\/localhost(?::\d+)?$/.test(origin)) throw new AccountError('configuration', 503)
  return origin
}

const endpoint = (audience) => audience === 'admin' ? '/admin/api/accounts/auth' : '/api/account/auth'
const target = (audience) => audience === 'admin' ? '/admin' : '/my-grr'
const callback = (env, audience) => oauthOrigin(env, audience) + endpoint(audience) + '/callback'

async function configuration(env, request, audience) {
  if (!env.INDYCAR_DB || !env.GRR_DISCORD_CLIENT_SECRET || !idPattern.test(env.GRR_DISCORD_GUILD_ID ?? '') ||
      new URL(request.url).origin !== oauthOrigin(env, audience)) throw new AccountError('configuration', 503)
  return tokenCipher(env.GRR_OAUTH_ENCRYPTION_KEY)
}

async function discord(url, options = {}) {
  let response
  try {
    response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(6000) })
  } catch { throw new AccountError('discord_unavailable', 503) }
  if (response.status >= 300 && response.status < 400) throw new AccountError('discord_unavailable', 503)
  if (response.status === 429) {
    const error = new AccountError('discord_unavailable', 503)
    const retry = Number(response.headers.get('Retry-After')) || Number((await response.json().catch(() => ({}))).retry_after)
    error.retryAfter = Math.ceil(Math.max(1, retry || 60))
    throw error
  }
  return response
}

async function exchange(env, params) {
  const response = await discord(tokenEndpoint, {
    method: 'POST',
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: env.GRR_DISCORD_CLIENT_SECRET }),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    if (error.error === 'invalid_grant') throw new AccountError('reauthenticate', 401)
    throw new AccountError('discord_unavailable', 503)
  }
  const value = await response.json()
  if (!value.access_token || !value.refresh_token || !(value.expires_in > 0)) throw new AccountError('discord_unavailable', 503)
  return { access: value.access_token, refresh: value.refresh_token, expires: now() + value.expires_in }
}

async function profile(env, token) {
  const headers = { Authorization: 'Bearer ' + token.access }
  const base = 'https://discord.com/api/v10/users/@me'
  const [userResponse, memberResponse] = await Promise.all([
    discord(base, { headers }),
    discord(base + '/guilds/' + env.GRR_DISCORD_GUILD_ID + '/member', { headers }),
  ])
  if (userResponse.status === 401 || memberResponse.status === 401) throw new AccountError('reauthenticate', 401)
  if (!userResponse.ok) throw new AccountError('discord_unavailable', 503)
  const user = await userResponse.json()
  if (!idPattern.test(user.id) || typeof user.username !== 'string') throw new AccountError('discord_unavailable', 503)
  if (memberResponse.status === 404 && (await memberResponse.json().catch(() => ({}))).code === 10007) return { user, member: null }
  if (!memberResponse.ok) throw new AccountError('discord_unavailable', 503)
  const member = await memberResponse.json()
  if (!Array.isArray(member.roles) || !member.roles.every((role) => idPattern.test(role)) ||
      (member.user && member.user.id !== user.id)) throw new AccountError('discord_unavailable', 503)
  return { user, member }
}

const fields = (user, member) => [
  user.username, user.global_name ?? null, member.nick ?? null, user.avatar ?? null,
  JSON.stringify([...new Set(member.roles)].sort()),
]
const interval = (env) => bound(env.GRR_DISCORD_SYNC_SECONDS, 300, 60, 3600)
const maximumAge = (env) => bound(env.GRR_MEMBERSHIP_MAX_AGE_SECONDS, 3600, interval(env), 86400)
const sessionClear = (audience) => setCookie(sessionCookie(audience), '', 0)

async function markFormer(db, id, checkedAt) {
  await db.batch([
    bind(db, `INSERT INTO member_audit(subject_id,action,created_at)
      SELECT id,'discord_departure',? FROM member_accounts WHERE id=? AND membership='member' AND verified_at <= ?`, now(), id, checkedAt),
    bind(db, `UPDATE member_accounts SET membership='former',roles='[]',oauth_cipher=NULL,next_sync=0
      WHERE id=? AND verified_at <= ?`, id, checkedAt),
    bind(db, `DELETE FROM member_sessions WHERE account_id=? AND EXISTS
      (SELECT 1 FROM member_accounts WHERE id=? AND membership='former')`, id, id),
  ])
}

export async function oauth(request, env, audience, action) {
  let wrappedYear = null
  try {
    const cipher = await configuration(env, request, audience)
    const db = env.INDYCAR_DB
    const url = new URL(request.url)
    const time = now()
    if (action === 'start') {
      if (request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new AccountError('invalid_origin', 403)
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local'
      await limit(db, 'oauth:' + await hash(ip + ':' + Math.floor(time / 10)), 10)
      const [state, browser, verifier] = [random(), random(), random()]
      const campaign = url.searchParams.get('wrapped')
      wrappedYear = audience === 'member' && /^20\d{2}$/.test(campaign ?? '') ? Number(campaign) : null
      const stateHash = await hash(state)
      await db.batch([
        bind(db, 'DELETE FROM member_oauth_states WHERE expires_at<=?', time),
        bind(db, 'DELETE FROM member_limits WHERE expires_at<=?', time),
        bind(db, 'DELETE FROM member_sessions WHERE expires_at<=?', time),
        bind(db, `UPDATE member_accounts SET oauth_cipher=NULL WHERE id IN (
          SELECT a.id FROM member_accounts a WHERE a.oauth_cipher IS NOT NULL AND a.verified_at<? AND NOT EXISTS
          (SELECT 1 FROM member_sessions s WHERE s.account_id=a.id AND s.expires_at>?) LIMIT 50)`, time - durations.member, time),
        bind(db, 'INSERT INTO member_oauth_states VALUES (?,?,?,?,?)',
          stateHash, await hash(browser), verifier, url.origin, time + 300),
        ...(wrappedYear ? [bind(db, 'INSERT INTO wrapped_oauth_attribution VALUES (?,?)', stateHash, wrappedYear)] : []),
      ])
      const params = new URLSearchParams({
        client_id: clientId, redirect_uri: callback(env, audience), response_type: 'code',
        scope: 'identify guilds.members.read', state, code_challenge: await hash(verifier), code_challenge_method: 'S256',
      })
      const subject = url.searchParams.get('subject') ?? ''
      const accountReturn = audience === 'member' && url.searchParams.get('return') === 'accounts'
        ? (/^[a-f0-9-]{36}$/i.test(subject) ? subject : 'accounts') : ''
      return redirect('https://discord.com/oauth2/authorize?' + params, [
        setCookie(stateCookie, browser, 300), setCookie(returnCookie, accountReturn, accountReturn ? 300 : 0),
      ])
    }
    const state = url.searchParams.get('state')
    const code = url.searchParams.get('code')
    const browser = cookie(request, stateCookie)
    if (!state || !/^[\w-]{43}$/.test(state) || !browser) throw new AccountError('invalid_state')
    const stateHash = await hash(state)
    const [attribution, consumed] = await db.batch([
      bind(db, 'SELECT year FROM wrapped_oauth_attribution WHERE state_hash=?', stateHash),
      bind(db, `DELETE FROM member_oauth_states
        WHERE state_hash=? AND browser_hash=? AND origin=? AND expires_at>? RETURNING verifier`,
      stateHash, await hash(browser), url.origin, time),
    ])
    const saved = consumed.results[0]
    if (!saved) throw new AccountError('invalid_state')
    wrappedYear = audience === 'member' ? attribution.results[0]?.year ?? null : null
    if (!code || code.length > 512) throw new AccountError('login_cancelled')
    const token = await exchange(env, { grant_type: 'authorization_code', code, code_verifier: saved.verifier, redirect_uri: callback(env, audience) })
    const { user, member } = await profile(env, token)
    if (!member) {
      const account = await bind(db, 'SELECT id FROM member_accounts WHERE discord_id=?', user.id).first()
      if (account) await markFormer(db, account.id, time)
      throw new AccountError('membership_required', 403)
    }
    const encrypted = await cipher.seal(user.id, token)
    const confirmedAt = now()
    const newAccountId = crypto.randomUUID()
    const row = await bind(db, `INSERT INTO member_accounts
      (id,discord_id,username,display_name,nickname,avatar,roles,verified_at,next_sync,oauth_cipher,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(discord_id) DO UPDATE SET username=excluded.username,display_name=excluded.display_name,
      nickname=excluded.nickname,avatar=excluded.avatar,roles=excluded.roles,verified_at=excluded.verified_at,
      membership='member',next_sync=excluded.next_sync,oauth_cipher=excluded.oauth_cipher
      WHERE member_accounts.status='active' AND member_accounts.deletion_requested IS NULL
      RETURNING *`, newAccountId, user.id, ...fields(user, member), confirmedAt, confirmedAt + interval(env), encrypted, confirmedAt).first()
    if (!row) {
      const status = await bind(db, 'SELECT status FROM member_accounts WHERE discord_id=?', user.id).first('status')
      throw new AccountError(status === 'suspended' ? 'suspended' : 'deletion_requested', 403)
    }
    if (idPattern.test(env.GRR_SUPER_ADMIN_DISCORD_ID ?? '') && env.GRR_SUPER_ADMIN_DISCORD_ID === user.id) {
      await db.batch([
        bind(db, "INSERT INTO member_settings(key,value) VALUES ('bootstrap',?) ON CONFLICT(key) DO NOTHING", row.id),
        bind(db, "UPDATE member_accounts SET permission='super' WHERE id=? AND changes()=1", row.id),
        bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,created_at)
          SELECT ?,?,'bootstrap_super_admin',? WHERE changes()=1`, row.id, row.id, now()),
      ])
    }
    const permission = await bind(db, 'SELECT permission FROM member_accounts WHERE id=?', row.id).first('permission')
    if (audience === 'admin' && permission === 'user') throw new AccountError('admin_required', 403)
    const session = random()
    const previous = cookie(request, sessionCookie(audience))
    const statements = [
      bind(db, `INSERT INTO member_sessions SELECT ?,id,?,?,? FROM member_accounts
        WHERE id=? AND status='active' AND membership='member' AND deletion_requested IS NULL`,
        await hash(session), audience, confirmedAt, confirmedAt + durations[audience], row.id),
      audit(db, row.id, row.id, 'sign_in', { audience }),
    ]
    if (previous) statements.unshift(bind(db, 'DELETE FROM member_sessions WHERE token_hash=?', await hash(previous)))
    if (wrappedYear && row.id === newAccountId) {
      statements.push(bind(db, `INSERT OR IGNORE INTO wrapped_events(year,action,visitor)
        SELECT year,'registration',? FROM wrapped_editions WHERE year=? AND state='live'`,
      await hash(env.GRR_OAUTH_ENCRYPTION_KEY + ':wrapped-member:' + row.id), wrappedYear))
    }
    await db.batch(statements)
    const accountReturn = cookie(request, returnCookie)
    let destination = target(audience)
    if (wrappedYear) destination = '/wrapped'
    else if (audience === 'member' && permission !== 'user') {
      if (accountReturn === 'accounts') destination = '/admin/accounts'
      else if (/^[a-f0-9-]{36}$/i.test(accountReturn ?? '')) destination = '/admin/accounts?subject=' + accountReturn
    }
    return redirect(destination, [setCookie(stateCookie, '', 0), setCookie(sessionCookie(audience), session, durations[audience]), setCookie(returnCookie, '', 0)])
  } catch (error) {
    const code = error instanceof AccountError ? error.message : 'unavailable'
    const query = new URLSearchParams({ account: code })
    if (wrappedYear) query.set('wrapped', String(wrappedYear))
    return redirect((audience === 'admin' ? '/admin/sign-in' : target(audience)) + '?' + query,
      [setCookie(stateCookie, '', 0), setCookie(returnCookie, '', 0)])
  }
}

export async function synchronize(env, row, required = false, force = false) {
  const db = env.INDYCAR_DB
  const time = now()
  const maxAge = maximumAge(env)
  const stale = time - row.verified_at >= maxAge
  if (time < row.next_sync && row.next_sync > row.verified_at + interval(env)) {
    if (force || stale || (required && time - row.verified_at >= interval(env))) throw new AccountError('verification_required', 503)
    return row
  }
  if (!force && time < row.next_sync && (!required || time - row.verified_at < interval(env)) && !stale) return row
  const locked = await bind(db, `UPDATE member_accounts SET next_sync=? WHERE id=? AND next_sync=? AND verified_at=?
    AND oauth_cipher=? AND status='active' AND deletion_requested IS NULL RETURNING id`,
    time + interval(env) + 1, row.id, row.next_sync, row.verified_at, row.oauth_cipher).first()
  if (!locked) {
    if (required || stale || force) throw new AccountError('verification_required', 503)
    return row
  }
  try {
    const cipher = await tokenCipher(env.GRR_OAUTH_ENCRYPTION_KEY)
    let token = await cipher.open(row.discord_id, row.oauth_cipher)
    let encrypted = row.oauth_cipher
    if (token.expires <= time + 60) {
      token = await exchange(env, { grant_type: 'refresh_token', refresh_token: token.refresh })
      encrypted = await cipher.seal(row.discord_id, token)
      await bind(db, 'UPDATE member_accounts SET oauth_cipher=? WHERE id=? AND oauth_cipher=?', encrypted, row.id, row.oauth_cipher).run()
    }
    const { user, member } = await profile(env, token)
    if (user.id !== row.discord_id) throw new AccountError('verification_required', 503)
    if (!member) {
      await markFormer(db, row.id, time)
      throw new AccountError('membership_required', 403)
    }
    const updated = await bind(db, `UPDATE member_accounts SET username=?,display_name=?,nickname=?,avatar=?,roles=?,verified_at=?,next_sync=?
      WHERE id=? AND oauth_cipher=? AND status='active' AND deletion_requested IS NULL RETURNING *`,
    ...fields(user, member), now(), now() + interval(env), row.id, encrypted).first()
    if (!updated) throw new AccountError('verification_required', 503)
    if (updated.roles !== row.roles) await audit(db, null, row.id, 'discord_roles_changed', { before: JSON.parse(row.roles), after: JSON.parse(updated.roles) }).run()
    return updated
  } catch (error) {
    if (error instanceof AccountError && error.message === 'membership_required') throw error
    if (error.retryAfter) await bind(db, 'UPDATE member_accounts SET next_sync=max(next_sync,?) WHERE id=?', time + error.retryAfter, row.id).run()
    if (required || stale || force) throw new AccountError(error instanceof AccountError && error.message === 'reauthenticate' ? 'reauthenticate' : 'discord_unavailable', 503)
    return row
  }
}

export async function session(request, env, audience, { required = false, sync = true } = {}) {
  const token = cookie(request, sessionCookie(audience))
  if (!token || !env.INDYCAR_DB) throw new AccountError('sign_in_required', 401)
  const db = env.INDYCAR_DB
  const tokenHash = await hash(token)
  const row = await bind(db, `SELECT a.*,s.created_at AS session_at FROM member_sessions s
    JOIN member_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.audience=? AND s.expires_at>?`,
    tokenHash, audience, now()).first()
  if (!row) throw new AccountError('sign_in_required', 401)
  if (row.status === 'suspended') throw new AccountError('suspended', 403)
  if (row.deletion_requested) throw new AccountError('deletion_requested', 403)
  if (row.membership !== 'member') throw new AccountError('membership_required', 403)
  if (audience === 'admin' && row.permission === 'user') throw new AccountError('admin_required', 403)
  if (!sync) return row
  const fresh = await synchronize(env, row, required)
  if (audience === 'admin' && fresh.permission === 'user') throw new AccountError('admin_required', 403)
  return { ...fresh, session_at: row.session_at }
}

export async function adminSession(request, env, options) {
  const actor = await session(request, env, 'member', options)
  if (!['admin', 'super'].includes(actor.permission)) throw new AccountError('admin_required', 403)
  return actor
}

export async function signOut(request, env, audience) {
  const token = cookie(request, sessionCookie(audience))
  if (token && env.INDYCAR_DB) {
    const db = env.INDYCAR_DB
    const tokenHash = await hash(token)
    const row = await bind(db, 'SELECT account_id FROM member_sessions WHERE token_hash=? AND audience=?', tokenHash, audience).first()
    if (row) await db.batch([
      bind(db, 'DELETE FROM member_sessions WHERE token_hash=? AND audience=?', tokenHash, audience),
      audit(db, row.account_id, row.account_id, 'sign_out', { audience }),
    ])
  }
  return sessionClear(audience)
}
