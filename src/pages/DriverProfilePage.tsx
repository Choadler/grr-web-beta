import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DriverAchievementBadges } from '../components/DriverAchievementBadges'
import { DriverAvatar } from '../components/DriverAvatar'
import { DriverLocation } from '../components/DriverLocation'
import { MemberDriverStats } from '../components/MemberDriverStats'
import { fetchJson } from '../services/http'
import { calculateDriverHistory, driverKey } from '../services/driverComparisonStats'
import { DriverWrapped, MyWrapped } from './WrappedPage'
import { leagueNames } from '../services/memberAccount'
import { useMemberDriverHistory } from '../services/useMemberDriverHistory'
import type { DriverRecord, PublicRacingProfile } from '../services/memberAccount'
import type { ComparisonSeries } from '../types/driverComparison'

type PublicProfile = { name: string; claimed: boolean | null; avatar: string | null; records: DriverRecord[]; racingProfile?: PublicRacingProfile | null }

export function DriverProfilePage({ driverName }: { driverName?: string }) {
  const [params] = useSearchParams()
  const name = (driverName ?? params.get('name') ?? '').trim()
  const series = driverName === undefined ? params.get('series') ?? 'all' : 'all'
  const query = new URLSearchParams({ name, series }).toString()
  const [result, setResult] = useState<{ query: string; profile?: PublicProfile }>()
  const [retry, setRetry] = useState(0)
  const [share, setShare] = useState<{ query: string; copied: boolean }>()
  const current = result?.query === query ? result : undefined
  const profile = current?.profile
  const history = useMemberDriverHistory(Boolean(profile?.records.length))
  const shareResult = share?.query === query ? share : undefined
  const publicUrl = new URL('/driver-profile', window.location.origin)
  publicUrl.searchParams.set('name', name)
  if (series !== 'all') publicUrl.searchParams.set('series', series)

  async function copyProfile() {
    try {
      await navigator.clipboard.writeText(publicUrl.href)
      setShare({ query, copied: true })
    } catch {
      setShare({ query, copied: false })
    }
  }

  useEffect(() => {
    if (!name) return
    const controller = new AbortController()
    void fetchJson('/api/driver-profile?' + query, controller.signal, undefined, true, false).then((data) => {
      if (!controller.signal.aborted) setResult({ query, profile: data as PublicProfile })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ query })
    })
    return () => controller.abort()
  }, [name, query, retry])

  return <section className="admin-dashboard member-page my-grr" aria-labelledby="public-driver-title">
    <div className="container">
      <div className="member-panel my-grr-profile public-driver-profile">
        <div className="member-identity">
          <DriverAvatar name={profile?.name || name} avatar={profile?.avatar} />
          <div>
            <p className="eyebrow">Driver Profile</p>
            <h1 id="public-driver-title">{profile?.name || name || 'Find a Driver'}</h1>
            {profile && <p className="public-driver-claim" data-claimed={profile.claimed === true}>
              {profile.claimed === null ? 'Multiple driver records match this name' : profile.claimed ? 'Claimed profile' : 'Unclaimed profile'}
            </p>}
          </div>
        </div>
        <DriverLocation profile={profile?.racingProfile} />
        {(profile || driverName !== undefined) && <div className="public-driver-footer">
          {profile && profile.records.length > 0 && <ul className="public-driver-leagues" aria-label="Racing series">
            {profile.records.map((record) => {
              const data = history === 'unavailable' ? undefined : history
              const wins = data ? calculateDriverHistory(
                data, { key: driverKey(record.name), name: record.name, starts: 0 },
                { series: record.league as ComparisonSeries, season: 'all' }, record.driver_key,
              ).stats.wins : 0
              return <li key={record.league}>
                <span>{leagueNames[record.league]}</span>
                {data && <DriverAchievementBadges data={data} record={record} wins={wins} />}
              </li>
            })}
          </ul>}
          <div className="public-driver-actions">
            {profile && <button className="button button--secondary" type="button" onClick={() => void copyProfile()}>
              Copy Profile Link
            </button>}
            {driverName !== undefined && <Link className="button button--secondary" to="/my-grr/settings">Edit Account Settings</Link>}
          </div>
        </div>}
        {shareResult?.copied && <p className="public-driver-share" role="status">Profile link copied.</p>}
        {shareResult && !shareResult.copied && <label className="public-driver-share">
          Copy this public profile link
          <input type="url" readOnly value={publicUrl.href} onFocus={(event) => event.currentTarget.select()} />
        </label>}
        {!name ? <p>Search by driver name to view racing history.</p> :
          !current ? <p role="status">Loading driver profile…</p> :
          !profile && <div role="alert">
            <p>This driver profile could not be loaded. Try again or check the name in Driver Search.</p>
            <button className="button button--secondary" type="button"
              onClick={() => { setResult(undefined); setRetry((attempt) => attempt + 1) }}>Try again</button>
          </div>}
      </div>
      {driverName !== undefined ? <MyWrapped /> : profile && <DriverWrapped identities={profile.records.map(({ league, driver_key }) => (league === 'cup' ? 'cup:' : 'ir:') + driver_key)} />}
      {profile && profile.records.length > 0 && <MemberDriverStats links={profile.records} history={history} publicProfile />}
      <Link className="button button--secondary" to="/driver-history">Browse Driver Search</Link>
    </div>
  </section>
}
