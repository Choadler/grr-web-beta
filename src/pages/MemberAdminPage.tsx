import { Pagination } from '../components/Pagination'
import { useCallback, useEffect, useRef, useState } from 'react'
import { accountMessage, accountRequest, leagueNames } from '../services/memberAccount'
import type { Claim, DriverRecord } from '../services/memberAccount'

const api = '/admin/api/accounts'
const start = '/api/account/auth/start'
const selectedAccount = () => {
  const subject = new URLSearchParams(window.location.search).get('subject') ?? ''
  return /^[a-f0-9-]{36}$/i.test(subject) ? subject : ''
}
const renewSession = (subject: string) => start + '?' + new URLSearchParams({ return: 'accounts', subject })
interface AdminUser {
  id: string; discord_id: string; username: string; nickname?: string; display_name?: string
  permission: string; status: string; membership: string; roles: string; created_at: number; verified_at: number
  deletion_requested?: number
}
interface AdminData {
  accounts: AdminUser[]
  selected?: AdminUser | null
  claims: (Claim & { account_id: string; username: string; nickname?: string; driver_key: string; explanation: string })[]
  links: DriverRecord[]
  history: Claim[]
  logs: { id: number; actor_id?: string; subject_id?: string; action: string; detail?: string; created_at: number }[]
  accountTotal: number
  moreClaims: boolean
  nextLog: number | null
  lastSignIn: number | null
  config: { mappings: Record<string, string[]>; automatic: boolean }
}
const date = (seconds: number) => new Date(seconds * 1000).toLocaleString()
const directoryDefaults = { q: '', permission: '', membership: '', status: '', sort: 'name', limit: '25' }

export function MemberAdminSignIn() {
  const error = new URLSearchParams(window.location.search).get('account')
  return <section className="admin-dashboard member-page"><div className="container">
    <p className="eyebrow">Grassroots Racing Administration</p><h1>Administrator Sign In</h1>
    {error && <p role="alert">{accountMessage(error)}</p>}
    <div className="member-actions">
      {error !== 'admin_required' && <a className="button" href={renewSession('')}>Sign In with Discord</a>}
      <a className="button button--secondary" href="/my-grr">My GRR</a>
    </div>
  </div></section>
}

export function MemberAdminPage() {
  const [data, setData] = useState<AdminData>()
  const [reviewerId, setReviewerId] = useState('')
  const [reviewNotice, setReviewNotice] = useState('')
  const [reviewError, setReviewError] = useState<{ id: string; code: string }>()
  const [permission, setPermission] = useState('')
  const [permissionDeadline, setPermissionDeadline] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [directory, setDirectory] = useState(directoryDefaults)
  const [page, setPage] = useState(1)
  const [claimOffset, setClaimOffset] = useState(0)
  const [before, setBefore] = useState(0)
  const [subject, setSubject] = useState(selectedAccount)
  const [reason, setReason] = useState('')
  const [associationReason, setAssociationReason] = useState('')
  const [league, setLeague] = useState('cup')
  const [driver, setDriver] = useState('')
  const [mappings, setMappings] = useState<string>()
  const [automatic, setAutomatic] = useState<boolean>()
  const [loading, setLoading] = useState(true)
  const [detailsSubject, setDetailsSubject] = useState('')
  const requestId = useRef(0)
  const limit = Number(directory.limit)
  const offset = (page - 1) * limit

  const reload = useCallback(async () => {
    const request = ++requestId.current
    setLoading(true)
    const params = new URLSearchParams({ ...directory, subject, offset: String(offset), claimOffset: String(claimOffset), before: String(before) })
    try {
      const actor = await accountRequest<{ id: string; permission: string; permissionFreshFor?: number }>(api + '/session')
      const permissionDeadline = actor.permissionFreshFor ? Date.now() + actor.permissionFreshFor * 1000 : 0
      const results = await accountRequest<AdminData>(api + '?' + params)
      if (request !== requestId.current) return
      const lastPage = Math.max(1, Math.ceil(results.accountTotal / limit))
      if (page > lastPage) {
        setPage(lastPage)
        return
      }
      setReviewerId(actor.id)
      setPermission(actor.permission)
      setPermissionDeadline(permissionDeadline)
      setData(results)
      setDetailsSubject(subject)
      setError('')
    } catch (failure) {
      if (request !== requestId.current) return
      setData(undefined)
      setError((failure as Error).message)
    } finally {
      if (request === requestId.current) setLoading(false)
    }
  }, [directory, subject, offset, before, claimOffset, page, limit])

  const latestReload = useRef(reload)
  useEffect(() => {
    latestReload.current = reload
    const timer = window.setTimeout(() => { void reload() }, 0)
    return () => { window.clearTimeout(timer); requestId.current += 1 }
  }, [reload])

  useEffect(() => {
    if (!permissionDeadline) return
    const timer = window.setTimeout(() => setPermissionDeadline(0), Math.max(0, permissionDeadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [permissionDeadline])

  async function run(action: string, values: object = {}) {
    if (busy || loading) return
    setBusy(true)
    setError('')
    setNotice('')
    setReviewNotice('')
    setReviewError(undefined)
    const reviewId = (action === 'approve' || action === 'deny') && 'id' in values && typeof values.id === 'string' ? values.id : undefined
    try {
      const association = action === 'link' || action === 'unlink'
      await accountRequest(api, { subject, reason: association ? associationReason : reason, ...values, action })
      if (association) { setAssociationReason(''); setDriver('') }
      if (reviewId) setReason('')
      if (reviewId) setReviewNotice(action === 'approve' ? 'Driver claim approved.' : 'Driver claim denied.')
      else setNotice('Account action recorded.')
      await latestReload.current()
    } catch (failure) {
      const code = (failure as Error).message
      if (code === 'super_reauth_required') setPermissionDeadline(0)
      if (reviewId) setReviewError({ id: reviewId, code })
      else setError(code)
    }
    finally { setBusy(false) }
  }

  function changeDirectory(changes: Partial<typeof directoryDefaults>) {
    setDirectory((current) => ({ ...current, ...changes }))
    goToPage(1)
  }

  function goToPage(next: number) {
    setPage(next)
    setSubject('')
  }

  const user = detailsSubject === subject
    ? data?.accounts.find((item) => item.id === subject) ?? (data?.selected?.id === subject ? data.selected : undefined)
    : undefined
  const canManage = user && user.id !== reviewerId && (user.permission === 'user' || permission === 'super')
  const pageCount = Math.max(1, Math.ceil((data?.accountTotal ?? 0) / limit))
  return <section className="admin-dashboard member-page"><div className="container">
    <p className="eyebrow">Grassroots Racing Administration</p><h1>Member Accounts</h1>
    <div className="member-actions"><a href="/admin">Admin Dashboard</a>
      <a href={renewSession(subject)}>{data ? 'Renew Discord Session' : 'Sign In with Discord'}</a>
    </div>
    {error && <p role="alert">{accountMessage(error)} {error === 'super_reauth_required' && <a href={renewSession(subject)}>Sign in again</a>}</p>}
    {(busy || notice) && <p role="status">{busy ? 'Updating account…' : notice}</p>}
    {loading && !data && <p role="status">Loading member accounts…</p>}
    {data && <>
      <section className="member-panel member-directory" aria-labelledby="member-directory-title" aria-busy={loading}><h2 id="member-directory-title">User Management</h2>
        <form className="member-search-form member-directory-search" onSubmit={(event) => { event.preventDefault(); changeDirectory({ q: query.trim() }) }}>
          <label>Search accounts<input type="search" placeholder="Discord name, driver name, or ID" value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)} /></label>
          <button className="button">Search</button>
        </form>
        <div className="member-directory-filters">
          <label>Member type<select value={directory.permission} onChange={(event) => changeDirectory({ permission: event.target.value })}><option value="">All member types</option><option value="user">Member</option><option value="admin">Admin</option><option value="super">Super Admin</option></select></label>
          <label>Membership<select value={directory.membership} onChange={(event) => changeDirectory({ membership: event.target.value })}><option value="">All memberships</option><option value="member">Discord member</option><option value="former">Former member</option></select></label>
          <label>Account status<select value={directory.status} onChange={(event) => changeDirectory({ status: event.target.value })}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="deletion">Deletion requested</option></select></label>
          <label>Sort by<select value={directory.sort} onChange={(event) => changeDirectory({ sort: event.target.value })}><option value="name">Name A–Z</option><option value="newest">Newest accounts</option><option value="oldest">Oldest accounts</option></select></label>
          <button type="button" className="button button--secondary" onClick={() => { setQuery(''); changeDirectory(directoryDefaults) }}>Reset</button>
        </div>
        {data.accounts.length ? (
          <div className="comparison-race-table member-directory-table" role="region" aria-label="Member accounts" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Account</th><th scope="col">Status</th><th scope="col">Membership</th><th scope="col">Role</th><th scope="col">Actions</th></tr></thead>
              <tbody>{data.accounts.map((item) => {
                const name = item.nickname || item.display_name || item.username
                const selected = item.id === subject
                return <tr key={item.id} className={selected ? 'is-selected' : undefined}>
                  <th scope="row"><strong>{name}</strong><small>@{item.username}</small></th>
                  <td><span className={item.status === 'active' ? 'member-directory-active' : undefined}>{item.status === 'active' ? 'Active' : 'Suspended'}</span>{item.deletion_requested && <small>Deletion requested</small>}</td>
                  <td>{item.membership === 'member' ? 'Discord member' : 'Former member'}</td>
                  <td><span className={item.permission !== 'user' ? 'member-directory-staff' : undefined}>{item.permission === 'super' ? 'Super Admin' : item.permission === 'admin' ? 'Admin' : 'Member'}</span></td>
                  <td className="member-directory-action">
                    <button type="button" className="button button--secondary" disabled={loading || busy} aria-label={`${selected ? 'Close' : 'View'} account for ${name}`} aria-expanded={selected && Boolean(user)} aria-controls={selected && user ? 'member-account-details' : undefined} onClick={() => { setAssociationReason(''); setDriver(''); setSubject(selected ? '' : item.id) }}>
                      {selected ? 'Close' : 'View'}
                    </button>
                  </td>
                </tr>
              })}</tbody>
            </table>
          </div>
        ) : <p className="member-directory-empty">No accounts match your search and filters.</p>}
        <div className="member-directory-pagination">
          <p role="status">{loading ? 'Updating accounts…' : data.accountTotal ? `${offset + 1}–${Math.min(offset + limit, data.accountTotal)} of ${data.accountTotal} accounts` : '0 accounts'}</p>
          <label>Rows per page<select value={directory.limit} onChange={(event) => changeDirectory({ limit: event.target.value })}><option>10</option><option>25</option><option>50</option></select></label>
          <Pagination label="Account pages" page={page} count={pageCount} busy={loading} onChange={goToPage} />
        </div>
        {user && <div id="member-account-details" className="member-directory-details">
          <h3>{user.username}</h3><p>Discord ID {user.discord_id} · {user.nickname || user.display_name || user.username}</p>
          <p>Created {date(user.created_at)} · Last Discord verification {date(user.verified_at)}{data.lastSignIn && ' · Last sign-in ' + date(data.lastSignIn)}</p>
          <p>Discord roles {JSON.parse(user.roles).join(', ') || 'None'}</p>
          <p>Mapped memberships {Object.entries(data.config.mappings).filter(([, ids]) => ids.some((id) => JSON.parse(user.roles).includes(id))).map(([key]) => leagueNames[key]).join(', ') || 'None'}</p>
          {!canManage && <p>{user.id === reviewerId ? 'You cannot manage your own account here.' : 'A Super Admin is required to manage this account.'}</p>}
          {canManage && <div className="member-actions">
            <button className="button" disabled={loading || busy} onClick={() => void run('refresh')}>Refresh Discord</button>
            <button className="button button--secondary" disabled={loading || busy} onClick={() => {
              if (user.status === 'suspended' || window.confirm('Suspend ' + user.username + ' and end their sessions?')) void run(user.status === 'suspended' ? 'reinstate' : 'suspend')
            }}>{user.status === 'suspended' ? 'Reinstate' : 'Suspend'}</button>
            <button className="button button--secondary" disabled={loading || busy} onClick={() => { if (window.confirm('End all sessions for ' + user.username + '?')) void run('revoke_sessions') }}>Revoke Sessions</button>
            {permission === 'super' && user.id !== reviewerId && <label>Administrative access<select value={user.permission}
              disabled={loading || busy || !permissionDeadline} onChange={(event) => {
                if (window.confirm('Change administrative access for ' + user.username + ' to ' + event.target.selectedOptions[0].text + ' and end their sessions?')) void run('permission', { permission: event.target.value })
              }}>
              <option value="user">User</option><option value="admin">Admin</option><option value="super">Super Admin</option>
            </select></label>}
            {permission === 'super' && !!user.deletion_requested && <button className="button button--secondary" disabled={loading || busy} onClick={() => { if (window.confirm('Remove private profile data for this account?')) void run('complete_deletion') }}>Complete Deletion</button>}
          </div>}
          {permission === 'super' && user.id !== reviewerId && !permissionDeadline && <p>
            <a href={renewSession(subject)}>Sign in again to change permissions</a>. You’ll return to this account.
          </p>}
          <h3>Driver associations</h3>
          {canManage && <label>Reason for association change (required)<textarea maxLength={500} value={associationReason} disabled={loading || busy} onChange={event => setAssociationReason(event.target.value)} /></label>}
          {!data.links.length && <p>No linked driver records.</p>}
          <ul>{data.links.map((link) => <li key={link.league}>{link.name} · {leagueNames[link.league]} · {link.driver_key}{' '}{canManage && <button className="button button--secondary" disabled={loading || busy || !associationReason.trim()} onClick={() => { if (window.confirm('Revoke the ' + leagueNames[link.league] + ' association for ' + user.username + '?')) void run('unlink', link) }}>Revoke Association</button>}</li>)}</ul>
          {canManage && <form className="member-actions" onSubmit={(event) => { event.preventDefault(); void run('link', { league, driver_key: driver }) }}>
            <label>League<select value={league} onChange={(event) => setLeague(event.target.value)}><option value="cup">Cup Series</option><option value="gt">GT League</option><option value="indycar">IndyCar</option><option value="grrx-rally">GRRx Rally</option></select></label>
            <label>Driver record ID<input required value={driver} onChange={(event) => setDriver(event.target.value)} /></label>
            <button className="button" disabled={loading || busy || !associationReason.trim()}>Link Driver Record</button>
          </form>}
          <h3>Claim history</h3>{!data.history.length && <p>No prior claims.</p>}<ul>{data.history.map((claim) => <li key={claim.id}>{claim.name} · {claim.status}{claim.reason && ' · ' + claim.reason}</li>)}</ul>
        </div>}
      </section>
      <section className="member-panel"><h2>Driver Verification</h2>
        {reviewNotice && <p role="status">{reviewNotice}</p>}
        <label>Reason for denial (required to deny a claim)<textarea disabled={loading || busy} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
        {data.claims.length ? <ul>{data.claims.map((claim) => <li key={claim.id}><p>{claim.nickname || claim.username} · {claim.name} · {leagueNames[claim.league]} · {claim.driver_key}{claim.dispute ? ' · Disputed ownership' : ''}</p>
          {claim.explanation && <p>{claim.explanation}</p>}
          {reviewError?.id === claim.id && <p role="alert">{accountMessage(reviewError.code)}</p>}
          {claim.account_id === reviewerId ? <p>{accountMessage('claim_self_review')}</p> :
          <div className="member-actions"><button className="button" disabled={loading || busy} onClick={() => void run('approve', { id: claim.id })}>Approve</button>
            <button className="button button--secondary" disabled={loading || busy || !reason.trim()} onClick={() => void run('deny', { id: claim.id })}>Deny</button></div>}</li>)}</ul> : <p>No claims awaiting review.</p>}
        <div className="member-actions"><button className="button button--secondary" disabled={loading || claimOffset === 0} onClick={() => setClaimOffset(claimOffset - 25)}>Previous Claims</button>
          <button className="button button--secondary" disabled={loading || !data.moreClaims} onClick={() => setClaimOffset(claimOffset + 25)}>Next Claims</button></div>
      </section>
      {permission === 'super' && <section className="member-panel"><h2>Discord Configuration</h2>
        <form onSubmit={(event) => {
          event.preventDefault()
          try { void run('config', { mappings: JSON.parse(mappings ?? JSON.stringify(data.config.mappings)), automatic: automatic ?? data.config.automatic }) }
          catch { setError('invalid_input') }
        }}>
          <label>Role mappings (JSON)<textarea rows={6} value={mappings ?? JSON.stringify(data.config.mappings, null, 2)} onChange={(event) => setMappings(event.target.value)} /></label>
          <label><input type="checkbox" checked={automatic ?? data.config.automatic} onChange={(event) => setAutomatic(event.target.checked)} /> Automatic approval with trusted server nicknames</label>
          <button className="button" disabled={loading || busy}>Save Configuration</button>
        </form>
        <button className="button button--secondary" disabled={loading || busy} onClick={() => void run('index')}>Normalize Next Driver Search Batch</button>
      </section>}
      <section className="member-panel"><h2>Account Audit Log</h2>
        <div className="comparison-race-table" role="region" aria-label="Account audit log" tabIndex={0}><table><thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Account</th><th>Details</th></tr></thead><tbody>
          {!data.logs.length && <tr><td colSpan={5}>No account activity to display.</td></tr>}
          {data.logs.map((log) => <tr key={log.id}><td>{date(log.created_at)}</td><td>{log.action.replaceAll('_', ' ')}</td><td>{log.actor_id || 'System'}</td><td>{log.subject_id || '—'}</td><td>{log.detail || '—'}</td></tr>)}
        </tbody></table></div>
        <div className="member-actions"><button className="button button--secondary" disabled={loading || !before} onClick={() => setBefore(0)}>Newest Events</button>
          <button className="button button--secondary" disabled={loading || !data.nextLog} onClick={() => setBefore(data.nextLog ?? 0)}>Older Events</button></div>
      </section>
    </>}
  </div></section>
}
