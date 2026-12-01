import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { onRequest as memberApi } from '../functions/api/account/[[path]].js'
import { onRequest as adminApi } from '../functions/admin/api/accounts/[[path]].js'
import { onRequest as middleware } from '../functions/_middleware.js'
import { approveClaim, automaticCandidate, memberships, normalizeDriverName, normalizeIndex, searchDrivers, submitClaim } from '../functions/_shared/member-drivers.js'
import { hash, now, random } from '../functions/_shared/member-security.js'

const dir = new URL('../migrations/', import.meta.url)
const memberOrigin = 'https://www.grassrootsracing.org'
const adminOrigin = 'https://grassrootsracing.org'
const guild = '123456789012345678'
const discordId = '456789012345678901'
const role = '123456789012345679'

function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=OFF')
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql') && !name.startsWith('0029')).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'))
  db.exec('PRAGMA foreign_keys=ON')
  db.exec(readFileSync(new URL('0029_member_accounts.sql', dir), 'utf8'))
  function prepare(sql) {
    return {
      bind(...args) {
        return {
          async first(column) {
            const row = db.prepare(sql).get(...args)
            return column ? row?.[column] ?? null : row ?? null
          },
          async all() { return { results: db.prepare(sql).all(...args) } },
          async run() {
            return { meta: db.prepare(sql).run(...args) }
          },
        }
      },
    }
  }
  return { db, binding: { prepare, async batch(statements) {
    db.exec('BEGIN')
    try {
      const results = []
      for (const statement of statements) {
        try { results.push(await statement.all()) }
        catch (error) {
          if (!/does not return data/.test(error.message)) throw error
          results.push(await statement.run())
        }
        results.at(-1).meta ??= db.prepare('SELECT changes() AS changes').get()
      }
      db.exec('COMMIT')
      return results
    } catch (error) { db.exec('ROLLBACK'); throw error }
  } } }
}

test('normalizes Discord formatting while retaining names and iRacing suffixes', () => {
  const cases = [
    ['Caleb “The Uberman” Tipton #69', 'caleb tipton'], ['Corey “Corndog” Godwin #94', 'corey godwin'],
    ['Corey Knoedler #46', 'corey knoedler'], ['#46 Corey Knoedler', 'corey knoedler'],
    ['[46] Corey Knoedler', 'corey knoedler'], ['Corey (Bearcat) Knoedler', 'corey knoedler'],
    ['COREY KNOEDLER', 'corey knoedler'], ['Corey Knoedler 🏆', 'corey knoedler'],
    ['  𝘾𝙤𝙧𝙚𝙮 "Bearcat"   Knoedler ', 'corey knoedler'],
    ['José O’Neil–Smith Jr.', "josé o'neil-smith jr"], ['Driver 2', 'driver 2'],
    ['Corey K.', 'corey k'], [`Shaquille O'Neal`, "shaquille o'neal"], ['✨', ''],
  ]
  for (const [input, expected] of cases) assert.equal(normalizeDriverName(input), expected, input)
})

test('keeps independent identities and refuses ambiguous or incompatible IDs', async () => {
  const { db, binding } = fixture()
  db.exec(`INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (46,'Corey “Bearcat” Knoedler'),(47,'Corey Knoedler');
    INSERT INTO member_driver_names VALUES ('gt','88','Corey Knoedler','corey knoedler',NULL),
      ('indycar','88','Corey Knoedler','corey knoedler',NULL),('gt','89','Corey Knoedler','corey knoedler',NULL);`)
  assert.equal(await normalizeIndex(binding), 5)
  const results = await searchDrivers(binding, '#46 Corey Knoedler 🏆', true)
  assert.equal(results.length, 5)
  const gt = results.find((record) => record.league === 'gt' && record.driver_key === '88')
  assert.equal(automaticCandidate(results, gt), false)
  assert.equal(automaticCandidate(results.filter((record) => record.driver_key === '88'), gt), true)
  assert.equal(automaticCandidate(results.filter((record) => record.league !== 'cup'), gt), false)
  assert.deepEqual((await searchDrivers(binding, '88')).map((record) => record.league), ['gt', 'indycar'])
  assert.ok((await searchDrivers(binding, 'Corey Kn')).some((record) => record.league === 'cup'))
  assert.deepEqual(memberships([role], { cup: [role], gt: [role] }), ['cup', 'gt'])
  assert.deepEqual(memberships([], { cup: [role] }), [])
})

test('driver ownership and approval are atomic and racing data survives unlinking', async () => {
  const { db, binding } = fixture()
  db.exec(`INSERT INTO member_accounts(id,discord_id,username, verified_at,created_at) VALUES
    ('a','1','First',1,1),('b','2','Second',1,1);
    INSERT INTO member_claims (id,account_id,league,driver_key,name,explanation,dispute,status,created_at) VALUES
    ('one','a','gt','1','Driver','','0','pending',1),('two','b','indycar','1','Driver','','1','pending',1);`)
  await approveClaim(binding, 'reviewer', 'one')
  await assert.rejects(approveClaim(binding, 'reviewer', 'two'), /ownership_conflict/)
  assert.equal(db.prepare("SELECT status FROM member_claims WHERE id='one'").get().status, 'approved')
  assert.equal(db.prepare("SELECT status FROM member_claims WHERE id='two'").get().status, 'pending')
  assert.equal(db.prepare('SELECT count(*) AS count FROM member_audit').get().count, 1)
  db.exec("INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (1,'Driver'); DELETE FROM member_driver_links")
  assert.equal(db.prepare('SELECT count(*) AS count FROM cup_drivers').get().count, 1)
})

test('OAuth state, PKCE, membership lifecycle, sessions, CSRF and admin boundary', async (t) => {
  const { db, binding } = fixture()
  const env = { INDYCAR_DB: binding, GRR_DISCORD_CLIENT_SECRET: 'mock', GRR_DISCORD_GUILD_ID: guild, GRR_OAUTH_ENCRYPTION_KEY: random() }
  let mode = 'nonmember'
  let username = 'first'
  let challenge
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/token')) {
      assert.equal(options.body.get('redirect_uri'), memberOrigin + '/api/account/auth/callback')
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(options.body.get('code_verifier')))
      assert.equal(Buffer.from(bytes).toString('base64url'), challenge)
      return Response.json({ access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600 })
    }
    if (url.endsWith('/@me')) return Response.json({ id: discordId, username })
    assert.ok(url.endsWith('/' + guild + '/member'))
    if (mode === 'nonmember') return Response.json({ code: 10007 }, { status: 404 })
    if (mode === 'outage') return Response.json({ code: 10004 }, { status: 404 })
    if (mode === 'limited') return Response.json({ retry_after: 900 }, { status: 429, headers: { 'Retry-After': '900' } })
    return Response.json({ nick: 'Driver #46', roles: [role] })
  })
  const call = (path, init) => memberApi({ request: new Request(memberOrigin + '/api/account/' + path, init), env, params: { path: path.split('?')[0].split('/') } })
  const start = async () => {
    db.exec('DELETE FROM member_limits')
    const started = await call('auth/start')
    const authorize = new URL(started.headers.get('Location'))
    assert.equal(authorize.searchParams.get('scope'), 'identify guilds.members.read')
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256')
    challenge = authorize.searchParams.get('code_challenge')
    const cookie = started.headers.getSetCookie()[0].split(';')[0]
    return { cookie, path: 'auth/callback?' + new URLSearchParams({ state: authorize.searchParams.get('state'), code: 'test', next: 'https://example.org' }) }
  }
  const finish = ({ path, cookie }) => call(path, { headers: { Cookie: cookie } })
  assert.match((await call('auth/callback?state=invalid&code=test')).headers.get('Location'), /invalid_state/)
  let attempt = await start()
  assert.match((await finish(attempt)).headers.get('Location'), /membership_required/)
  assert.match((await finish(attempt)).headers.get('Location'), /invalid_state/)
  assert.equal(db.prepare('SELECT count(*) AS count FROM member_accounts').get().count, 0)
  mode = 'outage'
  assert.match((await finish(await start())).headers.get('Location'), /discord_unavailable/)
  mode = 'member'
  const success = await finish(await start())
  assert.equal(success.headers.get('Location'), '/my-grr')
  const sessionHeader = success.headers.getSetCookie()[1]
  assert.match(sessionHeader, /Secure; HttpOnly; SameSite=Lax/)
  const cookie = sessionHeader.split(';')[0]
  const session = await call('session', { headers: { Cookie: cookie } })
  assert.equal(session.status, 200)
  assert.deepEqual(await session.json(), { name: 'Driver #46', avatar: null, admin: false })
  assert.match(session.headers.get('Cache-Control'), /no-store/)
  assert.doesNotMatch(db.prepare('SELECT oauth_cipher FROM member_accounts').get().oauth_cipher, /mock-/)
  assert.equal((await call('sign-out', { method: 'POST', headers: { Origin: 'https://example.org', Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' })).status, 403)
  const adminRequest = new Request(adminOrigin + '/admin/api/accounts/session', { headers: { Cookie: cookie } })
  assert.equal((await adminApi({ request: adminRequest, env, params: { path: ['session'] } })).status, 401)
  const protection = await middleware({ request: new Request(adminOrigin + '/admin/api/gt'), env: { ...env, GRR_ADMIN_AUTH_MODE: 'discord' }, data: {}, next() { throw new Error('Unauthorized request reached admin API') } })
  assert.equal(protection.status, 401)
  username = 'renamed'
  const returning = await finish(await start())
  assert.equal(returning.headers.get('Location'), '/my-grr')
  assert.equal(db.prepare('SELECT count(*) AS count FROM member_accounts').get().count, 1)
  assert.equal(db.prepare('SELECT username FROM member_accounts').get().username, 'renamed')
  db.exec('UPDATE member_accounts SET next_sync=0')
  mode = 'limited'
  assert.equal((await call('session', { headers: { Cookie: cookie } })).status, 200)
  assert.ok(db.prepare('SELECT next_sync FROM member_accounts').get().next_sync >= now() + 899)
  assert.equal(db.prepare('SELECT membership FROM member_accounts').get().membership, 'member')
  db.exec('UPDATE member_accounts SET next_sync=0')
  mode = 'nonmember'
  assert.equal((await call('session', { headers: { Cookie: cookie } })).status, 403)
  assert.equal(db.prepare('SELECT count(*) AS count FROM member_sessions').get().count, 0)
  mode = 'member'
  const restored = await finish(await start())
  const restoredCookie = restored.headers.getSetCookie()[1].split(';')[0]
  db.exec('UPDATE member_sessions SET expires_at=0')
  assert.equal((await call('session', { headers: { Cookie: restoredCookie } })).status, 401)
  env.GRR_SUPER_ADMIN_DISCORD_ID = discordId
  assert.equal((await finish(await start())).headers.get('Location'), '/my-grr')
  assert.equal(db.prepare('SELECT permission FROM member_accounts').get().permission, 'super')
  assert.equal((await finish(await start())).headers.get('Location'), '/my-grr')
  assert.equal(db.prepare("SELECT count(*) AS count FROM member_audit WHERE action='bootstrap_super_admin'").get().count, 1)
})

test('manual and trusted automatic claims, admin authorization, denial and deletion', async () => {
  const { db, binding } = fixture()
  const env = { INDYCAR_DB: binding, GRR_TRUST_DISCORD_NICKNAMES: 'true',
    GRR_DISCORD_ROLE_MAPPINGS: JSON.stringify({ cup: [role] }) }
  const memberId = crypto.randomUUID()
  const superId = crypto.randomUUID()
  const adminToken = random()
  const memberToken = random()
  const insert = db.prepare(`INSERT INTO member_accounts (id,discord_id,username,nickname,roles,permission,verified_at,next_sync,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`)
  const time = now()
  insert.run(memberId, discordId, 'member', 'Preview Driver #46', JSON.stringify([role]), 'user', time, time + 300, time)
  insert.run(superId, guild, 'super', null, '[]', 'super', time, time + 300, time)
  const insertSession = db.prepare('INSERT INTO member_sessions VALUES (?,?,?,?,?)')
  insertSession.run(await hash(adminToken), superId, 'admin', time, time + 1000)
  insertSession.run(await hash(memberToken), memberId, 'admin', time, time + 1000)
  db.exec("INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (46,'Preview Driver'); INSERT INTO member_settings VALUES ('automatic_claims','true')")
  await normalizeIndex(binding)
  const driver = { league: 'cup', driver_key: '46', confirmed: true }
  const member = db.prepare('SELECT * FROM member_accounts WHERE id=?').get(memberId)
  const pending = await submitClaim(binding, { ...env, GRR_TRUST_DISCORD_NICKNAMES: 'false' }, member, driver)
  assert.equal(db.prepare('SELECT status FROM member_claims WHERE id=?').get(pending).status, 'pending')
  await assert.rejects(submitClaim(binding, env, member, driver), /claim_pending/)
  const admin = (body, token = adminToken) => adminApi({ request: new Request(adminOrigin + '/admin/api/accounts', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Origin: adminOrigin, Cookie: '__Host-grr-admin=' + token },
  }), env, params: {} })
  assert.equal((await admin({ action: 'deny', id: pending, reason: 'insufficient evidence' }, memberToken)).status, 403)
  assert.equal((await admin({ action: 'deny', id: pending })).status, 400)
  assert.equal((await admin({ action: 'deny', id: pending, reason: 'insufficient evidence' })).status, 200)
  const automated = await submitClaim(binding, env, member, driver)
  assert.equal(db.prepare('SELECT status FROM member_claims WHERE id=?').get(automated).status, 'approved')
  assert.equal((await admin({ action: 'unlink', subject: memberId, ...driver, reason: 'reviewed correction' })).status, 200)
  assert.equal(db.prepare('SELECT status FROM member_claims WHERE id=?').get(automated).status, 'revoked')
  assert.equal((await admin({ action: 'suspend', subject: memberId })).status, 200)
  assert.equal(db.prepare('SELECT count(*) AS count FROM member_sessions WHERE account_id=?').get(memberId).count, 0)
  assert.throws(() => db.prepare("UPDATE member_accounts SET permission='user' WHERE id=?").run(superId), /last operational super admin/)
  db.prepare('UPDATE member_accounts SET deletion_requested=? WHERE id=?').run(now(), memberId)
  assert.equal((await admin({ action: 'complete_deletion', subject: memberId })).status, 200)
  assert.equal(db.prepare('SELECT username FROM member_accounts WHERE id=?').get(memberId).username, 'Deleted account')
  assert.equal(db.prepare('SELECT display_name FROM cup_drivers WHERE srh_driver_id=46').get().display_name, 'Preview Driver')
})

test('staff may approve a driver claim, while Super Admin can grant staff permission', async () => {
  const { db, binding } = fixture()
  const env = { INDYCAR_DB: binding }
  const time = now()
  const account = db.prepare('INSERT INTO member_accounts(id,discord_id,username,permission,verified_at,next_sync,created_at) VALUES (?,?,?,?,?,?,?)')
  const memberId = crypto.randomUUID()
  const staffId = crypto.randomUUID()
  const superId = crypto.randomUUID()
  account.run(memberId, 'fixture-member', 'member', 'user', time, time + 300, time)
  account.run(staffId, 'fixture-staff', 'staff', 'admin', time, time + 300, time)
  account.run(superId, 'fixture-super', 'super', 'super', time, time + 300, time)
  const insertSession = db.prepare('INSERT INTO member_sessions VALUES (?,?,?,?,?)')
  const staffToken = random()
  const superToken = random()
  insertSession.run(await hash(staffToken), staffId, 'admin', time, time + 1000)
  insertSession.run(await hash(superToken), superId, 'admin', time, time + 1000)

  const claimId = crypto.randomUUID()
  db.prepare("INSERT INTO member_claims(id,account_id,league,driver_key,name,explanation,dispute,status,created_at) VALUES (?,?,'cup','901','Fixture Driver','',0,'pending',?)")
    .run(claimId, memberId, time)
  const manage = (token, body) => adminApi({
    request: new Request(adminOrigin + '/admin/api/accounts', {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Origin: adminOrigin, Cookie: '__Host-grr-admin=' + token },
    }),
    env, params: {},
  })

  assert.equal((await manage(staffToken, { action: 'approve', id: claimId })).status, 200)
  assert.equal(db.prepare('SELECT status FROM member_claims WHERE id=?').get(claimId).status, 'approved')
  assert.equal((await manage(staffToken, { action: 'permission', subject: memberId, permission: 'super' })).status, 403)
  assert.equal(db.prepare('SELECT permission FROM member_accounts WHERE id=?').get(memberId).permission, 'user')
  assert.equal((await manage(superToken, { action: 'permission', subject: memberId, permission: 'admin' })).status, 200)
  assert.equal(db.prepare('SELECT permission FROM member_accounts WHERE id=?').get(memberId).permission, 'admin')
})

test('the production admin host continues to use Access by default', async () => {
  let calls = 0
  const next = () => { calls++; return new Response('protected origin') }
  const go = (origin) => middleware({ request: new Request(origin + '/admin/api/gt'), env: {}, data: {}, next })
  const bare = await go(adminOrigin)
  assert.equal(bare.status, 200)
  assert.equal(bare.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(calls, 1)
  assert.equal((await go(memberOrigin)).status, 308)
  assert.equal((await go('https://release-check.example')).status, 404)
  assert.equal(calls, 1)
})
