import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MemberDriverStats } from '../components/MemberDriverStats'
import { fetchJson } from '../services/http'
import { calculateDriverHistory, driverKey } from '../services/driverComparisonStats'
import { leagueNames } from '../services/memberAccount'
import { useMemberDriverHistory } from '../services/useMemberDriverHistory'
import type { DriverRecord } from '../services/memberAccount'
import type { ComparisonSeries } from '../types/driverComparison'

type PublicProfile = { name: string; claimed: boolean | null; avatar: string | null; records: DriverRecord[] }

export function DriverProfilePage() {
  const [params] = useSearchParams()
  const name = params.get('name')?.trim() ?? ''
  const series = params.get('series') ?? 'all'
  const query = new URLSearchParams({ name, series }).toString()
  const [result, setResult] = useState<{ query: string; profile?: PublicProfile }>()
  const current = result?.query === query ? result : undefined
  const profile = current?.profile
  const history = useMemberDriverHistory(Boolean(profile?.records.length))

  useEffect(() => {
    if (!name) return
    const controller = new AbortController()
    void fetchJson('/api/driver-profile?' + query, controller.signal).then((data) => {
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
        {profile && profile.records.length > 0 && <ul className="public-driver-leagues" aria-label="Racing series">
          {profile.records.map((record) => {
            const data = history === 'unavailable' ? undefined : history
            const wins = data ? calculateDriverHistory(
              data, { key: driverKey(record.name), name: record.name, starts: 0 },
              { series: record.league as ComparisonSeries, season: 'all' }, record.driver_key,
            ).stats.wins : 0
            const titles = data?.seasons.filter((season) => season.series === record.league).flatMap((season) =>
              season.champions?.filter((title) => title.driverId === record.driver_key).map((title) => ({
                key: `${season.key}:${title.classKey ?? ''}`,
                label: [season.name, title.classLabel, 'Champion'].filter(Boolean).join(' · '),
              })) ?? [],
            )
            return <li key={record.league}>
              <span>{leagueNames[record.league]}</span>
              {wins > 0 && <span className="public-driver-wins" role="img" aria-label={`${wins} race ${wins === 1 ? 'win' : 'wins'}`}>
                <span className="public-driver-win-sticker" aria-hidden="true">W</span>
                <span aria-hidden="true">×{wins}</span>
              </span>}
              {titles?.map(({ key, label }) => <details className="public-driver-title" key={key}>
                <summary aria-label={label}>
                  <span aria-hidden="true">🏆</span>
                  <span className="public-driver-title-label" aria-hidden="true">{label}</span>
                </summary>
              </details>)}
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
