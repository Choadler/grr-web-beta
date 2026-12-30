import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LeagueNav } from '../components/league/LeagueNav'
import { LeaguePhotoRails } from '../components/league/LeaguePhotoRails'
import { EmptyState, ErrorState, LoadingState } from '../components/league/States'
import { useLeagueStatus } from '../services/leagueStatus'
import { loadGrRxRally, loadGrRxSportingCode } from '../services/grrxRally'
import type { GrRxPublicState } from '../types/grrxRally'

const rallyLinks = [
  { label: 'GRRx Rally Home', href: '/grrx-rally' },
  { label: 'Sporting Code', href: '/grrx-rally/rules' },
  { label: 'Schedule', href: '/grrx-rally/schedule' },
  { label: 'Standings', href: '/grrx-rally/standings' },
  { label: 'Race Results', href: '/grrx-rally/results' },
]

function RallyShell({ title, eyebrow = 'GRRx Rally', children }: { title: string; eyebrow?: string; children: React.ReactNode }) {
  const active = useLeagueStatus().isActive('grrx-rally')
  return <>
    {active && <LeagueNav label="GRRx Rally" items={rallyLinks} />}
    <header className="page-hero page-hero--grrx-rally page-hero--compact">
      <div className="container"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div>
    </header>
    {active && <LeaguePhotoRails league="grrx-rally" />}
    <div className="page-content page-content--compact container">
      {!active && <p className="standings-legend">GRRx Rally is currently inactive. Historical schedules and results remain available.</p>}
      {children}
    </div>
  </>
}

function useRallyPage() {
  const [params, setParams] = useSearchParams()
  const seasonId = params.get('season') ?? undefined
  const [retry, setRetry] = useState(0)
  const requestKey = `${seasonId ?? 'current'}-${retry}`
  const [result, setResult] = useState<{ key: string; state?: GrRxPublicState; error?: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadGrRxRally(controller.signal, seasonId).then((state) => setResult({ key: requestKey, state })).catch((reason: unknown) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, error: reason instanceof Error ? reason.message : 'GRRx Rally data is temporarily unavailable.' })
    })
    return () => controller.abort()
  }, [requestKey, seasonId])
  const state = result?.key === requestKey ? result.state ?? null : null
  const error = result?.key === requestKey ? result.error ?? '' : ''
  const seasonSelector = state && state.seasons.length > 1 ? <label className="season-selector grrx-season-selector">
    <span>Select season</span>
    <select aria-label="Select GRRx Rally season" value={state.season.id} onChange={(event) => {
      const next = new URLSearchParams(params)
      if (state.seasons.find((season) => season.id === event.target.value)?.status === 'active') next.delete('season')
      else next.set('season', event.target.value)
      next.delete('event')
      setParams(next)
    }}>
      {state.seasons.map((season) => <option value={season.id} key={season.id}>{season.name}{season.status === 'active' ? ' — Current' : ''}</option>)}
    </select>
  </label> : null
  return { state, error, retry: () => setRetry((value) => value + 1), seasonSelector, params, setParams }
}

function noPublicSeason(error: string) {
  return error === 'GRRx Rally has no public season yet.'
}

export function GrRxRallyHomePage() {
  const { state, error, retry } = useRallyPage()
  return <RallyShell title="GRRx Rally">
    {noPublicSeason(error) ? <EmptyState title="No GRRx Rally season has been published yet." message="Season details will appear here after an administrator publishes a Rally season." /> : error ? <ErrorState message={error} onRetry={retry} /> : !state ? <LoadingState label="Loading GRRx Rally…" /> : <>
      <div className="grrx-intro-card">
        <p className="eyebrow">Grassroots Racing Rally</p>
        <h2>{state.season.name}</h2>
        <p>Explore the season schedule, championship table, and published race results.</p>
        <div className="grrx-home-links">
          <Link className="button" to="/grrx-rally/schedule">View schedule</Link>
          <Link className="button button--secondary" to="/grrx-rally/standings">View standings</Link>
          <Link className="button button--secondary" to="/grrx-rally/results">View race results</Link>
        </div>
      </div>
      {!state.schedule.length && <EmptyState title="No GRRx Rally events are scheduled yet." message="A schedule will appear here after an administrator publishes the season calendar." />}
      {state.standings.length > 0 && <section className="grrx-panel">
        <div className="section-heading"><p className="eyebrow">Championship</p><h2>Standings Leaders</h2><Link to="/grrx-rally/standings">Full standings →</Link></div>
        <ol className="grrx-leader-list">{state.standings.slice(0, 5).map((row) => <li key={row.driverKey}><span>{row.rank}</span><strong>{row.driverName}</strong><em>{row.points} pts</em></li>)}</ol>
      </section>}
      {state.events.at(-1) && <section className="grrx-panel grrx-latest-results"><div><p className="eyebrow">Latest published event</p><h2>{state.events.at(-1)?.name}</h2><p>{state.events.at(-1)?.track} · {state.events.at(-1)?.date} · Winner: {state.events.at(-1)?.winner}</p></div><Link className="button button--secondary" to={`/grrx-rally/results?season=${encodeURIComponent(state.season.id)}&event=${encodeURIComponent(state.events.at(-1)!.id)}`}>Explore results</Link></section>}
    </>}
  </RallyShell>
}

export function GrRxRallyRulesPage() {
  const active = useLeagueStatus().isActive('grrx-rally')
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ retry: number; content?: string; error?: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadGrRxSportingCode(controller.signal).then((content) => setResult({ retry, content })).catch((reason: unknown) => {
      if (!controller.signal.aborted) setResult({ retry, error: reason instanceof Error ? reason.message : 'The GRRx Rally Sporting Code is temporarily unavailable.' })
    })
    return () => controller.abort()
  }, [retry])
  const current = result?.retry === retry ? result : null
  const sportingCode = current?.content ?? null
  const error = current?.error ?? ''
  return <RallyShell title="GRRx Rally Sporting Code" eyebrow="Rules and competition procedures">
    {error ? <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} /> : sportingCode === null ? <LoadingState label="Loading the GRRx Rally Sporting Code…" /> : !sportingCode.trim()
      ? <EmptyState title="The GRRx Rally Sporting Code has not been published yet." message={active ? 'Official rules will be shown here after an administrator publishes them.' : 'Historical sporting code content will remain available here when published.'} />
      : <article className="grrx-sporting-code">{sportingCode.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph.split('\n').map((line, lineIndex) => <span key={lineIndex}>{lineIndex > 0 && <br />}{line}</span>)}</p>)}</article>}
  </RallyShell>
}

export function GrRxRallySchedulePage() {
  const { state, error, retry, seasonSelector } = useRallyPage()
  return <RallyShell title="GRRx Rally Schedule" eyebrow="Events, tracks, and event formats">
    {seasonSelector}
    {noPublicSeason(error) ? <EmptyState title="No GRRx Rally season has been published yet." /> : error ? <ErrorState message={error} onRetry={retry} /> : !state ? <LoadingState label="Loading GRRx Rally schedule…" /> : !state.schedule.length
      ? <EmptyState title="No events are scheduled for this season." />
      : <div className="grrx-table-wrap"><table className="data-table grrx-table"><caption>{state.season.name} schedule</caption><thead><tr>
        <th scope="col">Round</th><th scope="col">Date</th><th scope="col">Event</th><th scope="col">Track</th><th scope="col">Race type</th><th scope="col">Format</th><th scope="col">Status</th><th scope="col">Winner</th><th scope="col">Results</th>
      </tr></thead><tbody>{state.schedule.map((event) => <tr key={event.id}>
        <td>{event.round}</td><td>{event.date}</td><td>{event.name}</td><td>{event.track}{event.trackConfig ? ` · ${event.trackConfig}` : ''}</td>
        <td><span className="grrx-type-badge">{event.raceType === 'heat' ? 'Heat Racing' : 'Standard Race'}</span></td>
        <td>{event.format.sessions.map((session) => session.name).join(' → ') || 'Format pending'}</td>
        <td>{event.status}</td><td>{event.winner}</td>
        <td>{['provisional', 'official'].includes(event.status) && <Link to={event.resultsUrl}>Results</Link>}</td>
      </tr>)}</tbody></table></div>}
  </RallyShell>
}

export function GrRxRallyStandingsPage() {
  const { state, error, retry, seasonSelector } = useRallyPage()
  return <RallyShell title="GRRx Rally Standings" eyebrow="Championship table">
    {seasonSelector}
    {noPublicSeason(error) ? <EmptyState title="No GRRx Rally season has been published yet." /> : error ? <ErrorState message={error} onRetry={retry} /> : !state ? <LoadingState label="Loading GRRx Rally standings…" /> : !state.standings.length
      ? <EmptyState title="Championship standings will appear after the first scored event." />
      : <div className="grrx-table-wrap"><table className="data-table grrx-table"><caption>{state.season.name} driver standings</caption><thead><tr>
        <th scope="col">Pos</th><th scope="col">Driver</th><th scope="col">Points</th><th scope="col">Events</th><th scope="col">Feature starts</th><th scope="col">Feature wins</th><th scope="col">Heat wins</th><th scope="col">Podiums</th><th scope="col">Poles</th><th scope="col">Fastest laps</th>
      </tr></thead><tbody>{state.standings.map((row) => <tr key={row.driverKey}>
        <td>{row.rank}</td><th scope="row">{row.driverName}</th><td><strong>{row.points}</strong></td><td>{row.eventsEntered}</td><td>{row.featureStarts}</td>
        <td>{row.featureWins}</td><td>{row.heatWins}</td><td>{row.podiums}</td><td>{row.poles}</td><td>{row.fastestLaps}</td>
      </tr>)}</tbody></table></div>}
  </RallyShell>
}

export function GrRxRallyResultsPage() {
  const { state, error, retry, seasonSelector, params, setParams } = useRallyPage()
  const availableEvents = useMemo(() => state?.events.filter((event) => ['provisional', 'official'].includes(event.status)) ?? [], [state])
  const selectedId = params.get('event') ?? ''
  const selected = availableEvents.find((event) => event.id === selectedId) ?? availableEvents.at(-1)
  useEffect(() => {
    if (selected && selected.id !== selectedId) {
      const next = new URLSearchParams(params)
      next.set('event', selected.id)
      setParams(next, { replace: true })
    }
  }, [params, selected, selectedId, setParams])
  return <RallyShell title="GRRx Rally Race Results" eyebrow="Session classifications and event points">
    {seasonSelector}
    {noPublicSeason(error) ? <EmptyState title="No GRRx Rally season has been published yet." /> : error ? <ErrorState message={error} onRetry={retry} /> : !state ? <LoadingState label="Loading GRRx Rally results…" /> : !availableEvents.length
      ? <EmptyState title="No GRRx Rally results have been published yet." message="Provisional and official session results will appear here after an event is scored." />
      : <>
        <label className="season-selector grrx-event-selector"><span>Select event</span><select value={selected?.id ?? ''} onChange={(event) => {
          const next = new URLSearchParams(params)
          next.set('event', event.target.value)
          setParams(next)
        }}>{availableEvents.map((event) => <option key={event.id} value={event.id}>{event.name} · {event.track} · {event.date}</option>)}</select></label>
        {selected && <>
          <section className="grrx-event-heading"><div><p className="eyebrow">{selected.status} · {selected.raceType === 'heat' ? 'Heat Racing' : 'Standard Race'}</p><h2>{selected.name}</h2><p>{selected.track}{selected.trackConfig ? ` · ${selected.trackConfig}` : ''} · {selected.date}</p></div>
            <div className="grrx-session-flow" aria-label="Configured session order">{selected.sessions.map((session, index) => <span key={session.key}>{index > 0 && <b aria-hidden="true">→</b>}<em>{session.label}</em></span>)}</div>
          </section>
          {selected.sessions.filter((session) => session.rows.length > 0).map((session) => <section className="grrx-panel" key={session.key}>
            <div className="section-heading"><div><p className="eyebrow">{session.role}</p><h2>{session.label}</h2></div><span className="grrx-session-status">{session.status}</span></div>
            <div className="grrx-table-wrap"><table className="data-table grrx-table"><caption>{session.label} results</caption><thead><tr>
              <th scope="col">Pos</th><th scope="col">Driver</th><th scope="col">Start</th><th scope="col">Laps</th><th scope="col">Status</th><th scope="col">Advancement</th><th scope="col">Progression pts</th><th scope="col">Championship pts</th>
            </tr></thead><tbody>{session.rows.map((row, index) => <tr key={`${row.driverKey}-${index}`}>
              <td>{row.position ?? '—'}</td><th scope="row">{row.driver}</th><td>{row.start ?? '—'}</td><td>{row.laps ?? 0}</td><td>{row.status}</td>
              <td>{row.advancementStatus === 'advancing' ? `Advancing${row.advancesTo?.length ? ` to ${row.advancesTo.join(', ')}` : ''}` : row.advancementStatus === 'eliminated' ? 'Eliminated' : '—'}</td>
              <td>{row.progressionPoints ?? 0}</td><td>{row.championshipPoints ?? 0}</td>
            </tr>)}</tbody></table></div>
          </section>)}
          {selected.eventPoints.length > 0 && <section className="grrx-panel"><div className="section-heading"><div><p className="eyebrow">{selected.scoringStrategy} scoring</p><h2>Event Points</h2></div></div>
            <div className="grrx-points-cards">{selected.eventPoints.map((driver) => <article className="grrx-points-card" key={driver.driverKey}>
              <div><strong>{driver.driverName}</strong><b>{driver.totalPoints} pts</b></div>
              <dl>{selected.sessions.filter((session) => driver.sessions[session.key]).map((session) => <div key={session.key}><dt>{session.label}</dt><dd>{driver.sessions[session.key]?.championshipPoints ?? 0} championship · {driver.sessions[session.key]?.progressionPoints ?? 0} progression{driver.sessions[session.key]?.bonusPoints ? ` · ${driver.sessions[session.key]?.bonusPoints} bonus` : ''}{driver.sessions[session.key]?.manualAdjustment ? ` · ${driver.sessions[session.key]?.manualAdjustment} adjustment` : ''}</dd></div>)}
                {driver.eventAdjustment ? <div><dt>Event adjustment</dt><dd>{driver.eventAdjustment > 0 ? '+' : ''}{driver.eventAdjustment}</dd></div> : null}</dl>
            </article>)}</div>
          </section>}
          <p className="grrx-results-note">A heat win is shown as a session result. Event starts and championship points follow the configured event scoring rules.</p>
        </>}
      </>}
  </RallyShell>
}
