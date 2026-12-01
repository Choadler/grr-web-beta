import { useEffect, useState } from 'react'
import { loadDriverComparisonData } from '../services/driverComparison'
import { calculateDriverHistory, driverKey } from '../services/driverComparisonStats'
import { driverHistory, leagueNames } from '../services/memberAccount'
import type { DriverRecord } from '../services/memberAccount'
import type { ComparisonDataset, ComparisonSeries } from '../types/driverComparison'

export function MemberDriverStats({ links }: { links: DriverRecord[] }) {
  const [history, setHistory] = useState<ComparisonDataset | 'unavailable'>()
  const hasLinks = links.length > 0

  useEffect(() => {
    if (!hasLinks) return
    const controller = new AbortController()
    void loadDriverComparisonData(controller.signal)
      .then((dataset) => { if (!controller.signal.aborted) setHistory(dataset) })
      .catch(() => { if (!controller.signal.aborted) setHistory('unavailable') })
    return () => controller.abort()
  }, [hasLinks])

  return <section className="member-panel member-driver-stats" aria-labelledby="member-driver-stats-title">
    <h2 id="member-driver-stats-title">My Driver Stats</h2>
    {!hasLinks ? <p>Your stats will appear here when a driver record is linked.</p> :
      history === 'unavailable' ? <p role="status">Driver stats are temporarily unavailable.</p> :
      !history ? <p role="status">Loading race history…</p> :
      <div className="member-stats-grid">{links.map((link) => {
        const { stats, races } = calculateDriverHistory(
          history, { key: driverKey(link.name), name: link.name, starts: 0 },
          { series: link.league as ComparisonSeries, season: 'all' }, link.driver_key,
        )
        const latest = races[0]
        const metrics = [
          ['Starts', stats.starts], ['Wins', stats.wins],
          ['Podiums', stats.podiums], ['Avg. finish', stats.averageFinish?.toFixed(1) ?? '—'],
        ]
        return <article className="member-stats-league" key={link.league}>
          <h3>{leagueNames[link.league]}</h3>
          {stats.starts > 0 ? <>
            {link.league === 'gt' && <p className="member-stats-caption">Finishes and wins are by class.</p>}
            <dl>{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {latest && <p className="member-stats-latest">
              Latest race <a href={latest.race.resultsUrl}>{latest.race.track || 'View results'}</a>
              {latest.result.finish > 0 && <span>P{latest.result.finish}</span>}
            </p>}
          </> : <p>No published race results for this linked record yet.</p>}
          <a href={driverHistory(link.name)}>Open driver history</a>
        </article>
      })}</div>}
  </section>
}
