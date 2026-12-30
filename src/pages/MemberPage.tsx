import { MemberStewarding } from '../components/league/GtDecisions'
import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { externalLinks } from '../config/site'
import { accountMessage, accountRequest, adminPanel, driverHistory, leagueNames } from '../services/memberAccount'
import type { Dashboard } from '../services/memberAccount'
import { DriverAvatar } from '../components/DriverAvatar'
import { DriverLocation } from '../components/DriverLocation'
import { MemberDriverStats } from '../components/MemberDriverStats'
import { RacingProfileSettings } from '../components/RacingProfileSettings'
import { DriverProfilePage } from './DriverProfilePage'
import { MyWrapped } from './WrappedPage'
import { wrappedPath, wrappedSignIn } from '../services/wrapped'
import '../styles/member.css'

const api = '/api/account'
const start = api + '/auth/start'
const initial = () => new URLSearchParams(window.location.search).get('account') || ''

export function MemberPage({ accountSettings = false }: { accountSettings?: boolean }) {
  const location = useLocation()
  const wrapped = new URLSearchParams(location.search).get('wrapped')
  const wrappedYear = /^20\d{2}$/.test(wrapped ?? '') ? Number(wrapped) : undefined
  const [dashboard, setDashboard] = useState<Dashboard>()
  const [error, setError] = useState(initial)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState('')
  const busy = Boolean(pending)
  const [confirmDeletion, setConfirmDeletion] = useState(false)

  const refresh = useCallback(() => {
    void accountRequest<Dashboard>(api).then((result) => setDashboard((previous) =>
      result.matching === 'unchecked' && previous ? { ...result, matching: previous.matching } : result
    )).catch((failure: Error) => {
      if (['membership_required', 'sign_in_required', 'suspended', 'deletion_requested'].includes(failure.message)) setDashboard(undefined)
      setError((existing) => existing || failure.message)
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (accountSettings) refresh()
    else void accountRequest<Dashboard>(api + '/link-matches', { wrappedYear }).then((result) => {
      setDashboard(result)
      setLoading(false)
      if (result.links.length) window.dispatchEvent(new Event('grr-session-change'))
    }).catch(refresh)
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 60_000)
    return () => window.clearInterval(timer)
  }, [accountSettings, refresh, wrappedYear])

  async function action(path: string, input: object, success: string) {
    if (busy) return
    setPending(path)
    setError('')
    setNotice('')
    try {
      const result = await accountRequest<Dashboard>(api + path, wrappedYear ? { ...input, wrappedYear } : input)
      if (path === '/sign-out' || path === '/delete') {
        setDashboard(undefined)
        window.dispatchEvent(new Event('grr-session-change'))
      } else {
        setDashboard(result)
        if (path === '/sync') window.dispatchEvent(new Event('grr-session-change'))
      }
      setNotice(success)
    } catch (failure) {
      const code = (failure as Error).message
      if (['membership_required', 'sign_in_required', 'suspended', 'deletion_requested'].includes(code)) {
        setDashboard(undefined)
        window.dispatchEvent(new Event('grr-session-change'))
      }
      setError(code)
    } finally { setPending('') }
  }

  if (!accountSettings && location.hash === '#account-settings') return <Navigate to="/my-grr/settings" replace />

  const driver = dashboard?.links[0]
  if (!accountSettings && driver) return <DriverProfilePage driverName={driver.name} />

  const verification = dashboard && <div className="member-panel my-grr-verification" id="driver-claims">
      <h2>Driver Verification</h2>
      {dashboard.links.length > 0 && <ul>{dashboard.links.map((link) => <li key={link.league}><a href={driverHistory(link.name)}>{link.name} · {leagueNames[link.league]}</a></li>)}</ul>}
      {dashboard.matching === 'name_required' && <p>
        We need your first and last name to link your driver records. Add both to your nickname in the GRR Discord server.
        You can keep a quoted nickname or a car number with a #, such as Alex “Ace” Morgan #41.
        Then refresh your Discord membership in <a href="/my-grr/settings">Account Settings</a>.
      </p>}
      {dashboard.matching === 'no_match' && <p>
        We couldn’t find a driver record for your Discord nickname. Check that it includes your first and last name
        as they appear in the race results, then refresh your Discord membership in <a href="/my-grr/settings">Account Settings</a>.
      </p>}
      {!dashboard.links.length && dashboard.matching === 'matched' && <p>
        We found a possible match that couldn’t be linked automatically. Contact GRR staff for help.
      </p>}
      {!dashboard.links.length && ['indexing', 'unchecked'].includes(dashboard.matching) && <p>
        Automatic matching hasn’t finished. Refresh your Discord membership in <a href="/my-grr/settings">Account Settings</a> to try again.
      </p>}
      {dashboard.claims.length > 0 && <section className="driver-group"><h3>Claim status</h3><ul className="driver-rows">{dashboard.claims.map((claim) =>
        <li key={claim.id}><div><strong>{claim.name}</strong><span>{leagueNames[claim.league]}{claim.dispute ? ' · Dispute' : ''}</span>{claim.reason && <p>{claim.reason}</p>}</div><div className="driver-claim-actions"><span className="driver-status" data-status={claim.status}>{claim.status}</span>{claim.status === 'pending' && <button className="button button--secondary" disabled={busy} onClick={() => void action('/withdraw', { id: claim.id }, 'Claim withdrawn.')} aria-label={`Withdraw claim for ${claim.name} in ${leagueNames[claim.league]}`}>Withdraw</button>}</div></li>)}</ul></section>}
    </div>

  return <section className="admin-dashboard member-page my-grr" aria-labelledby="my-grr-title">
    <div className="container">
      <p className="eyebrow">Grassroots Racing</p>
      <h1 id="my-grr-title">{accountSettings ? 'Account Settings' : 'My GRR'}</h1>
      {wrappedYear && <a className="button button--secondary" href={wrappedPath(wrappedYear)}>Return to {wrappedYear} Wrapped</a>}
      <nav className="member-page-nav" aria-label="My GRR">
        <a href="/my-grr" aria-current={accountSettings ? undefined : 'page'}>Dashboard</a>
        <a href="/my-grr/settings" aria-current={accountSettings ? 'page' : undefined}>Account Settings</a>
      </nav>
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
            <a className={error === 'membership_required' ? 'button button--secondary' : 'button discord-button'} href={wrappedYear ? wrappedSignIn(wrappedYear) : start}>
              {error === 'membership_required' ? 'Verify Membership' : 'Sign In with Discord'}
            </a>
          </div>
          <div className="member-signin-links">
            {error !== 'membership_required' && <a href={externalLinks.discord}>Join GRR Discord</a>}
            <a href="https://discord.com/register">Create a Discord account</a>
            <a href="/">Return to home</a>
          </div>
        </section> : accountSettings ? <>
          <RacingProfileSettings profile={dashboard.racingProfile} />
          {verification}
          <section className="member-panel" aria-labelledby="membership-settings-title">
            <h2 id="membership-settings-title">Discord &amp; Session</h2>
            <p>Signed in as {dashboard.name}.</p>
            <div className="member-actions">
              <button className="button button--secondary" disabled={busy} onClick={() => void action('/sync', {}, 'Discord membership refreshed.')}>{pending === '/sync' ? 'Refreshing membership…' : 'Refresh Discord Membership'}</button>
              <button className="button button--secondary" disabled={busy} onClick={() => void action('/sign-out', {}, 'Signed out.')}>{pending === '/sign-out' ? 'Signing out…' : 'Sign Out'}</button>
            </div>
          </section>
          <section className="member-panel" aria-labelledby="privacy-settings-title">
            <h2 id="privacy-settings-title">Privacy &amp; Account Data</h2>
            <p><a href="/privacy">Account Data and Privacy</a></p>
            {confirmDeletion ? <><p>Submitting this request signs you out and disables account access. Your racing records remain available.</p><div className="member-actions"><button className="button button--danger" disabled={busy} onClick={() => void action('/delete', { confirm: true }, 'Account deletion requested.')}>{pending === '/delete' ? 'Submitting request…' : 'Confirm Deletion Request'}</button><button className="button button--secondary" disabled={busy} onClick={() => setConfirmDeletion(false)}>Cancel</button></div></> :
              <button className="button button--secondary" disabled={busy} onClick={() => setConfirmDeletion(true)}>Request Account Deletion</button>}
          </section>
        </> : <>
          <div className="member-panel my-grr-profile">
            <div className="member-identity">
              <DriverAvatar name={dashboard.name} avatar={dashboard.avatar} />
              <div>
                <h2>{dashboard.name}</h2>
                <p>GRR Discord member · {dashboard.claims.some((claim) => claim.status === 'pending') ? 'Driver claim pending' : 'Driver identity unverified'}</p>
              </div>
            </div>
            <DriverLocation profile={dashboard.racingProfile} />
            <div className="my-grr-leagues">
              <h3>Active leagues</h3>
            {dashboard.memberships.length ? <ul>{dashboard.memberships.map((league) =>
              <li key={league}>{leagueNames[league]}{['cup', 'gt', 'indycar', 'grrx-rally'].includes(league) && !dashboard.links.some((link) => link.league === league) && ' · Driver record not linked'}{league === 'grrx-rally' && <> · <Link to="/grrx-rally">View league</Link></>}</li>)}</ul> : <p>No active league memberships.</p>}
            </div>
            <div className="member-actions">
              {dashboard.admin && <a className="button button--secondary" href={adminPanel}>Admin Panel</a>}
              <a className="button button--secondary" href="/my-grr/settings">Edit Racing Profile</a>
            </div>
          </div>
          <MyWrapped />
          <MemberDriverStats links={dashboard.links} />
          <MemberStewarding />
          {verification}
        </>}
    </div>
  </section>
}

export function AccountPrivacyPage() {
  return <section className="admin-dashboard member-page my-grr account-privacy"><div className="container"><h1>GRR Account Privacy</h1>
    <div className="member-panel"><p>GRR receives your Discord ID, username, display name, server nickname, avatar and GRR server roles. We use this information to authenticate you, verify membership and help you link existing driver records.</p>
      <p>Discord authorization is stored encrypted on the server. Website session IDs are stored as hashes and expire after up to 30 days. Account details and claim explanations are accessible to you and authorized staff as needed to operate the service.</p>
      <p>You can request deletion in My GRR. Access is disabled immediately. Staff can remove your Discord profile details and claim explanations. GRR retains a restricted account identifier and security records to enforce suspensions, prevent duplicate ownership and preserve the history of administrative decisions. Racing records retain their existing visibility.</p>
      <p>Your hometown and racing flag are optional. We check hometowns against GeoNames data. If you choose to publish your hometown or flag, that detail appears on your public driver profile.</p>
      <a href="/my-grr/settings">Open Account Settings</a>
    </div></div></section>
}
