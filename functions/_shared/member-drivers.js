import { AccountError, bind, now } from './member-security.js'

export const leagues = ['cup', 'gt', 'indycar', 'grrx-rally']
const roles = ['cup', 'gt', 'indycar', 'gt3-am', 'gt3-pro', 'gtp', 'grrx-rally']
export function normalizeDriverName(value) {
  return value.normalize('NFKC')
    .replace(/[“”„‟]/gu, '"')
    .replace(/[‘’ʼ]/gu, "'")
    .replace(/["][^"]*["]|\([^()]*\)|\[[^[\]]*\]/gu, ' ')
    .replace(/(^|\s)'[^']+'(?=\s|$)/gu, ' ')
    .replace(/(^|\s)#\s*\d{1,4}(?=\s|$)/gu, ' ')
    .replace(/[‐‑‒–—]/gu, '-')
    .replace(/[\p{Cf}\uFE0E\uFE0F]/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}'-]+/gu, ' ')
    .replace(/(^|\s)['-]+|['-]+(?=\s|$)/gu, '$1')
    .trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-US')
}

export function validateMappings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AccountError('invalid_mappings')
  for (const [league, ids] of Object.entries(value)) {
    if (!roles.includes(league) || !Array.isArray(ids) || ids.length > 30 || ids.some((id) => typeof id !== 'string' || !/^\d{17,20}$/.test(id))) {
      throw new AccountError('invalid_mappings')
    }
  }
  return value
}

export async function settings(db, env) {
  const rows = (await bind(db, "SELECT key,value FROM member_settings WHERE key IN ('role_mappings','automatic_claims')").all()).results
  const stored = Object.fromEntries(rows.map(({ key, value }) => [key, value]))
  let mappings = {}
  try { mappings = validateMappings(JSON.parse(stored.role_mappings ?? env.GRR_DISCORD_ROLE_MAPPINGS ?? '{}')) } catch { /* Disable unmatched roles. */ }
  return { mappings, automatic: stored.automatic_claims === 'true' && env.GRR_TRUST_DISCORD_NICKNAMES === 'true' }
}

export function memberships(roleIds, mappings) {
  const matched = roles.filter((league) => mappings[league]?.some((role) => roleIds.includes(role)))
  if (!matched.includes('gt') && matched.some((league) => ['gt3-am', 'gt3-pro', 'gtp'].includes(league))) {
    matched.splice(matched.includes('cup') ? 1 : 0, 0, 'gt')
  }
  return matched
}

export async function normalizeIndex(db, count = 50) {
  const rows = (await bind(db, 'SELECT rowid,name FROM member_driver_names WHERE normalized IS NULL LIMIT ?', count).all()).results
  if (rows.length) await db.batch(rows.map((row) =>
    bind(db, 'UPDATE member_driver_names SET normalized=? WHERE rowid=? AND normalized IS NULL', normalizeDriverName(row.name), row.rowid)))
  return rows.length
}

const distinct = (rows) => [...new Map(rows.map((row) => [row.league + ':' + row.driver_key, row])).values()]
export async function searchDrivers(db, input, exact = false) {
  const match = normalizeDriverName(input)
  if (!match || match.length > 100) return []
  if (exact) {
    const rows = await bind(db, `SELECT league,driver_key,name FROM member_driver_names
      WHERE normalized=? OR (normalized IS NULL AND name_key=?) LIMIT 100`, match, match).all()
    return distinct(rows.results)
  }
  const prefix = match.replace(/[\\%_]/g, '\\$&') + '%'
  if (/^\d{1,12}$/.test(match)) {
    const rows = await db.batch(leagues.map((league) =>
      bind(db, 'SELECT league,driver_key,name FROM member_driver_names WHERE league=? AND driver_key=? LIMIT 1', league, match)))
    return rows.flatMap((result) => result.results)
  }
  const rows = await db.batch([
    bind(db, "SELECT league,driver_key,name FROM member_driver_names WHERE name_key LIKE ? ESCAPE '\\' ORDER BY name_key LIMIT 35", prefix),
    bind(db, `SELECT league,driver_key,name FROM member_driver_names
      WHERE normalized>=? AND normalized<? ORDER BY normalized LIMIT 35`, match, match + '\u{10ffff}'),
  ])
  return distinct(rows.flatMap((result) => result.results)).slice(0, 25)
}

export function automaticCandidate(candidates, target) {
  if (candidates.length >= 100 || !candidates.some((row) => row.league === target.league && row.driver_key === target.driver_key)) return false
  const customerIds = new Set(candidates.filter((row) => row.league !== 'cup').map((row) => row.driver_key))
  // Cup's SimRacerHub IDs provide no proof that a same-name iRacing ID is the same person.
  const cup = candidates.filter((row) => row.league === 'cup')
  return cup.length === 0 ? customerIds.size === 1 : cup.length === 1 && customerIds.size === 0
}


export function driverMatchKey(account) {
  const name = account.nickname || account.display_name
  const key = name ? normalizeDriverName(name) : ''
  const parts = key.split(' ')
  return key.length <= 100 && parts.length >= 2 &&
    parts.every((part) => /^[\p{L}\p{M}'-]{2,}$/u.test(part)) ? key : ''
}

export async function linkMatchingDrivers(db, account) {
  const name = account.nickname || account.display_name
  const key = driverMatchKey(account)
  // Work through a bounded backlog before deciding whether a name is unique.
  const batchSize = 50
  for (let batch = 0; batch < 10; batch++) {
    if (await normalizeIndex(db, batchSize) < batchSize) break
  }
  const indexing = await bind(db, 'SELECT 1 FROM member_driver_names WHERE normalized IS NULL LIMIT 1').first()
  const matches = key && !indexing ? await searchDrivers(db, name, true) : []
  const sharedCustomerRecords = (await bind(db, `SELECT n.league,n.driver_key,min(n.name) AS name
    FROM member_driver_links l JOIN member_driver_names n ON n.driver_key=l.driver_key
    WHERE l.account_id=? AND l.league IN ('gt','indycar') AND n.league IN ('gt','indycar')
      AND n.league<>l.league GROUP BY n.league,n.driver_key`, account.id).all()).results
  const cupAliasEvidence = `SELECT 1 FROM member_driver_links l
    JOIN member_driver_names alias ON alias.driver_key=l.driver_key AND alias.league IN ('gt','indycar')
    WHERE l.account_id=? AND l.league IN ('gt','indycar') AND alias.normalized=cup.normalized
    AND NOT EXISTS (SELECT 1 FROM member_driver_names other WHERE other.normalized=alias.normalized
      AND ((other.league='cup' AND other.driver_key<>cup.driver_key)
        OR (other.league IN ('gt','indycar') AND other.driver_key<>l.driver_key)))`
  const cupAliasRecords = indexing ? [] : (await bind(db, `SELECT cup.league,cup.driver_key,min(cup.name) AS name
    FROM member_driver_names cup WHERE cup.league='cup' AND EXISTS (${cupAliasEvidence})
    AND NOT EXISTS (SELECT 1 FROM member_driver_names WHERE normalized IS NULL)
    GROUP BY cup.driver_key LIMIT 2`, account.id).all()).results
  const verifiedCup = await bind(db, `SELECT 'cup' AS league,d.cup_driver_key AS driver_key,d.display_name AS name
    FROM verified_iracing_drivers d
    JOIN member_driver_links l ON l.driver_key=CAST(d.customer_id AS TEXT)
    WHERE l.account_id=? AND l.league IN ('gt','indycar') AND d.cup_driver_key IS NOT NULL
      AND EXISTS (SELECT 1 FROM member_driver_names WHERE league='cup' AND driver_key=d.cup_driver_key)
    LIMIT 1`, account.id).first()
  const verifiedCustomers = (await bind(db, `SELECT DISTINCT n.league,n.driver_key,v.display_name AS name
    FROM member_driver_links l JOIN verified_iracing_drivers v ON v.cup_driver_key=l.driver_key
    JOIN member_driver_names n ON n.driver_key=CAST(v.customer_id AS TEXT) AND n.league IN ('gt','indycar')
    WHERE l.league='cup' AND l.account_id=?`, account.id).all()).results
  const customerIds = new Set(matches.filter((record) => record.league !== 'cup').map((record) => record.driver_key))
  for (const league of leagues) {
    const candidates = matches.filter((record) => record.league === league)
    const shared = sharedCustomerRecords.find((record) => record.league === league)
    const mappedCup = league === 'cup' ? verifiedCup : null
    const mappedCustomer = verifiedCustomers.find((record) => record.league === league)
    const cupAlias = league === 'cup' && cupAliasRecords.length === 1 &&
      candidates.every((candidate) => candidate.driver_key === cupAliasRecords[0].driver_key) ? cupAliasRecords[0] : undefined
    if (!shared && !mappedCup && !mappedCustomer && !cupAlias && (candidates.length !== 1 || matches.length >= 100 || (league !== 'cup' && customerIds.size > 1))) continue
    const driver = shared ?? mappedCup ?? mappedCustomer ?? cupAlias ?? candidates[0]
    const matchBasis = shared ? 1 : mappedCup ? 3 : mappedCustomer ? 4 : cupAlias ? 2 : 0
    const time = now()
    await db.batch([
      bind(db, `INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at)
        SELECT ?,?,a.id,?,? FROM member_accounts a
        WHERE a.id=? AND a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
        AND ((?=1 AND EXISTS (SELECT 1 FROM member_driver_links
          WHERE account_id=a.id AND league IN ('gt','indycar') AND league<>? AND driver_key=?)
          AND EXISTS (SELECT 1 FROM member_driver_names WHERE league=? AND driver_key=?))
          OR (?=2 AND NOT EXISTS (SELECT 1 FROM member_driver_names WHERE normalized IS NULL)
          AND ?=(SELECT CASE WHEN count(DISTINCT cup.driver_key)=1 THEN min(cup.driver_key) END
            FROM member_driver_names cup WHERE cup.league='cup' AND EXISTS (${cupAliasEvidence})))
          OR (?=3 AND EXISTS (
            SELECT 1 FROM verified_iracing_drivers d JOIN member_driver_links l
              ON l.driver_key=CAST(d.customer_id AS TEXT) AND l.league IN ('gt','indycar')
            JOIN member_driver_names n ON n.league='cup' AND n.driver_key=d.cup_driver_key
            WHERE l.account_id=a.id AND d.cup_driver_key=?))
          OR (?=4 AND EXISTS (
            SELECT 1 FROM verified_iracing_drivers d JOIN member_driver_links l ON l.league='cup' AND l.driver_key=d.cup_driver_key
            JOIN member_driver_names n ON n.league=? AND n.driver_key=CAST(d.customer_id AS TEXT)
            WHERE l.account_id=a.id AND n.driver_key=?))
          OR (?=0 AND coalesce(nullif(a.nickname,''),a.display_name)=?
          AND EXISTS (SELECT 1 FROM member_driver_names WHERE league=? AND driver_key=? AND normalized=?)
          AND NOT EXISTS (SELECT 1 FROM member_driver_names WHERE normalized IS NULL OR (league=? AND normalized=? AND driver_key<>?))))
        AND NOT EXISTS (SELECT 1 FROM member_claims WHERE account_id=a.id AND league=?
          AND (status='pending' AND (driver_key<>? OR dispute=1) OR driver_key=? AND status IN ('denied','withdrawn','revoked')))
        AND NOT EXISTS (SELECT 1 FROM member_driver_links l WHERE
          (l.league=? AND (l.driver_key=? OR l.account_id=a.id))
          OR (?<>'cup' AND l.league<>'cup' AND (l.driver_key=? AND l.account_id<>a.id OR l.account_id=a.id AND l.driver_key<>?)))
        AND NOT EXISTS (SELECT 1 FROM verified_iracing_drivers v JOIN member_driver_links l ON l.account_id<>a.id
          WHERE (?='cup' AND v.cup_driver_key=? AND l.league IN ('gt','indycar') AND l.driver_key=CAST(v.customer_id AS TEXT))
            OR (?<>'cup' AND CAST(v.customer_id AS TEXT)=? AND l.league='cup' AND l.driver_key=v.cup_driver_key))
        ON CONFLICT DO NOTHING`,
        league, driver.driver_key, driver.name, time, account.id,
        matchBasis, league, driver.driver_key, league, driver.driver_key,
        matchBasis, driver.driver_key, account.id,
        matchBasis, driver.driver_key,
        matchBasis, league, driver.driver_key,
        matchBasis, name, league, driver.driver_key, key,
        league, key, driver.driver_key, league, driver.driver_key, driver.driver_key,
        league, driver.driver_key, league, driver.driver_key, driver.driver_key,
        league, driver.driver_key, league, driver.driver_key),
      bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at)
        SELECT ?,?,'driver_auto_linked',json_object('league',?,'key',?,'discord_name',?),? WHERE changes()=1`,
        account.id, account.id, league, driver.driver_key, name, time),
      bind(db, `UPDATE member_claims SET status='approved',reviewed_at=?
        WHERE changes()=1 AND account_id=? AND league=? AND driver_key=? AND status='pending'`,
        time, account.id, league, driver.driver_key),
    ])
  }
  if (sharedCustomerRecords.length || verifiedCup || verifiedCustomers.length || cupAliasRecords.length === 1 || matches.length) return 'matched'
  return !key ? 'name_required' : indexing ? 'indexing' : 'no_match'
}

export async function driverRecord(db, league, key) {
  if (!leagues.includes(league) || typeof key !== 'string' || !/^\d{1,12}$/.test(key)) throw new AccountError('invalid_driver')
  const driver = await bind(db, 'SELECT league,driver_key,name FROM member_driver_names WHERE league=? AND driver_key=? LIMIT 1', league, key).first()
  if (!driver) throw new AccountError('invalid_driver', 404)
  return driver
}

export async function submitClaim(db, env, account, data) {
  const driver = await driverRecord(db, data.league, data.driver_key)
  if (data.explanation != null && (typeof data.explanation !== 'string' || data.explanation.length > 500)) throw new AccountError('invalid_explanation')
  const id = crypto.randomUUID()
  const existing = await bind(db, `SELECT account_id FROM member_driver_links WHERE (league=? AND driver_key=?)
    OR (league IN ('gt','indycar','grrx-rally') AND ? IN ('gt','indycar','grrx-rally') AND driver_key=?) LIMIT 1`,
    driver.league, driver.driver_key, driver.league, driver.driver_key).first()
  const dispute = Number(Boolean(existing && existing.account_id !== account.id))
  const [inserted] = await db.batch([
    bind(db, `INSERT INTO member_claims(id,account_id,league,driver_key,name,explanation,dispute,status,created_at)
      SELECT ?,id,?,?,?,?,?,'pending',? FROM member_accounts WHERE id=? AND status='active'
        AND membership='member' AND deletion_requested IS NULL ON CONFLICT DO NOTHING`,
      id, driver.league, driver.driver_key, driver.name, data.explanation?.trim() ?? '', dispute, now(), account.id),
    bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at)
      SELECT ?,?,'claim_submitted',json_object('id',?,'league',?,'key',?,'dispute',?),? WHERE changes()=1`,
      account.id, account.id, id, driver.league, driver.driver_key, dispute, now()),
  ])
  const pending = inserted.meta.changes
  if (!pending) throw new AccountError('claim_pending', 409)
  const config = await settings(db, env)
  const nicknameParts = account.nickname ? normalizeDriverName(account.nickname).split(' ') : []
  if (data.confirmed === true && !dispute && config.automatic && account.nickname &&
      memberships(JSON.parse(account.roles), config.mappings).includes(driver.league) &&
      nicknameParts.length > 1 && nicknameParts.every((part) => part.length > 1) &&
      !await bind(db, 'SELECT 1 FROM member_driver_names WHERE normalized IS NULL LIMIT 1').first()) {
    const candidates = await searchDrivers(db, account.nickname, true)
    if (automaticCandidate(candidates, driver)) {
      try { await approveClaim(db, account.id, id, account) } catch (error) {
        if (!(error instanceof AccountError) || !['ownership_conflict', 'claim_unavailable'].includes(error.message)) throw error
      }
    }
  }
  return id
}

export async function approveClaim(db, actor, id, verifiedSnapshot = null) {
  const time = now()
  const automatic = Boolean(verifiedSnapshot)
  const nicknameKey = automatic ? normalizeDriverName(verifiedSnapshot.nickname) : ''
  try {
    const result = await db.batch([
      bind(db, `INSERT INTO member_driver_links(league,driver_key,account_id,name,linked_at)
        SELECT c.league,c.driver_key,c.account_id,c.name,? FROM member_claims c JOIN member_accounts a ON a.id=c.account_id
        WHERE c.id=? AND c.status='pending' AND a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
        AND (?=0 OR (a.nickname=? AND a.roles=? AND a.verified_at=? AND
          EXISTS (SELECT 1 FROM member_settings WHERE key='automatic_claims' AND value='true') AND
          NOT EXISTS (SELECT 1 FROM member_driver_names WHERE normalized IS NULL) AND
          NOT EXISTS (SELECT 1 FROM member_driver_names n WHERE n.normalized=? AND
            NOT ((n.league=c.league AND n.driver_key=c.driver_key) OR
                 (n.league<>'cup' AND c.league<>'cup' AND n.driver_key=c.driver_key)))))`,
        time, id, Number(automatic), verifiedSnapshot?.nickname ?? null, verifiedSnapshot?.roles ?? null,
        verifiedSnapshot?.verified_at ?? null, nicknameKey),
      bind(db, `INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at)
        SELECT ?,account_id,?,json_object('id',id,'league',league,'key',driver_key),? FROM member_claims
        WHERE id=? AND changes()=1`, actor, automatic ? 'claim_auto_approved' : 'claim_approved', time, id),
      bind(db, "UPDATE member_claims SET status='approved',reviewed_at=? WHERE id=? AND changes()=1", time, id),
    ])
    if (!result[0].meta.changes) throw new AccountError('claim_unavailable', 409)
  } catch (error) {
    if (/constraint|driver ownership/i.test(String(error))) throw new AccountError('ownership_conflict', 409)
    throw error
  }
}
export function publicDriverAvatar(discordId, avatar) {
  if (!/^\d{17,20}$/.test(discordId ?? '') || !/^(?:a_)?[a-f0-9]{32}$/i.test(avatar ?? '')) return null
  return 'https://cdn.discordapp.com/avatars/' + discordId + '/' + avatar + '.png?size=128'
}
