import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DriverAchievementBadges } from '../components/DriverAchievementBadges'
import { DriverLocation } from '../components/DriverLocation'
import { MemberDriverStats } from '../components/MemberDriverStats'
import { fetchJson } from '../services/http'
import { calculateDriverHistory, driverKey } from '../services/driverComparisonStats'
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
  const current = result?.query === query ? result : undefined
  const profile = current?.profile
  const history = useMemberDriverHistory(Boolean(profile?.records.length))

  useEffect(() => {
    if (!name) return
    const controller = new AbortController()
    void fetchJson('/api/driver-profile?' + query, controller.signal, undefined, true, false).then((data) => {
      if (!controller.signal.aborted) setResult({ query, profile: data as PublicProfile })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ query })
    })
    return () => controller.abort()
  }, [name, query])

  return <section className="admin-dashboard member-page my-grr" aria-labelledby="public-driver-title">
    <div className="container">
      <div className="member-panel my-grr-profile public-driver-profile">
        <div className="member-identity">
          {profile?.avatar
            ? <img src={profile.avatar} alt="" width="80" height="80" referrerPolicy="no-referrer" />
            : <span className="public-driver-initials" aria-hidden="true">
                {(profile?.name || name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => [...part][0]).join('')}
              </span>}
          <div>
            <p className="eyebrow">Driver Profile</p>
            <h1 id="public-driver-title">{profile?.name || name || 'Find a Driver'}</h1>
            {profile && <p className="public-driver-claim" data-claimed={profile.claimed === true}>
              {profile.claimed === null ? 'Multiple driver records match this name' : profile.claimed ? 'Claimed profile' : 'Unclaimed profile'}
            </p>}
          </div>
        </div>
        <DriverLocation profile={profile?.racingProfile} />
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
        {!profile && (name && !current ? <p role="status">Loading driver profile…</p> : <p>Driver profile unavailable.</p>)}
      </div>
      {profile && profile.records.length > 0 && <MemberDriverStats links={profile.records} history={history} publicProfile />}
      <Link className="button button--secondary" to="/driver-history">Browse Driver Search</Link>
    </div>
  </section>
}
