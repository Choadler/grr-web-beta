import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { externalLinks } from '../config/site'
import { accountMessage, accountRequest, adminPanel, driverHistory, leagueNames } from '../services/memberAccount'
import type { Dashboard, DriverRecord } from '../services/memberAccount'
import '../styles/member.css'

const api = '/api/account'
const start = api + '/auth/start'
const initial = () => new URLSearchParams(window.location.search).get('account') || ''

export function MemberPage() {
  const [dashboard, setDashboard] = useState<Dashboard>()
  const [error, setError] = useState(initial)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<DriverRecord[]>()
  const [selected, setSelected] = useState<DriverRecord>()
  const [explanation, setExplanation] = useState('')
  const [showSuggestions, setShowSuggestions] = useState(true)
  const [confirmDeletion, setConfirmDeletion] = useState(false)

  const refresh = useCallback(() => {
    void accountRequest<Dashboard>(api).then(setDashboard).catch((failure: Error) => {
      if (['membership_required', 'sign_in_required', 'suspended', 'deletion_requested'].includes(failure.message)) setDashboard(undefined)
      setError((existing) => existing || failure.message)
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    void accountRequest<Dashboard>(api + '/link-matches', {}).then((result) => {
      setDashboard(result)
      setLoading(false)
      if (result.links.length) window.dispatchEvent(new Event('grr-session-change'))
    }).catch(refresh)
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 60_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  async function action(path: string, input: object, success: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await accountRequest<Dashboard>(api + path, input)
      if (path === '/sign-out' || path === '/delete') {
        setDashboard(undefined)
        window.dispatchEvent(new Event('grr-session-change'))
      } else {
        setDashboard(result)
        setSelected(undefined)
        if (path === '/claims') window.dispatchEvent(new Event('grr-session-change'))
      }
      setNotice(success)
    } catch (failure) {
      const code = (failure as Error).message
      if (['membership_required', 'sign_in_required', 'suspended', 'deletion_requested'].includes(code)) {
        setDashboard(undefined)
        window.dispatchEvent(new Event('grr-session-change'))
      }
      setError(code)
    } finally { setBusy(false) }
  }

  async function search(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { setMatches(await accountRequest<DriverRecord[]>(api + '/drivers?' + new URLSearchParams({ q: query }))) }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  const suggestions = dashboard?.suggestions.filter((record) =>
    !dashboard.links.some((link) => link.league === record.league) &&
    !dashboard.claims.some((claim) => claim.league === record.league && claim.status === 'pending')
  ) ?? []

  return <section className="admin-dashboard member-page my-grr" aria-labelledby="my-grr-title">
    <div className="container">
      <p className="eyebrow">Grassroots Racing</p>
      <h1 id="my-grr-title">My GRR</h1>
      {error && error !== 'membership_required' && error !== 'sign_in_required' && <p className="member-message" role="alert">{accountMessage(error)}</p>}
      {notice && <p className="member-message" role="status">{notice}</p>}
      {loading ? <p role="status">Checking your session…</p> : !dashboard ?
        <section className="member-panel member-signin" aria-labelledby="member-signin-title">
          <h2 id="member-signin-title">{error === 'membership_required' ? 'Join the GRR Discord' : 'Sign in to My GRR'}</h2>
          <p>{error === 'membership_required'
            ? 'Join the server, then verify your membership to open your account.'
            : 'Use your Discord account to link your driver records and manage your GRR profile.'}</p>
          <div className="member-signin-actions">
            {error === 'membership_required' && <a className="button discord-button" href={externalLinks.discord}>Join GRR Discord</a>}
            <a className={error === 'membership_required' ? 'button button--secondary' : 'button discord-button'} href={start}>
              {error === 'membership_required' ? 'Verify Membership' : 'Sign In with Discord'}
            </a>
          </div>
          <div className="member-signin-links">
            {error !== 'membership_required' && <a href={externalLinks.discord}>Join GRR Discord</a>}
            <a href="https://discord.com/register">Create a Discord account</a>
            <a href="/">Return to home</a>
          </div>
        </section> : <>
          <div className="member-panel my-grr-profile">
            <div className="member-identity">
              {dashboard.avatar && <img src={dashboard.avatar} alt="" width="80" height="80" referrerPolicy="no-referrer" />}
              <div>
                <h2>{dashboard.name}</h2>
                <p>GRR Discord member · {dashboard.links.length ? 'Verified driver' : dashboard.claims.some((claim) => claim.status === 'pending') ? 'Driver claim pending' : 'Driver identity unverified'}</p>
              </div>
            </div>
            <div className="my-grr-leagues">
              <h3>Active leagues</h3>
            {dashboard.memberships.length ? <ul>{dashboard.memberships.map((league) =>
              <li key={league}>{leagueNames[league]}{['cup', 'gt', 'indycar'].includes(league) && !dashboard.links.some((link) => link.league === league) && ' · Driver record not linked'}</li>)}</ul> : <p>No active league memberships.</p>}
            </div>
            <div className="member-actions">
              <button className="button" disabled={busy} onClick={() => void action('/sync', {}, 'Discord membership refreshed.')}>Refresh Discord Membership</button>
              {dashboard.admin && <a className="button button--secondary" href={adminPanel}>Admin Panel</a>}
              <button className="button button--secondary" disabled={busy} onClick={() => void action('/sign-out', {}, 'Signed out.')}>Sign Out</button>
            </div>
          </div>
          <div className="member-panel my-grr-verification">
            <h2>Driver Verification</h2>
            {dashboard.links.length > 0 && <ul>{dashboard.links.map((link) => <li key={link.league}><a href={driverHistory(link.name)}>{link.name} · {leagueNames[link.league]}</a></li>)}</ul>}
            {showSuggestions && suggestions.length > 0 &&
              <section className="driver-group"><h3>Suggested profiles</h3><p>Based on your Discord name.</p>
                <ul className="driver-rows">{suggestions
                  .map((record) => <li key={record.league + record.driver_key}>
                    <div><strong>{record.name}</strong><span>{leagueNames[record.league]}</span></div>
                    <button className="button button--secondary" disabled={busy} onClick={() => void action('/claims', { ...record, confirmed: true }, 'Driver claim recorded.')}>Yes, This Is Me</button>
                  </li>)}</ul>
                <button className="driver-dismiss" onClick={() => setShowSuggestions(false)}>Continue without linking</button>
              </section>}
            <section className="driver-group">
            <h3>Find a driver record</h3>
            <form className="member-search-form" onSubmit={search} id="member-driver-search">
              <label>Driver name or iRacing customer ID<input required minLength={2} maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
              <button className="button" disabled={busy}>Search records</button>
            </form>
            {matches && (matches.length ? <ul className="driver-rows">{matches.map((record) => <li key={record.league + record.driver_key}><div><strong>{record.name}</strong><span>{leagueNames[record.league]} · {record.driver_key}</span></div><button className="button button--secondary" disabled={busy} onClick={() => setSelected(record)} aria-label={'Select ' + record.name + ', ' + leagueNames[record.league] + ', ' + record.driver_key}>Select record</button></li>)}</ul> : <p role="status">No driver records matched.</p>)}
            {selected && <form className="driver-claim-form" onSubmit={(event) => { event.preventDefault(); void action('/claims', { ...selected, explanation }, 'Driver claim recorded.') }}>
              <p>Request ownership of {selected.name} · {leagueNames[selected.league]}.</p>
              <label>Explanation (optional)<textarea maxLength={500} value={explanation} onChange={(event) => setExplanation(event.target.value)} /></label>
              <button className="button" disabled={busy}>Submit Claim</button>
            </form>}
            </section>
            {dashboard.claims.length > 0 && <section className="driver-group"><h3>Claim status</h3><ul className="driver-rows">{dashboard.claims.map((claim) =>
              <li key={claim.id}><div><strong>{claim.name}</strong><span>{leagueNames[claim.league]}{claim.dispute ? ' · Dispute' : ''}</span>{claim.reason && <p>{claim.reason}</p>}</div><div className="driver-claim-actions"><span className="driver-status" data-status={claim.status}>{claim.status}</span>{claim.status === 'pending' && <button className="button button--secondary" disabled={busy} onClick={() => void action('/withdraw', { id: claim.id }, 'Claim withdrawn.')}>Withdraw</button>}</div></li>)}</ul></section>}
          </div>
          <div className="member-panel" id="account-settings">
            <h2>Account Settings</h2>
            <p><a href="/privacy">Account Data and Privacy</a></p>
            {confirmDeletion ? <><p>Submitting this request signs you out and disables account access. Your racing records remain available.</p><div className="member-actions"><button className="button" disabled={busy} onClick={() => void action('/delete', { confirm: true }, 'Account deletion requested.')}>Confirm Deletion Request</button><button className="button button--secondary" onClick={() => setConfirmDeletion(false)}>Cancel</button></div></> :
              <button className="button button--secondary" onClick={() => setConfirmDeletion(true)}>Request Account Deletion</button>}
          </div>
        </>}
    </div>
  </section>
}

export function AccountPrivacyPage() {
  return <section className="admin-dashboard member-page"><div className="container"><h1>GRR Account Privacy</h1>
    <div className="member-panel"><p>GRR receives your Discord ID, username, display name, server nickname, avatar and GRR server roles. We use this information to authenticate you, verify membership and help you link existing driver records.</p>
      <p>Discord authorization is stored encrypted on the server. Website session IDs are stored as hashes and expire after up to 30 days. Account details and claim explanations are accessible to you and authorized staff as needed to operate the service.</p>
      <p>You can request deletion in My GRR. Access is disabled immediately. Staff can remove your Discord profile details and claim explanations. GRR retains a restricted account identifier and security records to enforce suspensions, prevent duplicate ownership and preserve the history of administrative decisions. Racing records retain their existing visibility.</p>
      <a href="/my-grr#account-settings">Open Account Settings</a>
    </div></div></section>
}
