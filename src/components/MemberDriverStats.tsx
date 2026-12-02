import { useEffect, useState } from 'react'
import { loadDriverComparisonData } from '../services/driverComparison'
import { calculateDriverHistory, driverKey } from '../services/driverComparisonStats'
import { driverHistory, leagueNames } from '../services/memberAccount'
import type { DriverRecord } from '../services/memberAccount'
import type { ComparisonDataset, ComparisonSeries } from '../types/driverComparison'

const raceDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const statNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const average = (value: number | null) => value === null ? 'Unavailable' : statNumber.format(value)

export function MemberDriverStats({ links, publicProfile = false }: { links: DriverRecord[]; publicProfile?: boolean }) {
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

  return <section className={publicProfile ? 'member-panel member-driver-stats public-driver-stats' : 'member-panel member-driver-stats'} aria-labelledby="member-driver-stats-title">
    <h2 id="member-driver-stats-title">{publicProfile ? 'Career Stats' : 'My Driver Stats'}</h2>
    {!hasLinks ? <p>Your stats will appear here when a driver record is linked.</p> :
      history === 'unavailable' ? <p role="status">Driver stats are temporarily unavailable.</p> :
      !history ? <p role="status">Loading race history…</p> :
      <div className="member-stats-grid">{links.map((link) => {
        const { stats, races } = calculateDriverHistory(
          history, { key: driverKey(link.name), name: link.name, starts: 0 },
          { series: link.league as ComparisonSeries, season: 'all' }, link.driver_key,
        )
        const league = leagueNames[link.league]
        const finishLabel = link.league === 'gt' ? 'Class finish' : 'Finish'
        const metrics = [
          ['Starts', stats.starts], ['Wins', stats.wins],
          ['Podiums', stats.podiums], [link.league === 'gt' ? 'Avg. class finish' : 'Avg. finish', average(stats.averageFinish)],
        ]
        const details = [
          ['Best finish', stats.bestFinish ?? 'Unavailable'], ['Top 5s', stats.top5],
          ['Top 10s', stats.top10], ['Poles', stats.poles], ['Laps led', stats.lapsLed],
          ['Avg. start', average(stats.averageStart)],
        ]
        return <article className="member-stats-league" key={link.league}>
          <header className="member-stats-heading">
            <h3>{league}</h3>
            <p>Career results{link.league === 'gt' && ' · Finishes by class'}</p>
          </header>
          {stats.starts > 0 ? <>
            <dl className="member-stats-metrics">{metrics.map(([label, value]) =>
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            )}</dl>
            <div className="member-stats-recent">
              <h4>Recent results</h4>
              <ul>
                {races.slice(0, 3).map(({ race, result }) => {
                  const date = new Date(race.date)
                  return <li key={race.key}>
                    <div>
                      <a href={race.resultsUrl}>{race.track || 'Race results'}</a>
                      <p>{Number.isFinite(date.getTime()) && <><time dateTime={race.date}>{raceDate.format(date)}</time> · </>}{race.seasonName}{result.className && ' · ' + result.className}</p>
                    </div>
                    <span className="member-stats-position"><span>{finishLabel}</span> <strong>{result.finish > 0 ? result.finish : 'Unavailable'}</strong></span>
                  </li>
                })}
              </ul>
            </div>
            <details className="member-stats-details">
              <summary>More career stats</summary>
              <dl className="member-stats-metrics">{details.map(([label, value]) =>
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              )}</dl>
            </details>
          </> : <p>No published race results for this linked record yet.</p>}
          <a className="member-stats-history" href={driverHistory(link.name) + '&series=' + encodeURIComponent(link.league)}>Open {league} in Driver Search</a>
        </article>
      })}</div>}
  </section>
}
