import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { RaceEvent, RaceEventsLoader } from '../../types/league'
import { loadStandingsGroups, type StandingsGroup, type StandingsSource } from '../../services/standingsPresentation'

type Props = {
  standings: StandingsSource[]
  results: RaceEventsLoader
  standingsHref: string
  resultsHref: string
  multiClass?: boolean
}

export function LeagueOverview({
  standings,
  results,
  standingsHref,
  resultsHref,
  multiClass = false,
}: Props) {
  const [standingsGroups, setStandingsGroups] = useState<StandingsGroup[]>()
  const [latestRace, setLatestRace] = useState<RaceEvent | null>()
  const [raceError, setRaceError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void loadStandingsGroups(standings, controller.signal).then(groups => {
      if (!controller.signal.aborted) setStandingsGroups(groups)
    })
    void results(controller.signal).then(result => {
      if (!controller.signal.aborted) { setLatestRace(result.events.at(-1) ?? null); setRaceError(false) }
    }).catch(() => {
      if (!controller.signal.aborted) { setLatestRace(null); setRaceError(true) }
    })
    return () => controller.abort()
  }, [results, standings])

  const rowLimit = multiClass ? 3 : 5
  const sessions = multiClass
    ? (latestRace?.sessions.filter((session) => session.label !== 'Overall') ?? [])
    : (latestRace?.sessions.slice(0, 1) ?? [])

  return (
    <section className="league-brief-grid" aria-label="Current league report">
      <article className="league-brief">
        <div className="league-brief__heading">
          <div>
            <p className="eyebrow">Current report</p>
            <h2>Standings Snapshot</h2>
          </div>
          <Link to={standingsHref}>Full standings</Link>
        </div>
        <div className={multiClass ? 'league-brief__groups' : undefined}>
          {!standingsGroups && <p role="status">Loading standings…</p>}
          {standingsGroups?.length === 0 && <p>No classes listed for this season.</p>}
          {standingsGroups?.map((group, groupIndex) => (
            <div className="league-brief__group" key={group.label ?? groupIndex}>
              {group.label && <h3>{group.label}</h3>}
              {!group.rows.length && group.emptyMessage && <p>{group.emptyMessage}</p>}
              <ol className="league-brief__list">
                {group.rows.slice(0, rowLimit).map((row, index) => (
                  <li key={`${String(row.driver)}-${index}`}>
                    <span className="league-brief__position">{String(row.rank ?? index + 1)}</span>
                    <strong>{String(row.driver)}</strong>
                    <span>{String(row.points ?? '')} pts</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </article>

      <article className="league-brief">
        <div className="league-brief__heading">
          <div>
            <p className="eyebrow">Most recent event</p>
            <h2>Last Race Results</h2>
          </div>
          <Link to={resultsHref}>Full results</Link>
        </div>
        {latestRace === undefined && <p role="status">Loading race results…</p>}
        {latestRace === null && <p>{raceError ? 'Race results temporarily unavailable.' : 'No published race results yet.'}</p>}
        {latestRace && <p className="league-brief__event">{latestRace.label}{latestRace.official != null && (latestRace.official?' · Official Results':' · Unofficial Results')}</p>}
        <div className={multiClass ? 'league-brief__groups' : undefined}>
          {sessions.map((session) => (
            <div className="league-brief__group" key={session.id}>
              {(multiClass || session.label !== 'Overall Race Finish') && <h3>{session.label}</h3>}
              <ol className="league-brief__list">
                {session.rows.slice(0, rowLimit).map((row, index) => (
                  <li key={`${String(row.driver)}-${index}`}>
                    <span className="league-brief__position">
                      {String(row.position ?? index + 1)}
                    </span>
                    <strong>{String(row.driver)}</strong>
                    <span>
                      {row.total !== undefined
                        ? `${String(row.total)} pts`
                        : row.points !== undefined
                          ? `${String(row.points)} pts`
                          : ''}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </article>
    </section>
  )
}
