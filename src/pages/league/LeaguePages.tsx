import { useGtSeasonClasses } from '../../services/useGtSeasonClasses'
import { DriverProfileLink } from '../../components/DriverProfileLink'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CupSchedule } from '../../components/league/CupSchedule'
import { GtSchedule } from '../../components/league/GtSchedule'
import { DataTable, EmptyTableRow } from '../../components/league/DataTable'
import { CupSportingCode } from '../../components/league/CupSportingCode'
import { GtSportingCode } from '../../components/league/GtSportingCode'
import { LiveDataTable, type LiveColumn } from '../../components/league/LiveDataTable'
import { RaceResultsExplorer } from '../../components/league/RaceResultsExplorer'
import { useLeagueStatus } from '../../services/leagueStatus'
import { LeagueCountdown } from '../../components/league/LeagueCountdown'
import { LeaguePhotoRails } from '../../components/league/LeaguePhotoRails'
import { LeagueOverview } from '../../components/league/LeagueOverview'
import { LeagueNav, type LeagueNavItem } from '../../components/league/LeagueNav'
import { EmptyState } from '../../components/league/States'
import { externalLinks, leagueNavigation } from '../../config/site'

import {
  cupRaceEvents,
  cupCareer,
  cupHistoricalStats,
  cupHistory,
  cupPlayoffs,
  cupSchedule,
  cupStandings,
  gtRaceEvents,
  gtHistoricalRecords,
  gtHistoricalStats,
  gtCareer,
  gtHistory,
  gtSchedule,
  gtStandings,
  gtTeamStandings,
  indyRaceEvents,
  indySchedule,
  indyStandings,
} from '../../services/dataSources'
import type { DataLoader } from '../../types/league'
import type { TableRow } from '../../types/league'
import type { GtCareerProfile } from '../../services/dataSources'
import type { CupPlayoffPayload } from '../../services/dataSources'
import { shareGtCareerImage } from '../../utils/gtCareerExport'
import { orderSeasons } from '../../utils/seasonOrder'
import { SeasonChampionCelebration } from '../../components/league/SeasonChampionCelebration'
import type { SeasonChampionship } from '../../types/league'

const { cup: cupNav, gt: gtNav, indycar: indyNav } = leagueNavigation

const leagueConfig = {
  cup: {
    label: 'Cup Series',
    nav: cupNav,
    image: '/assets/home/cup-series.webp',
    imagePosition: 'center 56%',
    loader: cupSchedule,
  },
  gt: {
    label: 'GT League',
    nav: gtNav,
    image: '/assets/home/gt-league.webp',
    imagePosition: 'center 48%',
    loader: gtSchedule,
  },
  indycar: {
    label: 'IndyCar',
    nav: indyNav,
    image: '/assets/home/indycar.webp',
    imagePosition: 'center 57%',
    loader: indySchedule,
  },
} as const
type LeaguePageKey = keyof typeof leagueConfig
const cupOverviewStandings = [{ loader: cupStandings }]
const indyOverviewStandings = [{ loader: indyStandings }]

type GtSeasonSummary = {
  id: string
  name: string
  status: string
  isComplete: boolean | number
  champions?: { classKey: string; classLabel: string; driver: string }[]
}

type CupSeasonSummary = { id: string; name: string; status: string; isComplete: boolean | number; champion?: string; races?: number; drivers?: number }
type SeasonSummary = { id: string; name: string; status: string; isComplete: boolean | number }
const championshipSignature = (value?: SeasonChampionship) => value
  ? `${value.seasonId}:${value.seasonName}:${value.champions.map((champion) => `${champion.classKey ?? ''}:${champion.label}:${champion.driver}`).join('|')}`
  : ''
function useCupSeasons(scheduleOnly = false) {
  const [seasons, setSeasons] = useState<CupSeasonSummary[]>([])
  useEffect(() => { const controller = new AbortController(); fetch(scheduleOnly ? '/api/cup?list=schedule-seasons' : '/api/cup?list=seasons', { signal: controller.signal }).then((response) => response.ok ? response.json() : Promise.reject()).then((payload: { seasons?: CupSeasonSummary[] }) => setSeasons(payload.seasons ?? [])).catch(() => undefined); return () => controller.abort() }, [scheduleOnly])
  return orderSeasons(seasons)
}

function useGtSeasons(scheduleOnly = false) {
  const [seasons, setSeasons] = useState<GtSeasonSummary[]>([])
  useEffect(() => {
    const controller = new AbortController()
    fetch(scheduleOnly ? '/api/gt?list=schedule-seasons' : '/api/gt?list=seasons', { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Season list unavailable')))
      .then((payload: { seasons?: GtSeasonSummary[] }) => setSeasons(payload.seasons ?? []))
      .catch(() => undefined)
    return () => controller.abort()
  }, [scheduleOnly])
  return orderSeasons(seasons)
}

function PageShell({
  league,
  title,
  eyebrow,
  compact = false,
  raceBanner = true,
  tight = false,
  children,
}: {
  league: LeaguePageKey
  title: string
  eyebrow?: string
  compact?: boolean
  raceBanner?: boolean
  tight?: boolean
  showChampionship?: boolean
  children: React.ReactNode
}) {
  const config = leagueConfig[league]
  const active = useLeagueStatus().isActive(league)
  return (
    <>
      {active && <LeagueNav label={config.label} items={config.nav} />}
      {active && raceBanner && <aside className="league-race-banner">
        <LeagueCountdown
          leagueLabel={config.label}
          variant="banner"

          loader={config.loader}
        />
      </aside>}
      <header
        className={`page-hero page-hero--${league}${compact ? ' page-hero--compact' : ''}`}
        style={{
          backgroundImage: `linear-gradient(90deg, rgba(3, 8, 3, 0.9), rgba(8, 16, 8, 0.7) 52%, rgba(8, 16, 8, 0.5)), url(${config.image})`,
          backgroundPosition: config.imagePosition,
        }}
      >
        <div className="container">
          <p className="eyebrow">{eyebrow ?? config.label}</p>
          <h1>{title}</h1>
        </div>
      </header>
      {active && <LeaguePhotoRails league={league} />}
      <div
        className={`page-content${compact ? ' page-content--compact' : ''}${tight ? ' page-content--tight' : ''} container`}
      >
        {!active && <p className="standings-legend">{config.label} is currently inactive. Historical results and statistics remain available.</p>}
        {children}
      </div>
    </>
  )
}

function DiscordCallout() {
  return (
    <aside className="league-callout">
      <h2>Wanna race? Register in our Discord for free!</h2>
      <a
        className="button discord-button"
        href={externalLinks.discord}
        target="_blank"
        rel="noreferrer"
      >
        GRR Discord<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </aside>
  )
}

function LinkGrid({ links }: { links: LeagueNavItem[] }) {
  return (
    <div className="league-link-grid">
      {links.map((item) => (
        <Link key={item.href} to={item.href}>
          {item.label}
          <span aria-hidden="true">→</span>
        </Link>
      ))}
    </div>
  )
}

function GtArchiveSection() {
  const seasons = useGtSeasons().filter((season) => season.status !== 'active')
  if (!seasons.length) return <EmptyState title="No archived GT seasons are available yet." />
  return <section className="gt-archive" aria-labelledby="gt-archive-title">
    <div className="section-heading"><p className="eyebrow">Season history</p><h2 id="gt-archive-title">Past GT Seasons</h2></div>
    <div className="gt-archive-grid">
      {seasons.map((season: GtSeasonSummary) => <article className="gt-archive-card" key={season.id}>
        <div className="gt-archive-card__heading"><span>Archived season</span><h3>{season.name}</h3></div>
        <div className="gt-archive-champions" role="group" aria-label={`${season.name} champions`}>
          {season.champions?.map((champion) => <div key={champion.classKey}>
            <span>{champion.classLabel} Champion</span><strong><DriverProfileLink name={champion.driver} /></strong>
          </div>)}
        </div>
        <div className="gt-archive-links">
          <Link to={`/pages/gt-standings?season=${encodeURIComponent(season.id)}`}>Standings <span aria-hidden="true">→</span></Link>
          <Link to={`/pages/gt-schedule?season=${encodeURIComponent(season.id)}`}>Schedule <span aria-hidden="true">→</span></Link>
          <Link to={`/pages/gt-race-results?season=${encodeURIComponent(season.id)}`}>Race Results <span aria-hidden="true">→</span></Link>
        </div>
      </article>)}
    </div>
  </section>
}

export function CupLandingPage() {
  return (
    <PageShell league="cup" title="GRR Cup Series">
      <LinkGrid links={cupNav} />
      <LeagueOverview
        standings={cupOverviewStandings}
        results={cupRaceEvents}
        standingsHref="/pages/cupstandings"
        resultsHref="/pages/cup-latest-race-results"
      />
      <DiscordCallout />
    </PageShell>
  )
}
export function GtLandingPage() {
  const classes = useGtSeasonClasses()
  const standings = useMemo(() => classes?.map((item) => ({ label: item.label, loader: gtStandings(item.key) })), [classes])
  return (
    <PageShell league="gt" title="GRR GT League">
      <LinkGrid links={gtNav.slice(1)} />
      {standings ? <LeagueOverview
        standings={standings}
        results={gtRaceEvents}
        standingsHref="/pages/gt-standings"
        resultsHref="/pages/gt-race-results"
        multiClass
      /> : <p role="status">Loading league report…</p>}
      <DiscordCallout />
    </PageShell>
  )
}
export function IndyLandingPage() {
  const active = useLeagueStatus().isActive('indycar')
  return (
    <PageShell league="indycar" title="GRR IndyCar League">
      <LinkGrid links={active ? indyNav : indyNav.filter((item) => item.href !== '/pages/indycar')} />
      {active && <LeagueOverview
        standings={indyOverviewStandings}
        results={indyRaceEvents}
        standingsHref="/pages/indycar-standings"
        resultsHref="/pages/indycar-results"
      />}
      {active && <DiscordCallout />}
    </PageShell>
  )
}

export function CupSportingCodePage() {
  return (
    <PageShell
      league="cup"
      title="GRR Cup Sporting Code"
      eyebrow="Rules, procedures, scoring and penalties"
    >
      <CupSportingCode />
    </PageShell>
  )
}

export function GtRulesPage() {
  return (
    <PageShell league="gt" title="GT League Sporting Code" eyebrow="GT3/GTP competition handbook">
      <GtSportingCode />
    </PageShell>
  )
}

export function IndySportingCodePage() {
  return (
    <PageShell league="indycar" title="GRR IndyCar Sporting Code">
      <EmptyState title="IndyCar Sporting Code Coming Soon!" />
    </PageShell>
  )
}

type DataPageProps = {
  league: LeaguePageKey
  title: string
  eyebrow?: string
  columns: LiveColumn[]
  filters?: string[]
  search?: boolean
  caption?: string
  loader?: DataLoader
  loaders?: DataLoader[]
  rowClassName?: (row: TableRow) => string
  note?: string
  tableClassName?: string
  rowLink?: (row: TableRow) => string | undefined
  contentBeforeTable?: ReactNode
  contentAfterTable?: ReactNode
  tight?: boolean
  showChampionship?: boolean
}
function DataPage({
  league,
  title,
  eyebrow,
  columns,
  filters,
  search,
  caption,
  loader,
  loaders,
  rowClassName,
  note,
  tableClassName,
  rowLink,
  contentBeforeTable,
  contentAfterTable,
  tight,
  showChampionship,
}: DataPageProps) {
  const [activeFilter, setActiveFilter] = useState(0)
  const [championship, setChampionship] = useState<SeasonChampionship>()
  const handleResult = useCallback((result: { championship?: SeasonChampionship }) => {
    setChampionship((current) => championshipSignature(current) === championshipSignature(result.championship) ? current : result.championship)
  }, [])
  const activeLoader = loaders?.[activeFilter] ?? loader
  return (
    <PageShell league={league} title={title} eyebrow={eyebrow} compact tight={tight}>
      {filters && (
        <div className="data-toolbar">
          <fieldset className="filter-group">
            <legend>Filter results</legend>
            {filters.map((filter, index) => (
              <button
                className={index === activeFilter ? 'filter-button is-active' : 'filter-button'}
                type="button"
                key={filter}
                onClick={() => setActiveFilter(index)}
                aria-pressed={index === activeFilter}
              >
                {filter}
              </button>
            ))}
          </fieldset>
        </div>
      )}
      {note && <p className="standings-legend">{note}</p>}
      {contentBeforeTable}
      {showChampionship && <SeasonChampionCelebration championship={championship} />}
      {activeLoader ? (
        <LiveDataTable
          key={activeLoader === indyHistoricalSchedule ? 'historical' : activeFilter}
          title={caption ?? title}
          columns={columns}
          loader={activeLoader}
          search={search}
          rowClassName={rowClassName}
          tableClassName={tableClassName}
          rowLink={rowLink}
          onResult={showChampionship ? handleResult : undefined}
        />
      ) : (
        <DataTable
          caption={caption ?? title}
          columns={columns.map((column) => column.label)}
          className={tableClassName}
        >
          <EmptyTableRow
            columns={columns.length}
            message="This table is currently unavailable."
          />
        </DataTable>
      )}
      {contentAfterTable}
    </PageShell>
  )
}

function useIndySeasons() {
  const [seasons, setSeasons] = useState<SeasonSummary[]>([])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/indycar?list=seasons', { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Season list unavailable')))
      .then((payload: { seasons?: SeasonSummary[] }) => setSeasons(payload.seasons ?? []))
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  return orderSeasons(seasons)
}

function SeasonSelector({ seasons }: { seasons: SeasonSummary[] }) {
  if (!seasons.length) return null
  const requested = new URLSearchParams(window.location.search).get('season')
  const active = seasons.find((season) => season.status === 'active')
  const selected = seasons.some((season) => season.id === requested) ? requested! : (active?.id ?? seasons[0].id)
  return <div className="season-selector">
    <label>
      <span>Select season</span>
      <select value={selected} onChange={(event) => {
        const url = new URL(window.location.href)
        if (event.target.value === active?.id) url.searchParams.delete('season')
        else url.searchParams.set('season', event.target.value)
        url.searchParams.delete('event')
        url.searchParams.delete('session')
        window.location.assign(url.toString())
      }}>
        {seasons.map((season) => <option value={season.id} key={season.id}>
          {season.name}{season.status === 'active' ? ' — Current' : ''}
        </option>)}
      </select>
    </label>
  </div>
}

function CupPlayoffHistory({ seasonId }: { seasonId: string }) {
  const [payload, setPayload] = useState<CupPlayoffPayload | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    cupPlayoffs(seasonId, controller.signal).then(setPayload).catch(() => setPayload(null))
    return () => controller.abort()
  }, [seasonId])
  const playoffs = payload?.playoffs
  if (!playoffs) return null
  const outcomeLabel = { champion: 'Champion', 'championship-four': 'Championship 4', 'round-of-8': 'Eliminated — Round of 8', 'round-of-12': 'Eliminated — Round of 12' }
  return <section className="cup-playoffs" aria-labelledby="cup-playoffs-title">
    <div className="cup-playoffs__heading"><div><span>Season 1 historical format</span><h2 id="cup-playoffs-title">{playoffs.formatName}</h2></div><div className="cup-playoffs__champion"><span>Champion</span><strong><DriverProfileLink name={playoffs.champion} series="cup" /></strong></div></div>
    <div className="cup-playoffs__rounds">{playoffs.rounds.map((round) => <article key={round.roundKey}><span>Rounds {round.startRound === round.endRound ? round.startRound : `${round.startRound}–${round.endRound}`}</span><h3>{round.label}</h3><p>{round.tracks.join(' · ')}</p></article>)}</div>
    <div className="cup-playoffs__table-wrap"><table className="cup-playoffs__table"><caption>Season 1 playoff driver and cutoff snapshot</caption><thead><tr><th>Driver</th><th>Wins</th><th>Total Pts</th><th>R12 W</th><th>R12 Pts</th><th>R8 W</th><th>R8 Pts</th><th>Final Cutoff</th><th>Playoff Pts</th><th>Outcome</th></tr></thead><tbody>{playoffs.drivers.map((driver) => <tr key={driver.driverId} className={driver.outcome === 'champion' ? 'is-champion' : ''}><th scope="row"><DriverProfileLink name={driver.driver} series="cup" /></th><td>{driver.wins}</td><td>{driver.totalPoints}</td><td>{driver.roundOf12Wins}</td><td>{driver.roundOf12Points}</td><td>{driver.roundOf8Wins}</td><td>{driver.roundOf8Points}</td><td><strong>{driver.finalCutoff}</strong></td><td>{driver.playoffPoints}</td><td><span className={`cup-playoffs__outcome cup-playoffs__outcome--${driver.outcome}`}>{outcomeLabel[driver.outcome]}</span></td></tr>)}</tbody></table></div>
    <p className="cup-playoffs__note">Final Cutoff records each driver’s supplied status at elimination or advancement. Race wins automatically advanced Austin Gaccione and Blake Doyle2 from the Round of 8.</p>
  </section>
}

export const CupStandingsPage = () => {
  const seasons = useCupSeasons()
  const seasonId = new URLSearchParams(window.location.search).get('season')
  return <DataPage
    league="cup"
    title="GRR Cup Series Standings"
    eyebrow="GRR Cup Series 2026"
    search
    tight
    loader={cupStandings}
    showChampionship
    contentBeforeTable={<><SeasonSelector seasons={seasons} />{seasonId ? <CupPlayoffHistory seasonId={seasonId} /> : null}</>}
    rowClassName={(row) =>
      Number(row.chaseEnabled) === 1 && Number(row.inChase) === 1
        ? 'standings-row--chase'
        : ''
    }
    columns={[
      { key: 'rank', label: 'Pos' },
      { key: 'driver', label: 'Driver' },
      { key: 'points', label: 'Pts' },
      {
        key: 'behind',
        label: 'Behind',
        cellClassName: () => 'cutoff-value',
      },
      {
        key: 'chase',
        label: 'Chase',
        visibleWhen: (result) => result.cupChaseEnabled === true,
        cellClassName: (value) => value === 'CLINCHED' ? 'chase-status chase-status--clinched' : 'chase-status',
      },
      { key: 'starts', label: 'Starts' },
      { key: 'wins', label: 'W' },
      { key: 'stageWins', label: 'Stg W' },
      { key: 'poles', label: 'Poles' },
      { key: 'top5', label: 'T5' },
      { key: 'top10', label: 'T10' },
      { key: 'lapsLed', label: 'Led' },
      { key: 'link', label: 'Link', link: true },
    ]}
  />
}
export function CupSchedulePage() {
  const seasons = useCupSeasons(true)
  const requested = new URLSearchParams(window.location.search).get('season')
  const selected = !seasons.length || seasons.some((season) => season.id === requested)
    ? requested
    : seasons.some((season) => season.status === 'active') ? null : seasons[0].id
  return <PageShell league="cup" title="GRR Cup Series Schedule" compact tight raceBanner={false}>
    <SeasonSelector seasons={seasons} />
    <CupSchedule key={selected ?? 'active'} season={selected} />
  </PageShell>
}

const cupResultColumns: LiveColumn[] = [
  { key: 'position', label: 'Pos' },
  { key: 'driver', label: 'Driver' },
  { key: 'start', label: 'Start' },
  { key: 'interval', label: 'Int' },
  { key: 'laps', label: 'Laps' },
  { key: 'led', label: 'Led' },
  { key: 'racePoints', label: 'Race Pts' },
  { key: 'stagePoints', label: 'Stg Pts' },
  { key: 'total', label: 'Total Points' },
  { key: 'bonus', label: 'Bonus' },
  { key: 'penalty', label: 'Pen' },
  { key: 'incidents', label: 'Inc' },
  { key: 'status', label: 'Status' },
]
export const CupResultsPage = () => {
  const seasons = useCupSeasons()
  return <PageShell league="cup" title="GRR Cup Series Race Results" eyebrow="GRR Cup Series 2026" compact tight>
    <SeasonSelector seasons={seasons} />
    <RaceResultsExplorer
      league="cup"
      title="GRR Cup Series Race Results"
      loader={cupRaceEvents}
      columns={cupResultColumns}
    />
  </PageShell>
}

function CupCareerSearch() {
  const [drivers, setDrivers] = useState<Record<string, string | number | null>[]>([])
  const initialDriver = new URLSearchParams(window.location.search).get('driver') ?? ''
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [selected, setSelected] = useState(initialDriver)
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof cupCareer>> | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initialDriver ? 'loading' : 'ready')
  useEffect(() => { const controller = new AbortController(); cupHistory(controller.signal).then((payload) => setDrivers(payload.stats)).catch(() => undefined); return () => controller.abort() }, [])
  useEffect(() => { if (!selected) return; const controller = new AbortController(); cupCareer(selected, controller.signal).then((value) => { if (!controller.signal.aborted) { setProfile(value); setStatus('ready') } }).catch(() => { if (!controller.signal.aborted) setStatus('error') }); return () => controller.abort() }, [attempt, selected])
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    if (!needle) return []
    return drivers.filter((driver) => String(driver.driver).toLocaleLowerCase().includes(needle)).slice(0, 8)
  }, [drivers, query])
  const selectDriver = (driverKey: string) => {
    if (selected === driverKey) {
      if (status !== 'error') { setQuery(''); return }
      setAttempt(n => n + 1)
    }
    setStatus('loading')
    setProfile(null)
    setSelected(driverKey)
    setQuery('')
    const url = new URL(window.location.href)
    url.searchParams.set('driver', driverKey)
    window.history.replaceState({}, '', url)
  }
  const metric = (key: string) => String(profile?.[key] ?? '—')
  return <section className="gt-career-search" aria-labelledby="cup-career-title"><div className="gt-career-search__heading"><p className="eyebrow">Driver lookup</p><h2 id="cup-career-title">GRR Cup Career Summary</h2><p>Search every driver with an imported Cup start.</p></div>
    <div className="gt-driver-lookup">
      <label><span>Search drivers</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Enter a driver name..." autoComplete="off" /></label>
      {query.trim() && drivers.length > 0 && !matches.length && <p role="status">No matching drivers. Try a different name.</p>}
      {matches.length > 0 && <div className="gt-driver-matches">{matches.map((driver) => <button type="button" key={String(driver.driverKey)} onClick={() => selectDriver(String(driver.driverKey))}><strong>{driver.driver}</strong><span>{driver.starts} starts · {driver.wins} wins</span></button>)}</div>}
    </div>
    {status === 'loading' && <p className="data-note">Loading career summary...</p>}
    {status === 'error' && <EmptyState title="That driver’s career summary is unavailable." />}
    {profile && status === 'ready' && <article className="gt-career-profile"><header className="gt-career-profile__header"><div><p className="eyebrow">Cup Series career</p><h3>{profile.driver}</h3><p>{profile.seasonsEntered} seasons</p></div><strong>{profile.championships}<span>Championship{profile.championships === 1 ? '' : 's'}</span></strong></header>
      <div className="gt-career-metrics">{[['starts','Starts'],['wins','Wins'],['poles','Poles'],['top5','Top 5s'],['top10','Top 10s'],['lapsLed','Laps Led'],['averageFinish','Avg Finish'],['bestFinish','Best Finish']].map(([key,label])=><div key={key}><strong>{metric(key)}</strong><span>{label}</span></div>)}</div>
      <div className="gt-career-details"><section><h4>Season History</h4>{profile.seasons.map((season)=><div className="gt-career-row" key={String(season.seasonId)}><strong>{season.season}</strong><span>P{season.championshipPosition ?? '—'} · {season.starts} starts · {season.wins} wins · {season.points} pts</span></div>)}</section></div>
    </article>}
  </section>
}

export const CupStatsPage = () => <PageShell league="cup" title="Cup Series Stats" eyebrow="All-time driver statistics and lookup" compact><CupCareerSearch /><LiveDataTable title="Cup Series Career Statistics" loader={cupHistoricalStats} search tableClassName="data-table--gt-history" columns={[
  { key:'driver',label:'Driver' },{ key:'seasons',label:'Seasons' },{ key:'starts',label:'Starts' },{ key:'wins',label:'Wins' },{ key:'poles',label:'Poles' },{ key:'top5',label:'Top 5' },{ key:'top10',label:'Top 10' },{ key:'lapsLed',label:'Laps Led' },{ key:'averageFinish',label:'Avg Finish' },
]} /></PageShell>

export const CupArchivePage = () => {
  const seasons = useCupSeasons().filter((season) => season.status !== 'active')
  return <PageShell league="cup" title="Cup Series Archive" eyebrow="Historical seasons, standings, schedules, and race results" compact><section className="gt-archive"><div className="gt-archive-grid">{seasons.map((season)=><article className="gt-archive-card" key={season.id}><div className="gt-archive-card__heading"><span>{season.status} season</span><h3>{season.name}</h3></div><div className="gt-archive-champions"><div><span>Champion</span><strong>{season.champion ? <DriverProfileLink name={season.champion} series="cup" /> : 'Not determined'}</strong></div><div><span>Record</span><strong>{season.races ?? 0} races · {season.drivers ?? 0} drivers</strong></div></div><div className="gt-archive-links"><Link to={`/pages/cupstandings?season=${season.id}`}>Standings <span>→</span></Link><Link to={`/pages/cup-series-schedule?season=${season.id}`}>Schedule <span>→</span></Link><Link to={`/pages/cup-latest-race-results?season=${season.id}`}>Race Results <span>→</span></Link></div></article>)}</div></section></PageShell>
}
export function CupBroadcastPage() {
  return (
    <PageShell league="cup" title="GRR Cup Broadcast">
      <div className="media-placeholder">
        <h2>Cup Series on Twitch</h2>
        <p>The Cup Series is broadcast on Twitch.</p>
        <a className="button" href={externalLinks.twitch} target="_blank" rel="noreferrer">
          Watch Cup on Twitch<span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
    </PageShell>
  )
}

export function GtBroadcastPage() {
  return (
    <PageShell league="gt" title="GRR GT Broadcast">
      <div className="media-placeholder">
        <h2>GT League on YouTube</h2>
        <p>The GT League is broadcast on YouTube.</p>
        <a className="button" href={externalLinks.youtube} target="_blank" rel="noreferrer">
          Watch GT on YouTube<span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
    </PageShell>
  )
}

export const GtSchedulePage = () => {
  const seasons = useGtSeasons(true)
  const requested = new URLSearchParams(window.location.search).get('season')
  const selected = !seasons.length || seasons.some((season) => season.id === requested)
    ? requested
    : seasons.some((season) => season.status === 'active') ? null : seasons[0].id
  return <PageShell league="gt" title="GT League Schedule" compact tight raceBanner={false}>
    <SeasonSelector seasons={seasons} />
    <GtSchedule key={selected ?? 'active'} season={selected} />
    <p className="standings-legend">
      Endurance race practice opens at <strong>7:30PM EST</strong>. Sprint race practice opens at <strong>8:00PM EST</strong>.
    </p>
  </PageShell>
}
const gtStandingsStatColumns: LiveColumn[] = [
  { key: 'starts', label: 'Starts' },
  { key: 'points', label: 'Points' },
  { key: 'behindLeader', label: 'Behind' },
  { key: 'wins', label: 'Wins' },
  { key: 'podiums', label: 'Podiums' },
]
const gtDriverStandingsColumns: LiveColumn[] = [
  { key: 'rank', label: 'Rank' },
  { key: 'driver', label: 'Name' },
  ...gtStandingsStatColumns,
  { key: 'drops', label: 'Drop(s)' },
  { key: 'team', label: 'Team' },
  { key: 'car', label: 'Car' },
]
const gtTeamStandingsColumns: LiveColumn[] = [
  { key: 'rank', label: 'Rank' },
  { key: 'driver', label: 'Team', expandDetailsKey: 'drivers' },
  { key: 'car', label: 'Car' },
  ...gtStandingsStatColumns,
]

export const GtStandingsPage = () => {
  const classes = useGtSeasonClasses()
  const [params, setParams] = useSearchParams()
  const mode = params.get('mode') === 'team' ? 'team' : 'driver'
  const activeClass = Math.max(0, classes?.findIndex(item => item.key === params.get('class')) ?? 0)
  const selectedClass = classes?.[activeClass]
  const choose = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    next.set(key, value)
    setParams(next, { state: { preserveScroll: true } })
  }
  const selectedClassKey = selectedClass?.key
  const isTeam = mode === 'team'
  const title = `GT League ${selectedClass?.label ?? ''} ${isTeam ? 'Team' : 'Driver'} Standings`
  const seasons = useGtSeasons()
  const [championship, setChampionship] = useState<SeasonChampionship>()
  const handleResult = useCallback((result: { championship?: SeasonChampionship }) => {
    setChampionship((current) => championshipSignature(current) === championshipSignature(result.championship) ? current : result.championship)
  }, [])
  const standingsLoader = useMemo(() => selectedClassKey
    ? (mode === 'team' ? gtTeamStandings(selectedClassKey) : gtStandings(selectedClassKey))
    : undefined, [mode, selectedClassKey])

  return <PageShell league="gt" title="GT League Standings" compact tight>
    <SeasonSelector seasons={seasons} />
    <SeasonChampionCelebration championship={championship} />
    <div className="data-toolbar standings-view-controls">
      <fieldset className="filter-group standings-mode-switch">
        <legend>Standings type</legend>
        {(['driver', 'team'] as const).map((item) => <button
          className={item === mode ? 'filter-button is-active' : 'filter-button'}
          type="button"
          key={item}
          onClick={() => choose('mode', item)}
          aria-pressed={item === mode}
        >
          {item}
        </button>)}
      </fieldset>
      <fieldset className="filter-group">
        <legend>GT class</legend>
        {classes?.map((item, index) => <button
          className={index === activeClass ? 'filter-button is-active' : 'filter-button'}
          type="button"
          key={item.key}
          style={item.color ? { borderInlineStart: `4px solid ${item.color}` } : undefined}
          onClick={() => choose('class', item.key)}
          aria-pressed={index === activeClass}
        >
          {item.label}
        </button>)}
      </fieldset>
    </div>
    {!isTeam && <p className="standings-legend">Drop(s) shows the round and points removed from each driver’s total. An absence counts as 0 points.</p>}
    {!classes && <p role="status">Loading GT classes…</p>}
    {classes?.length === 0 && <EmptyState title="No classes listed for this season" />}
    {selectedClass && standingsLoader && <LiveDataTable
      key={`${mode}-${selectedClass.key}`}
      title={title}
      columns={isTeam ? gtTeamStandingsColumns : gtDriverStandingsColumns}
      loader={standingsLoader}
      search
      tableClassName="data-table--gt-standings"
      onResult={handleResult}
    />}
  </PageShell>
}
const gtResultStatColumns: LiveColumn[] = [
  { key: 'start', label: 'Start' },
  { key: 'interval', label: 'Int' },
  { key: 'laps', label: 'Laps' },
  { key: 'racePoints', label: 'Race Pts' },
  { key: 'bonus', label: 'Bonus' },
  { key: 'penalty', label: 'Pen' },
  { key: 'total', label: 'Total' },
  { key: 'incidents', label: 'Inc' },
  { key: 'car', label: 'Car' },
  { key: 'status', label: 'Status' },
]
const gtResultColumns: LiveColumn[] = [
  { key: 'position', label: 'Pos' },
  { key: 'driver', label: 'Name' },
  ...gtResultStatColumns,
]
const gtOverallResultColumns: LiveColumn[] = [
  { key: 'position', label: 'Pos' },
  { key: 'driver', label: 'Name' },
  { key: 'class', label: 'Class' },
  ...gtResultStatColumns,
]
export const GtResultsPage = () => {
  const seasons = useGtSeasons()
  return <PageShell league="gt" title="GT League Race Results" compact tight>
    <SeasonSelector seasons={seasons} />
    <RaceResultsExplorer
      league="gt"
      title="GT League Race Results"
      loader={gtRaceEvents}
      columns={gtResultColumns}
      secondaryColumns={gtResultColumns}
      overallColumns={gtOverallResultColumns}
      overallPngOptions={{ preset: 'gt-overall-discord' }}
    />
  </PageShell>
}

function GtCareerSearch() {
  const initialDriver = new URLSearchParams(window.location.search).get('driver') ?? ''
  const [drivers, setDrivers] = useState<Record<string, string | number>[]>([])
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [selectedKey, setSelectedKey] = useState(initialDriver)
  const [profile, setProfile] = useState<GtCareerProfile | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initialDriver ? 'loading' : 'ready')
  const [shareStatus, setShareStatus] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    gtHistory(controller.signal).then((payload) => setDrivers(payload.stats)).catch(() => undefined)
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!selectedKey) return
    const controller = new AbortController()
    gtCareer(selectedKey, controller.signal)
      .then((value) => { if (!controller.signal.aborted) { setProfile(value); setStatus('ready') } })
      .catch(() => { if (!controller.signal.aborted) setStatus('error') })
    return () => controller.abort()
  }, [attempt, selectedKey])
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    return drivers.filter((driver) => String(driver.driver).toLowerCase().includes(needle)).slice(0, 8)
  }, [drivers, query])
  const selectDriver = (driverKey: string) => {
    if (selectedKey === driverKey) {
      if (status !== 'error') { setQuery(''); return }
      setAttempt(n => n + 1)
    }
    setStatus('loading')
    setProfile(null)
    setSelectedKey(driverKey)
    setQuery('')
    setShareStatus('')
    const url = new URL(window.location.href)
    url.searchParams.set('driver', driverKey)
    window.history.replaceState({}, '', url)
  }
  return <section className="gt-career-search" aria-labelledby="gt-career-title">
    <div className="gt-career-search__heading"><p className="eyebrow">Driver lookup</p><h2 id="gt-career-title">GRR GT League Career Summary</h2><p>Search any driver with a recorded GT League start.</p></div>
    <div className="gt-driver-lookup">
      <label><span>Search drivers</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Enter a driver name..." /></label>
      {query.trim() && drivers.length > 0 && !matches.length && <p role="status">No matching drivers. Try a different name.</p>}
      {matches.length > 0 && <div className="gt-driver-matches">{matches.map((driver) => <button type="button" key={driver.driverKey} onClick={() => selectDriver(String(driver.driverKey))}><strong>{driver.driver}</strong><span>{driver.starts} starts · {driver.wins} wins</span></button>)}</div>}
    </div>
    {status === 'loading' && <p className="data-note">Loading career summary...</p>}
    {status === 'error' && <EmptyState title="That driver’s career summary is unavailable." />}
    {profile && status === 'ready' && <article className="gt-career-profile">
      <header className="gt-career-profile__header"><div><p className="eyebrow">GT League career</p><h3>{profile.driver}</h3><p>{profile.seasonsEntered} seasons · {profile.classes.map((item) => item.classLabel).join(' · ')}</p></div><strong>{profile.championships}<span>Championship{profile.championships === 1 ? '' : 's'}</span></strong></header>
      <div className="gt-career-metrics">{[
        ['Starts', profile.starts], ['Wins', profile.wins], ['Podiums', profile.podiums], ['Poles', profile.poles], ['Fastest Laps', profile.fastestLaps], ['Avg Finish', profile.averageFinish], ['Laps', profile.laps.toLocaleString()], ['Points', profile.points.toLocaleString()],
      ].map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
      {(profile.cars.length > 0 || profile.teams.length > 0) && <div className="gt-career-affiliations">
        {profile.cars.length > 0 && <p><span>Cars</span>{profile.cars.join(' · ')}</p>}
        {profile.teams.length > 0 && <p><span>Teams</span>{profile.teams.join(' · ')}</p>}
      </div>}
      <div className="gt-career-details">
        <section><h4>By Class</h4>{profile.classes.map((item) => <div className="gt-career-row" key={item.classKey}><strong>{item.classLabel}</strong><span>{item.starts} starts · {item.wins} wins · {item.podiums} podiums</span></div>)}</section>
        <section><h4>Championship History</h4>{profile.seasons.map((item) => <div className="gt-career-row" key={item.key}><strong>{item.season} · {item.classLabel}</strong><span>P{item.championshipPosition} · {item.wins} wins · {item.points} pts</span></div>)}</section>
        <section><h4>Top Circuits</h4>{profile.tracks.map((item) => <div className="gt-career-row" key={item.track}><strong>{item.track}</strong><span>{item.starts} starts · {item.wins} wins · {item.podiums} podiums</span></div>)}</section>
      </div>
      <div className="gt-career-actions"><button className="button" type="button" onClick={async () => { try { const result = await shareGtCareerImage(profile); setShareStatus(result === 'copied' ? 'Career image copied for Discord.' : 'Career image downloaded.') } catch { setShareStatus('Could not create the career image. Try again.') } }}>Copy Discord Image</button><button className="button button--secondary" type="button" onClick={() => Promise.resolve().then(() => navigator.clipboard.writeText(window.location.href)).then(() => setShareStatus('Career profile link copied.')).catch(() => setShareStatus('Could not copy the profile link.'))}>Copy Profile Link</button><span role="status">{shareStatus}</span></div>
    </article>}
  </section>
}

export const GtStatsPage = () => {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'records' ? 'records' : 'stats'
  const selectView = (nextView: 'stats' | 'records') => {
    const next = new URLSearchParams(window.location.search)
    if (nextView === 'records') next.set('view', 'records')
    else next.delete('view')
    setParams(next, { state: { preserveScroll: true } })
  }
  return <PageShell league="gt" title="GT League Stats" eyebrow="Career statistics and class records" compact>
    <GtCareerSearch />
    <section className="gt-stats-browser" aria-labelledby="gt-stats-view-title">
      <div className="gt-stats-browser__header">
        <div><p className="eyebrow">GT League history</p><h2 id="gt-stats-view-title">{view === 'stats' ? 'GT Career Statistics' : 'GT Class Records'}</h2></div>
        <div className="filter-group" role="group" aria-label="GT statistics view">
          <button className={view === 'stats' ? 'filter-button is-active' : 'filter-button'} aria-pressed={view === 'stats'} type="button" onClick={() => selectView('stats')}>Driver Stats</button>
          <button className={view === 'records' ? 'filter-button is-active' : 'filter-button'} aria-pressed={view === 'records'} type="button" onClick={() => selectView('records')}>League Records</button>
        </div>
      </div>
      {view === 'stats' ? <LiveDataTable title="GT League Career Statistics" loader={gtHistoricalStats} search tableClassName="data-table--gt-history" columns={[
        { key: 'rank', label: 'Rank' }, { key: 'driver', label: 'Driver' }, { key: 'classes', label: 'Classes' }, { key: 'seasons', label: 'Seasons' }, { key: 'starts', label: 'Starts' }, { key: 'wins', label: 'Wins' }, { key: 'podiums', label: 'Podiums' }, { key: 'poles', label: 'Poles' }, { key: 'fastestLaps', label: 'Fastest Laps' }, { key: 'points', label: 'Points' },
      ]} /> : <LiveDataTable title="GT League Records" loader={gtHistoricalRecords} tableClassName="data-table--gt-history" columns={[
        { key: 'class', label: 'Class' }, { key: 'record', label: 'Record' }, { key: 'driver', label: 'Driver' }, { key: 'total', label: 'Total' },
      ]} />}
    </section>
  </PageShell>
}
export const GtArchivePage = () => <PageShell league="gt" title="GT League Archive" eyebrow="Historical seasons, standings, schedules, and race results" compact>
  <GtArchiveSection />
</PageShell>

export const IndyStandingsPage = () => {
  const seasons = useIndySeasons()
  return <DataPage
    league="indycar"
    title="GRR IndyCar Standings"
    eyebrow="Season 1"
    loader={indyStandings}
    showChampionship
    search
    tight
    contentBeforeTable={<SeasonSelector seasons={seasons} />}
    columns={[
      { key: 'rank', label: 'Pos' },
      { key: 'driver', label: 'Driver' },
      { key: 'points', label: 'Pts' },
      { key: 'starts', label: 'Starts' },
      { key: 'wins', label: 'W' },
      { key: 'poles', label: 'Poles' },
      { key: 'top5', label: 'T5' },
      { key: 'top10', label: 'T10' },
      { key: 'lapsLed', label: 'Led' },
    ]}
  />
}
const indyHistoricalSchedule: typeof indySchedule = async (signal) => {
  const schedule = await indySchedule(signal)
  return { ...schedule, rows: schedule.rows.filter((row) => row.status === 'completed' || Boolean(row.resultsUrl)) }
}

export const IndySchedulePage = () => {
  const active = useLeagueStatus().isActive('indycar')
  const seasons = useIndySeasons()
  return (
    <DataPage
      league="indycar"
      title="GRR IndyCar Schedule"
      eyebrow="Race schedule, distances, winners, and pole sitters"
      loader={active ? indySchedule : indyHistoricalSchedule}
      contentBeforeTable={<SeasonSelector seasons={seasons} />}
      rowLink={(row) => typeof row.resultsUrl === 'string' ? row.resultsUrl : undefined}
      columns={[
        { key: 'round', label: 'Rd' },
        { key: 'date', label: 'Date' },
        { key: 'track', label: 'Track' },
        { key: 'laps', label: 'Laps' },
        { key: 'winner', label: 'Winner' },
        { key: 'pole', label: 'Pole', driverProfile: true },
      ]}
    />
  )
}

const indyResultColumns: LiveColumn[] = [
  { key: 'position', label: 'Pos' },
  { key: 'driver', label: 'Driver' },
  { key: 'start', label: 'Start' },
  { key: 'interval', label: 'Int' },
  { key: 'laps', label: 'Laps' },
  { key: 'led', label: 'Led' },
  { key: 'racePoints', label: 'Race Pts' },
  { key: 'bonus', label: 'Bonus' },
  { key: 'penalty', label: 'Pen' },
  { key: 'total', label: 'Total' },
  { key: 'incidents', label: 'Inc' },
  { key: 'status', label: 'Status' },
]
export const IndyResultsPage = () => {
  const seasons = useIndySeasons()
  return <PageShell league="indycar" title="GRR IndyCar Race Results" eyebrow="Season 1" compact tight>
    <SeasonSelector seasons={seasons} />
    <RaceResultsExplorer
      league="indycar"
      title="GRR IndyCar Race Results"
      loader={indyRaceEvents}
      columns={indyResultColumns}
    />
  </PageShell>
}
