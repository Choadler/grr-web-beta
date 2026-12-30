import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DriverProfileLink } from '../components/DriverProfileLink'
import { DataTable } from '../components/league/DataTable'
import { LeagueCountdown } from '../components/league/LeagueCountdown'
import { DiscordCallout, LeagueBrief, LeagueHero, LinkGrid } from '../components/league/LeagueLanding'
import { LeagueNav } from '../components/league/LeagueNav'
import { easternRaceTime } from '../utils/raceTime'
import { LeaguePhotoRails } from '../components/league/LeaguePhotoRails'
import { EmptyState, ErrorState, LoadingState } from '../components/league/States'
import { useLeagueStatus } from '../services/leagueStatus'
import { loadGrRxRally, loadGrRxSportingCode } from '../services/grrxRally'
import type { GrRxPublicState } from '../types/grrxRally'

const calendar = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

function raceDate(event: Pick<GrRxPublicState['schedule'][number], 'date' | 'time' | 'timezone'>) {
  const date = new Date(event.date + 'T00:00:00Z')
  const time = new Date('2000-01-01T' + event.time + 'Z')
  const day = Number.isFinite(+date) ? calendar.format(date) : 'Date pending'
  // Display the configured wall clock with its original zone, independent of the viewer's locale.
  const zone = event.timezone === 'America/New_York' ? 'ET' : event.timezone
  return event.time && Number.isFinite(+time) ? [day, clock.format(time), zone].filter(Boolean).join(' ') : day
}

function winners(event: Pick<GrRxPublicState['schedule'][number], 'winner' | 'winners'>) {
  return event.winners.length > 1 ? event.winners.map(row => row.session + ' · ' + row.driver).join(' / ') : event.winner
}

function RallyDriver({ name, driverKey }: { name: string; driverKey: string }) {
  return Number(driverKey) > 0 ? <DriverProfileLink name={name} /> : name
}

function useRallyLink() {
  const [params] = useSearchParams()
  const season = params.get('season')
  return (page = '') => '/grrx-rally' + page + (season ? '?season=' + encodeURIComponent(season) : '')
}

function RallyBanner({ state }: { state: GrRxPublicState }) {
  const next = state.schedule.find(row => row.status === 'scheduled')
  if (!next || state.season.status !== 'active' || state.season.isComplete) return null
  const detail = ['Round ' + next.round, next.track !== next.name && next.track, raceDate(next)].filter(Boolean).join(' · ')
  // LeagueCountdown uses Eastern wall time. For other zones or unknown start times show the published date directly.
  const canCountDown = next.time && next.timezone === 'America/New_York' && Number.isFinite(easternRaceTime(next.date, next.time))
  return <aside className="league-race-banner">
    {canCountDown ? <LeagueCountdown variant="banner" leagueLabel="GRRx Rally"
      schedule={[{ date: next.date, track: next.name, time: next.time ?? undefined, detail }]} />
      : <div className="league-countdown league-countdown--banner"><div className="league-countdown__race">
        <span>Next GRRx Rally race</span><em>{next.name}</em><span>{detail}</span>
      </div></div>}
  </aside>
}

type ShellProps = {
  title: string
  eyebrow?: string
  home?: GrRxPublicState | null
  seasonSelector?: React.ReactNode
  children: React.ReactNode
}

function RallyShell({ title, eyebrow = 'GRRx Rally', home, seasonSelector, children }: ShellProps) {
  const active = useLeagueStatus().isActive('grrx-rally')
  const link = useRallyLink()
  const rallyLinks = [
    { label: 'GRRx Rally Home', href: link() },
    { label: 'Sporting Code', href: link('/rules') },
    { label: 'Schedule', href: link('/schedule') },
    { label: 'Standings', href: link('/standings') },
    { label: 'Race Results', href: link('/results') },
  ]
  const landing = home !== undefined
  const hero = { league: 'grrx-rally', title, eyebrow, compact: !landing } as const
  return <>
    {active && <LeagueNav label="GRRx Rally" items={rallyLinks} />}
    {active && home && <RallyBanner state={home} />}
    {active && landing
      ? <LeaguePhotoRails league="grrx-rally" renderHero={photo => <LeagueHero {...hero} image={photo?.imageUrl} />} />
      : <><LeagueHero {...hero} />{active && <LeaguePhotoRails league="grrx-rally" />}</>}
    <div className={landing ? 'page-content container' : 'page-content page-content--compact container grrx-content'}>
      {!active && <div className="grrx-content"><aside className="grrx-archive">GRRx Rally is currently inactive. Historical records remain available.
        <nav aria-label="Rally archives">{rallyLinks.map(item => <Link key={item.href} to={item.href}>{item.label}</Link>)}</nav>
      </aside></div>}
      {seasonSelector && <div className="grrx-content">{seasonSelector}</div>}
      {landing && active && <LinkGrid links={rallyLinks.slice(1)} />}
      {children}
      {landing && active && <DiscordCallout />}
    </div>
  </>
}

function useRallyPage() {
  const [params, setParams] = useSearchParams()
  const seasonId = params.get('season') ?? undefined
  const [retry, setRetry] = useState(0)
  const requestKey = JSON.stringify([seasonId, retry])
  const [result, setResult] = useState<{ key: string; state?: GrRxPublicState; error?: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadGrRxRally(controller.signal, seasonId).then((state) => {
      if (controller.signal.aborted) return
      if (!state.season || ![state.seasons, state.schedule, state.standings, state.events].every(Array.isArray)) throw new Error()
      setResult({ key: requestKey, state })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, error: reason instanceof Error && (noPublicSeason(reason.message) || reason.message === 'That GRRx Rally season is not publicly available.')
        ? reason.message : 'GRRx Rally data is temporarily unavailable. Please try again.' })
    })
    return () => controller.abort()
  }, [requestKey, seasonId])
  const state = result?.key === requestKey ? result.state ?? null : null
  const error = result?.key === requestKey ? result.error ?? '' : ''
  const seasonSelector = error && seasonId ? <Link className="button button--secondary" to="?">Return to current season</Link>
    : state && state.seasons.length > 1 ? <label className="season-selector grrx-season-selector">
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
  return error === 'GRRx Rally has no public season yet.' || error === 'GRRx Rally does not have a public season yet.'
}

export function GrRxRallyHomePage() {
  const { state, error, retry, seasonSelector } = useRallyPage()
  const link = useRallyLink()
  const latest = state?.events.at(-1)
  const archived = state?.season.status === 'archived'
  const primary = latest?.sessions.filter(session => session.primaryEvent)
  const features = (primary?.length ? primary : latest?.sessions.filter(session => session.role === 'feature'))
    ?.filter(session => session.rows.length)
  const eyebrow = state ? (archived ? 'Archive · ' : '') + state.season.name : 'Grassroots Racing'
  return <RallyShell title="GRRx Rally" eyebrow={eyebrow} home={state} seasonSelector={seasonSelector}>
    {noPublicSeason(error) ? <EmptyState title="No GRRx Rally season has been published yet." message="Season details will appear here after an administrator publishes a Rally season." /> : error ? <ErrorState message={error} onRetry={retry} /> : !state ? <LoadingState label="Loading GRRx Rally…" /> : <>
      {!state.schedule.length && <EmptyState title="No GRRx Rally events are scheduled yet." message="A schedule will appear here after an administrator publishes the season calendar." />}
      <section className="league-brief-grid" aria-label={state.season.name + ' report'}>
        <LeagueBrief eyebrow={archived ? 'Season archive' : 'Current report'} title="Standings Snapshot" href={link('/standings')} linkLabel="Full standings">
          {!state.standings.length ? <p>No championship results have been published for this season.</p> :
            <ol className="league-brief__list">{state.standings.slice(0, 5).map(row => <li key={row.driverKey}>
              <span className="league-brief__position">{row.rank}</span>
              <strong><RallyDriver name={row.driverName} driverKey={row.driverKey} /></strong>
              <span>{row.points} pts</span>
            </li>)}</ol>}
        </LeagueBrief>
        <LeagueBrief eyebrow={latest ? 'Most recent event · ' + latest.status : 'Most recent event'} title="Last Race Results"
          href={latest ? '/grrx-rally/results?' + new URLSearchParams({ season: state.season.id, event: latest.id }) : link('/results')}
          linkLabel="Full results">
          {!latest ? <p>No published race results yet.</p> : <>
            <p className="league-brief__event">{latest.name} · {latest.track} · {raceDate(latest)}</p>
            {!features?.length && winners(latest) !== '—' && <p>{latest.winners.length > 1 ? 'Winners' : 'Winner'} · {winners(latest)}</p>}
            {features?.map(session => <div className="league-brief__group" key={session.key}>
              <h3>{session.label}</h3>
              <ol className="league-brief__list">{session.rows.slice(0, 5).map(row => <li key={row.driverKey}>
                <span className="league-brief__position">{row.position ?? '—'}</span>
                <strong><RallyDriver name={row.driver} driverKey={row.driverKey} /></strong>
                <span>{row.championshipPoints} pts</span>
              </li>)}</ol>
            </div>)}
          </>}
        </LeagueBrief>
      </section>
    </>}
  </RallyShell>
}

export function GrRxRallyRulesPage() {
  const active = useLeagueStatus().isActive('grrx-rally')
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ retry: number; content?: string; error?: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadGrRxSportingCode(controller.signal).then((content) => { if (!controller.signal.aborted) setResult({ retry, content }) }).catch(() => {
      if (!controller.signal.aborted) setResult({ retry, error: 'The GRRx Rally Sporting Code is temporarily unavailable.' })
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
      : <section className="grrx-schedule"><h2>{state.season.name} schedule</h2>
        {state.schedule.map(event => <article className="cup-race grrx-race" key={event.id}>
          <div className="cup-race__date"><small>Round {event.round}</small><strong>{raceDate(event)}</strong></div>
          <div><small>{event.raceType === 'heat' ? 'Heat Racing' : 'Standard Race'} · {event.status.replaceAll('-', ' ')}</small>
            <h3>{event.name}</h3><p>{event.track}{event.trackConfig ? ` · ${event.trackConfig}` : ''}</p></div>
          <div className="cup-race__info">
            <small>Session order</small>
            <p>{event.format.sessions?.map(session => session.name).join(' → ') || 'Format pending'}</p>
            {winners(event) !== '—' && <p>{event.winners.length > 1 ? 'Winners' : 'Winner'} · {winners(event)}</p>}
          </div>
          {['provisional', 'official'].includes(event.status) && <Link className="button button--secondary" aria-label={'Results for ' + event.name} to={event.resultsUrl}>Results →</Link>}
        </article>)}
      </section>}
  </RallyShell>
}

export function GrRxRallyStandingsPage() {
  const { state, error, retry, seasonSelector } = useRallyPage()
  return <RallyShell title="GRRx Rally Standings" eyebrow="Championship table">
    {seasonSelector}
    {noPublicSeason(error) ? <EmptyState title="No GRRx Rally season has been published yet." /> : error ? <ErrorState message={error} onRetry={retry} /> : !state ? <LoadingState label="Loading GRRx Rally standings…" /> : !state.standings.length
      ? <EmptyState title="Championship standings will appear after the first scored event." />
      : <section className="grrx-schedule">
        <h2>{state.season.name} driver standings</h2>
        <DataTable className="grrx-table" caption={state.season.name + ' driver standings'} stickyColumn={1}
        columns={['Pos', 'Driver', 'Points', 'Events', 'Feature starts', 'Feature wins', 'Heat wins', 'Podiums', 'Poles', 'Fastest laps']}>
        {state.standings.map((row) => <tr key={row.driverKey}>
        <td>{row.rank}</td><th className="table-name-cell" scope="row"><RallyDriver name={row.driverName} driverKey={row.driverKey} /></th><td><strong>{row.points}</strong></td><td>{row.eventsEntered}</td><td>{row.featureStarts}</td>
        <td>{row.featureWins}</td><td>{row.heatWins}</td><td>{row.podiums}</td><td>{row.poles}</td><td>{row.fastestLaps}</td>
      </tr>)}</DataTable></section>}
  </RallyShell>
}

export function GrRxRallyResultsPage() {
  const { state, error, retry, seasonSelector, params, setParams } = useRallyPage()
  const availableEvents = useMemo(() => state?.events.filter((event) => ['provisional', 'official'].includes(event.status)) ?? [], [state])
  const selectedId = params.get('event') ?? ''
  const selected = availableEvents.find((event) => event.id === selectedId) ?? availableEvents.at(-1)
  const classified = selected?.sessions.filter(session => session.rows.length > 0) ?? []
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
        }}>{availableEvents.map((event) => <option key={event.id} value={event.id}>R{event.round} · {event.name}</option>)}</select></label>
        {selected && <>
          <section className="grrx-event-heading"><div><p className="eyebrow">{selected.status} · {selected.raceType === 'heat' ? 'Heat Racing' : 'Standard Race'}</p><h2>{selected.name}</h2><p>{selected.track}{selected.trackConfig ? ` · ${selected.trackConfig}` : ''} · {raceDate(selected)}</p></div>
            <ol className="grrx-session-flow" aria-label="Configured session order">{selected.sessions.map((session, index) => <li key={session.key}>{index > 0 && <b aria-hidden="true">→</b>}{session.label}</li>)}</ol>
          </section>
          {!classified.length && <EmptyState title="No session results are available for this event." />}
          {classified.map((session) => <section className="grrx-panel" key={session.key}>
            <div className="grrx-panel-heading"><div>{session.role !== session.label.toLowerCase() && <p className="eyebrow">{session.role}</p>}<h2>{session.label}</h2></div><span className="grrx-session-status">{session.status}</span></div>
            <DataTable className="grrx-table grrx-table--session" caption={session.label + ' results'} stickyColumn={1}
              columns={['Pos', 'Driver', 'Start', 'Laps', 'Status', 'Advancement', 'Progression pts', 'Championship pts']}>
              {session.rows.map((row, index) => <tr key={`${row.driverKey}-${index}`}>
              <td>{row.position ?? '—'}</td><th className="table-name-cell" scope="row"><RallyDriver name={row.driver} driverKey={row.driverKey} /></th><td>{row.start ?? '—'}</td><td>{row.laps ?? 0}</td>
              <td>{row.status.toUpperCase()}{row.fastestLap && <small className="grrx-fastest">Fastest lap</small>}</td>
              <td>{row.advancementStatus === 'advancing' ? `Advancing${row.advancesTo?.length ? ` to ${row.advancesTo.join(', ')}` : ''}` : row.advancementStatus === 'eliminated' ? 'Eliminated' : '—'}</td>
              <td>{row.progressionPoints ?? 0}</td><td>{row.championshipPoints ?? 0}</td>
            </tr>)}</DataTable>
          </section>)}
          {selected.eventPoints.length > 0 && <section className="grrx-panel"><div className="grrx-panel-heading"><div><p className="eyebrow">{selected.scoringStrategy.replaceAll('-', ' ')} scoring</p><h2>Event Points</h2></div></div>
            <div className="grrx-points-cards">{selected.eventPoints.map((driver) => <article className="grrx-points-card" key={driver.driverKey}>
              <div><strong>{driver.driverName}</strong><b>{driver.totalPoints} pts</b></div>
              <dl>{selected.sessions.filter((session) => driver.sessions?.[session.key]).map((session) => <div key={session.key}><dt>{session.label}</dt><dd>{driver.sessions[session.key]?.championshipPoints ?? 0} championship · {driver.sessions[session.key]?.progressionPoints ?? 0} progression{driver.sessions[session.key]?.bonusPoints ? ` · ${driver.sessions[session.key]?.bonusPoints} bonus` : ''}{driver.sessions[session.key]?.manualAdjustment ? ` · ${driver.sessions[session.key]?.manualAdjustment} adjustment` : ''}</dd></div>)}
                {driver.eventAdjustment ? <div><dt>Event adjustment</dt><dd>{driver.eventAdjustment > 0 ? '+' : ''}{driver.eventAdjustment}</dd></div> : null}</dl>
            </article>)}</div>
          </section>}
          <p className="grrx-results-note">A heat win is shown as a session result. Event starts and championship points follow the configured event scoring rules.</p>
        </>}
      </>}
  </RallyShell>
}
