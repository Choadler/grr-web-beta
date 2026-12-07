import { AccountError, bind, json } from './member-security.js'

export const categories = ['performance', 'rankings', 'rivals', 'history']
export const themeNames = ['grid', 'night', 'track']
export const yearPattern = /^20\d{2}$/
const datePattern = /^20\d{2}-\d{2}-\d{2}$/
const validDate = (value) => typeof value === 'string' && datePattern.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export const published = "e.state IN ('live','archived') AND e.published IS NOT NULL"
export const verifiedCupAlias = (owner) => `(s.cup_alias IS NULL OR EXISTS (
  SELECT 1 FROM member_driver_links cup WHERE cup.account_id=${owner} AND cup.league='cup' AND cup.driver_key=s.cup_alias)
  OR (EXISTS (SELECT 1 FROM verified_iracing_drivers v WHERE v.cup_driver_key=s.cup_alias AND 'ir:'||v.customer_id=s.driver)
    AND NOT EXISTS (SELECT 1 FROM member_driver_links cup WHERE cup.league='cup' AND cup.driver_key=s.cup_alias AND cup.account_id<>${owner})))`
export const publicOwner = `u.visible=1 AND a.status='active' AND a.membership='member' AND a.deletion_requested IS NULL
  AND EXISTS (SELECT 1 FROM member_driver_links l WHERE l.account_id=u.account AND
    (CASE WHEN l.league='cup' THEN 'cup:' ELSE 'ir:' END)||l.driver_key=u.driver)
  AND ${verifiedCupAlias('u.account')}`
export const snapshotPayload = (row) => ({ ...JSON.parse(row.snapshot), year: row.year, config: JSON.parse(row.config) })
export const fail = (message, status) => { throw new AccountError(message, status) }
export const wrappedError = (error) => {
  if (error instanceof AccountError) return json({ error: error.message }, error.status)
  console.error('GRR Wrapped request failed', error)
  return json({ error: 'Wrapped is temporarily unavailable.' }, 503)
}
export function settings(input) {
  const { start, cutoff, release, campaignEnd, headline, description, theme, minimum, rivalMinimum, personalityMinimum, enabled } = input
  if (!validDate(start) || !validDate(cutoff) || start > cutoff || (Date.parse(cutoff) - Date.parse(start)) / 86400000 > 366) {
    fail('Choose a valid reporting period of up to 367 inclusive days.')
  }
  if ((release && !validDate(release)) || (campaignEnd && !validDate(campaignEnd)) ||
      (release && campaignEnd && release > campaignEnd)) fail('Choose valid campaign dates.')
  if (typeof headline !== 'string' || headline.length > 100 || typeof description !== 'string' || description.length > 320 ||
      !themeNames.includes(theme) || !Array.isArray(enabled) || enabled.some((item) => !categories.includes(item)) ||
      ![minimum, rivalMinimum, personalityMinimum].every((value) => Number.isInteger(value) && value > 0 && value <= 100) ||
      rivalMinimum < 5 || personalityMinimum < 5) fail('Check the edition settings and participation thresholds.')
  return { start, cutoff, release: release || '', campaignEnd: campaignEnd || '', headline, description, theme, minimum,
    rivalMinimum, personalityMinimum, categories: categories.filter((name) => enabled.includes(name)) }
}

export async function publicRecap(db, year, slug) {
  if (!yearPattern.test(String(year)) || !/^[\da-f-]{36}$/.test(slug)) return null
  return bind(db, `SELECT e.year,v.config,s.snapshot,u.slug,a.avatar,a.discord_id FROM wrapped_editions e
    JOIN wrapped_versions v ON v.id=e.published JOIN wrapped_unlocks u ON u.year=e.year
    JOIN wrapped_snapshots s ON s.version=v.id AND s.driver=u.driver
    JOIN member_accounts a ON a.id=u.account
    WHERE e.year=? AND u.slug=? AND ${published} AND ${publicOwner}`,
  Number(year), slug).first()
}

export const wrappedDestination = (year) => yearPattern.test(String(year)) ? '/wrapped/' + year : null
