import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { onRequest as memberApi } from '../functions/api/account/[[path]].js'
import { onRequestGet as publicDriverProfile } from '../functions/api/driver-profile.js'
import { onRequest as adminApi } from '../functions/admin/api/accounts/[[path]].js'
import { onRequest as middleware } from '../functions/_middleware.js'
import { approveClaim, automaticCandidate, linkMatchingDrivers, memberships, normalizeDriverName, normalizeIndex, searchDrivers, submitClaim } from '../functions/_shared/member-drivers.js'
import { hash, now, random } from '../functions/_shared/member-security.js'
import { placeIdBucket, placeSearchBucket } from '../functions/_shared/geonames-index.js'

const dir = new URL('../migrations/', import.meta.url)
const memberOrigin = 'https://www.grassrootsracing.org'
const adminOrigin = 'https://grassrootsracing.org'
const guild = '123456789012345678'
const discordId = '456789012345678901'
const role = '123456789012345679'

function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=OFF')
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql') && name < '0029').sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'))
  db.exec('PRAGMA foreign_keys=ON')
  db.exec(readFileSync(new URL('0029_member_accounts.sql', dir), 'utf8'))
  db.exec(readFileSync(new URL('0030_verified_driver_identities.sql', dir), 'utf8'))
  db.exec(readFileSync(new URL('0031_member_racing_profiles.sql', dir), 'utf8'))
  db.exec(readFileSync(new URL('0035_wrapped.sql', dir), 'utf8'))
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

test('racing profiles verify hometown IDs and publish only selected fields', async () => {
  const { db, binding } = fixture()
  const match = [4250542, 'Springfield', 'Illinois', 'US']
  const env = { INDYCAR_DB: binding, ASSETS: { fetch: async (url) => {
    if (url.pathname === '/assets/geonames/search/' + placeSearchBucket('springfield') + '.json') {
      return Response.json([[...match, 114394, ['springfield']], [2, 'Springfield', 'Ontario', 'CA', 200, ['springfield']]])
    }
    const idPath = '/assets/geonames/id/' + placeIdBucket(match[0]) + '.json'
    return Response.json(url.pathname === idPath ? [match] : [])
  } } }
  const time = now()
  db.prepare('INSERT INTO member_accounts(id,discord_id,username,verified_at,next_sync,created_at) VALUES (?,?,?,?,?,?)')
    .run('profile', '123456789012345679', 'driver', time, time + 300, time)
  db.prepare('INSERT INTO member_sessions VALUES (?,?,?,?,?)').run(await hash('fixture-token'), 'profile', 'member', time, time + 600)
  db.exec(`INSERT INTO member_driver_names VALUES ('cup','123','Profile Testdriver','profile testdriver',NULL);
    INSERT INTO member_driver_links VALUES ('cup','123','profile','Profile Testdriver',1);`)
  const post = (path, body, origin = memberOrigin) => memberApi({
    request: new Request(memberOrigin + '/api/account/' + path, {
      method: 'POST', headers: { Origin: origin, Cookie: '__Host-grr-member=fixture-token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), env, params: { path: [path] },
  })
  const readPublic = async () => (await publicDriverProfile({
    request: new Request(memberOrigin + '/api/driver-profile?name=Profile+Testdriver'), env,
  })).json()
  const search = await post('hometowns', { name: 'Springfield', countryCode: 'US' })
  const place = { id: match[0], city: match[1], region: match[2], countryCode: match[3] }
  assert.deepEqual(await search.json(), { places: [place] })
  const input = { hometownId: 999, countryCode: 'CA', showHometown: false, showFlag: true, city: 'Made up' }
  assert.equal((await post('racing-profile', input, 'https://example.com')).status, 403)
  assert.equal((await post('racing-profile', input)).status, 400)
  db.exec('DELETE FROM member_limits')
  const saved = await post('racing-profile', { ...input, hometownId: place.id })
  assert.deepEqual(await saved.json(), { racingProfile: { hometown: place, countryCode: 'CA', showHometown: false, showFlag: true } })
  assert.deepEqual((await readPublic()).racingProfile, { hometown: null, countryCode: 'CA' })
  db.exec('DELETE FROM member_limits')
  assert.equal((await post('racing-profile', { ...input, hometownId: place.id, showHometown: true, showFlag: false })).status, 200)
  assert.deepEqual((await readPublic()).racingProfile, { hometown: { city: 'Springfield', region: 'Illinois', countryCode: 'US' }, countryCode: null })
  assert.equal((await post('delete', { confirm: true })).status, 200)
  assert.equal(db.prepare('SELECT racing_profile FROM member_accounts WHERE id=?').get('profile').racing_profile, null)
  assert.equal((await readPublic()).racingProfile, null)
})

test('permission renewal returns to the selected account and preserves the Super Admin check', async (t) => {
  const { db, binding } = fixture()
  const env = {
    INDYCAR_DB: binding, GRR_DISCORD_CLIENT_SECRET: 'mock', GRR_DISCORD_GUILD_ID: guild,
    GRR_OAUTH_ENCRYPTION_KEY: random(), GRR_SUPER_ADMIN_DISCORD_ID: discordId,
  }
  const subject = crypto.randomUUID()
  db.prepare('INSERT INTO member_accounts(id,discord_id,username,verified_at,created_at) VALUES (?,?,?,?,?)')
    .run(subject, '123456789012345678', 'target', now(), now())
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600 })
    if (url.endsWith('/@me')) return Response.json({ id: discordId, username: 'super-admin' })
    return Response.json({ roles: [role] })
  })
  const auth = (action, query, headers) => memberApi({
    request: new Request(memberOrigin + '/api/account/auth/' + action + '?' + query, { headers }),
    env, params: { path: ['auth', action] },
  })
  const started = await auth('start', new URLSearchParams({ return: 'accounts', subject, next: 'https://example.com' }))
  const cookies = started.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ')
  const state = new URL(started.headers.get('Location')).searchParams.get('state')
  const finished = await auth('callback', new URLSearchParams({ state, code: 'mock' }), { Cookie: cookies })
  assert.equal(finished.headers.get('Location'), '/admin/accounts?subject=' + subject)
  assert.match(finished.headers.getSetCookie()[2], /Max-Age=0/)
  const actor = db.prepare('SELECT id,permission FROM member_accounts WHERE discord_id=?').get(discordId)
  const admin = (sessionAt, path, body) => adminApi({
    request: new Request(memberOrigin + '/admin/api/accounts' + path, body ? {
      method: 'POST', headers: { Origin: memberOrigin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : undefined),
    env, params: { path: path === '/session' ? ['session'] : [] },
    data: { memberAdmin: { ...actor, session_at: sessionAt } },
  })
  const update = { action: 'permission', subject, permission: 'admin' }
  const stale = now() - 3700
  assert.equal((await (await admin(stale, '/session')).json()).permissionFreshFor, 0)
  assert.equal((await admin(stale, '', update)).status, 403)
  const selected = await (await admin(now(), '?q=not-in-directory&subject=' + subject)).json()
  assert.equal(selected.selected.id, subject)
  assert.equal(selected.accounts.length, 0)
  assert.equal((await admin(now(), '', update)).status, 200)
  assert.equal(db.prepare('SELECT permission FROM member_accounts WHERE id=?').get(subject).permission, 'admin')
})

test('member directory searches linked drivers, combines filters, and paginates independently of claims', async () => {
  const { db, binding } = fixture()
  const insert = db.prepare(`INSERT INTO member_accounts(id,discord_id,username,nickname,permission,membership,verified_at,created_at)
    VALUES (?,?,?,?,?,?,1,?)`)
  for (let index = 1; index <= 12; index++) {
    insert.run(String(index), String(10000 + index), 'user' + index, 'Driver ' + index,
      index === 12 ? 'admin' : 'user', index === 12 ? 'former' : 'member', index)
  }
  db.exec(`INSERT INTO member_driver_links VALUES ('gt','492142','12','Nathan Palmer',1);
    INSERT INTO member_claims(id,account_id,league,driver_key,name,explanation,status,dispute,created_at)
      VALUES ('claim','1','cup','101','Sample Driver','','pending',0,1);`)
  const get = async (query) => {
    const response = await adminApi({
      request: new Request(adminOrigin + '/admin/api/accounts?' + query),
      env: { INDYCAR_DB: binding }, params: {}, data: { memberAdmin: { id: '12', permission: 'admin' } },
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const secondPage = await get('sort=newest&limit=10&offset=10&claimOffset=0')
  assert.equal(secondPage.accountTotal, 12)
  assert.deepEqual(secondPage.accounts.map(({ id }) => id), ['2', '1'])
  assert.equal(secondPage.claims.length, 1)
  assert.equal((await get('q=Palmer3&permission=admin&membership=former')).accounts[0].id, '12')
  assert.equal((await get('q=492142&status=active')).accountTotal, 1)
  assert.equal((await get('q=10012')).accounts[0].id, '12')
  assert.equal((await get('q=%25')).accountTotal, 0)
  assert.equal((await get('q=Palmer3&permission=user')).accountTotal, 0)
})

test('uses verified IDs for the Cup crosswalk and canonical GT roster name', async () => {
  const { db, binding } = fixture()
  db.exec(`INSERT INTO member_accounts(id,discord_id,username,nickname,verified_at,created_at)
    VALUES ('a','1','member','Unrelated Discord Name',1,1);
    INSERT INTO member_driver_links VALUES ('gt','492142','a','Nathan Palmer',1);
    INSERT INTO member_driver_names VALUES ('cup','82944','Legacy Cup Name','legacy cup name',NULL);
    INSERT INTO gt_seasons(id,name) VALUES ('name-test','GT Name Test');
    INSERT INTO gt_driver_assignments(season_id,customer_id,driver_name,class_key)
      VALUES ('name-test',492142,'Nathan Palmer','gtp'),('name-test',999999,'Nathan Palmer','gtp');`)
  await linkMatchingDrivers(binding, { id: 'a', nickname: 'Unrelated Discord Name' })
  const links = db.prepare("SELECT league,driver_key,name FROM member_display_driver_links ORDER BY league").all()
  assert.deepEqual(links.map(({ league, driver_key, name }) => [league, driver_key, name]), [
    ['cup', '82944', 'Nathan Palmer3'], ['gt', '492142', 'Nathan Palmer3'],
  ])
  assert.equal(db.prepare("SELECT driver_name FROM gt_display_assignments WHERE customer_id=492142").get()?.driver_name, 'Nathan Palmer3')
  assert.equal(db.prepare("SELECT driver_name FROM gt_driver_assignments WHERE customer_id=492142").get()?.driver_name, 'Nathan Palmer')
  assert.equal(db.prepare("SELECT driver_name FROM gt_display_assignments WHERE customer_id=999999").get()?.driver_name, 'Nathan Palmer')
})

test('links the other iRacing series by customer ID when its name has a suffix', async () => {
  const { db, binding } = fixture()
  db.exec(`INSERT INTO member_accounts(id,discord_id,username,nickname,verified_at,created_at)
    VALUES ('a','1','member','Sample Driver3',1,1);
    INSERT INTO member_driver_links VALUES ('gt','123','a','Sample Driver',1);
    INSERT INTO member_driver_names VALUES
      ('indycar','123','Sample Driver3','sample driver3',NULL),
      ('indycar','456','Sample Driver','sample driver',NULL),
      ('cup','123','Different Driver','different driver',NULL);`)
  const account = { id: 'a', nickname: 'Sample Driver3' }
  assert.equal(await linkMatchingDrivers(binding, account), 'matched')
  await linkMatchingDrivers(binding, account)
  const links = db.prepare("SELECT league || ':' || driver_key AS record FROM member_driver_links ORDER BY league").all()
  assert.deepEqual(links.map(({ record }) => record), ['gt:123', 'indycar:123'])
  assert.equal(db.prepare("SELECT count(*) AS count FROM member_audit WHERE action='driver_auto_linked'").get().count, 1)
})

test('links a unique Cup record through an indexed iRacing alias and skips ambiguous aliases', async () => {
  const { db, binding } = fixture()
  db.exec(`INSERT INTO member_accounts(id,discord_id,username,nickname,verified_at,created_at)
    VALUES ('a','1','member','Sample Driver',1,1);
    INSERT INTO member_driver_links VALUES ('gt','123','a','Sample Driver',1);
    INSERT INTO member_driver_names VALUES
      ('gt','123','Sample Driver','sample driver',NULL),
      ('gt','123','Sample Driver3','sample driver3',NULL),
      ('indycar','123','Sample Driver3','sample driver3',NULL),
      ('cup','829','Sample Driver3','sample driver3',NULL),
      ('cup','830','Sample Driver3','sample driver3',NULL);`)
  const account = { id: 'a', nickname: 'Sample Driver' }
  await linkMatchingDrivers(binding, account)
  assert.equal(db.prepare("SELECT count(*) AS count FROM member_driver_links WHERE league='cup'").get().count, 0)
  db.exec("DELETE FROM member_driver_names WHERE league='cup' AND driver_key='830'")
  await linkMatchingDrivers(binding, account)
  await linkMatchingDrivers(binding, account)
  const links = db.prepare("SELECT league || ':' || driver_key AS record FROM member_driver_links ORDER BY league").all()
  assert.deepEqual(links.map(({ record }) => record), ['cup:829', 'gt:123', 'indycar:123'])
})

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

function authenticatedAdmin(context) {
  const data = {}
  return middleware({ ...context, data, next: () => adminApi({ ...context, data }) })
}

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
  const start = async (query = '') => {
    db.exec('DELETE FROM member_limits')
    const started = await call('auth/start' + query)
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
  db.exec("INSERT INTO wrapped_editions(year,state,config) VALUES (2026,'live','{}')")
  const success = await finish(await start('?wrapped=2026&next=https://example.org'))
  assert.equal(success.headers.get('Location'), '/wrapped')
  assert.equal(db.prepare("SELECT count(*) AS count FROM wrapped_events WHERE year=2026 AND action='registration'").get().count, 1)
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
  const protection = await middleware({ request: new Request(memberOrigin + '/admin/api/gt'), env, data: {}, next() { throw new Error('Unauthorized request reached admin API') } })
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
  insertSession.run(await hash(adminToken), superId, 'member', time, time + 1000)
  insertSession.run(await hash(memberToken), memberId, 'member', time, time + 1000)
  db.exec("INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (46,'Preview Driver'); INSERT INTO member_settings VALUES ('automatic_claims','true')")
  await normalizeIndex(binding)
  const driver = { league: 'cup', driver_key: '46', confirmed: true }
  const member = db.prepare('SELECT * FROM member_accounts WHERE id=?').get(memberId)
  const pending = await submitClaim(binding, { ...env, GRR_TRUST_DISCORD_NICKNAMES: 'false' }, member, driver)
  assert.equal(db.prepare('SELECT status FROM member_claims WHERE id=?').get(pending).status, 'pending')
  await assert.rejects(submitClaim(binding, env, member, driver), /claim_pending/)
  const admin = (body, token = adminToken) => authenticatedAdmin({ request: new Request(memberOrigin + '/admin/api/accounts', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Origin: memberOrigin, Cookie: '__Host-grr-member=' + token },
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
  insertSession.run(await hash(staffToken), staffId, 'member', time, time + 1000)
  insertSession.run(await hash(superToken), superId, 'member', time, time + 1000)

  const claimId = crypto.randomUUID()
  db.prepare("INSERT INTO member_claims(id,account_id,league,driver_key,name,explanation,dispute,status,created_at) VALUES (?,?,'cup','901','Fixture Driver','',0,'pending',?)")
    .run(claimId, memberId, time)
  const manage = (token, body) => authenticatedAdmin({
    request: new Request(memberOrigin + '/admin/api/accounts', {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Origin: memberOrigin, Cookie: '__Host-grr-member=' + token },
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

test('production admin redirects the legacy host and requires a My GRR session on www', async () => {
  let calls = 0
  const next = () => { calls++; return new Response('protected origin') }
  const { binding } = fixture()
  const go = (origin) => middleware({ request: new Request(origin + '/admin/api/gt'), env: { INDYCAR_DB: binding }, data: {}, next })
  const bare = await go(adminOrigin)
  assert.equal(bare.status, 308)
  assert.equal(bare.headers.get('Location'), memberOrigin + '/admin/api/gt')
  const canonical = await go(memberOrigin)
  assert.equal(canonical.status, 401)
  assert.match(canonical.headers.get('Cache-Control'), /no-store/)
  assert.equal((await go('https://release-check.example')).status, 404)
  assert.equal(calls, 0)
})

test('verified Cup and iRacing records resolve through either alias and share one claim owner', async () => {
  const { db, binding } = fixture()
  db.exec("INSERT INTO cup_drivers(srh_driver_id,display_name) VALUES (115827,'Giancarlo Schliemann')")
  db.exec(`INSERT INTO member_driver_names(league,driver_key,name,name_key,normalized) VALUES
    ('gt','631896','Giancarlo Moneti Schliemann','giancarlo moneti schliemann','giancarlo moneti schliemann'),
    ('indycar','631896','Giancarlo Moneti Schliemann','giancarlo moneti schliemann','giancarlo moneti schliemann')`)
  db.exec(readFileSync(new URL('0036_verified_cup_crosswalk.sql', dir), 'utf8'))
  const profile = async (name) => (await publicDriverProfile({
    request: new Request(memberOrigin + '/api/driver-profile?' + new URLSearchParams({ name })), env: { INDYCAR_DB: binding },
  })).json()
  for (const name of ['Giancarlo Schliemann','Giancarlo Moneti Schliemann']) {
    const data = await profile(name)
    assert.equal(data.claimed, false)
    assert.equal(data.name, 'Giancarlo Moneti Schliemann')
    assert.deepEqual(data.records.map((record) => record.league).sort(), ['cup','gt','indycar'])
  }
  db.exec(`INSERT INTO member_accounts(id,discord_id,username,verified_at,created_at) VALUES
      ('owner','12345678901234567','owner',0,0),('other','12345678901234568','other',0,0);
    INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at)
      VALUES ('cup','115827','owner','Giancarlo Schliemann',0);`)
  assert.throws(() => db.exec(`INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at)
    VALUES ('gt','631896','other','Other',0)`), /driver ownership conflict/)
  await linkMatchingDrivers(binding, db.prepare("SELECT * FROM member_accounts WHERE id='owner'").get())
  assert.deepEqual(db.prepare("SELECT league FROM member_driver_links WHERE account_id='owner' ORDER BY league").all().map((row) => row.league),
    ['cup','gt','indycar'])
  assert.equal((await profile('Giancarlo Schliemann')).claimed, true)
  db.close()
})
