import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DriverProfileLink } from '../components/DriverProfileLink'
import { ErrorState, LoadingState } from '../components/league/States'
import {
  calculateDriverHistory,
  calculateDriverComparison,
  comparisonDriverOptions,
} from '../services/driverComparisonStats'
import { loadDriverComparisonData } from '../services/driverComparison'
import type {
  ComparisonDataset,
  ComparisonSeries,
  DriverComparison,
  DriverOption,
  DriverStats,
} from '../types/driverComparison'
import { shareDriverComparisonImage } from '../utils/driverComparisonExport'

const seriesLabels = { all: 'All GRR', cup: 'Cup', gt: 'GT', indycar: 'IndyCar', 'grrx-rally': 'GRRx Rally' } as const
const comparisonLeagueLabels = {
  all: 'All GRR comparison',
  cup: 'Cup Series comparison',
  gt: 'GT League comparison',
  indycar: 'IndyCar comparison',
  'grrx-rally': 'GRRx Rally comparison',
} as const
const fmt = (value: number | null) => (value === null ? '—' : value.toFixed(1).replace(/\.0$/, ''))
const place = (value?: number) => value && value > 0 ? `P${value}` : '—'
const raceWinnerName = (race: ComparisonDataset['races'][number]) =>
  race.results.find((result) =>
    race.series === 'gt' ? result.overallFinish === 1 : result.finish === 1,
  )?.driverName

function DriverSearch({
  label,
  value,
  options,
  disabledKeys = [],
  onChange,
}: {
  label: string
  value?: DriverOption
  options: DriverOption[]
  disabledKeys?: string[]
  onChange: (driver?: DriverOption) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<{ key?: string; text: string }>()
  const [open, setOpen] = useState(false)
  const [activeKey, setActiveKey] = useState<string>()
  const query = draft && draft.key === value?.key ? draft.text : value?.name ?? ''
  const term = query.trim().toLocaleLowerCase()
  const searching = open && Boolean(term) && query !== value?.name
  const suggestions = searching ? options.flatMap((driver) => {
    if (disabledKeys.includes(driver.key)) return []
    const name = driver.name.toLocaleLowerCase()
    const match = name.indexOf(term)
    return match < 0 ? [] : [{ driver, rank: name === term ? 0 : match === 0 ? 1 : 2 }]
  }).sort((a, b) => a.rank - b.rank).slice(0, 6).map(({ driver }) => driver) : []
  const expanded = suggestions.length > 0
  const activeIndex = suggestions.findIndex((driver) => driver.key === activeKey)
  const listId = `${id}-suggestions`
  useEffect(() => {
    if (activeIndex >= 0) document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, listId])
  const dismiss = () => {
    setOpen(false)
    setActiveKey(undefined)
  }
  const select = (driver: DriverOption) => {
    setDraft(undefined)
    dismiss()
    onChange(driver)
  }
  return (
    <div className="comparison-driver-search">
      <label htmlFor={id}>{label}</label>
      <div className="comparison-driver-search__field">
        <input
          type="search"
          id={id}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          value={query}
          placeholder="Search driver name"
          onFocus={() => setOpen(true)}
          onBlur={() => {
            dismiss()
            if (value) setDraft(undefined)
          }}
          onChange={(event) => {
            const next = event.target.value
            setOpen(true)
            setActiveKey(undefined)
            setDraft({ key: next ? value?.key : undefined, text: next })
            if (!next && value) onChange()
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && open) {
              event.preventDefault()
              setDraft(undefined)
              dismiss()
            } else if (expanded && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              const next = activeIndex < 0 ? (step === 1 ? 0 : suggestions.length - 1) :
                (activeIndex + step + suggestions.length) % suggestions.length
              setActiveKey(suggestions[next].key)
            } else if (expanded && event.key === 'Enter') {
              event.preventDefault()
              select(suggestions[Math.max(activeIndex, 0)])
            }
          }}
        />
        {expanded && <ul id={listId} role="listbox" aria-label={`${label} suggestions`} className="comparison-driver-search__suggestions">
          {suggestions.map((driver, index) => (
            <li key={driver.key} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()} onClick={() => select(driver)}>
              <span>{driver.name}</span>
              <small>{driver.starts} {driver.starts === 1 ? 'start' : 'starts'}</small>
            </li>
          ))}
        </ul>}
        {searching && !expanded && <p role="status" className="comparison-driver-search__empty">No matching drivers</p>}
      </div>
    </div>
  )
}

function ShareActions({ comparison, label }: { comparison?: DriverComparison; label: string }) {
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState(false)
  const [pending, setPending] = useState<'image' | 'link'>()
  async function share(mode: 'image' | 'link') {
    if (pending) return
    setPending(mode)
    setManual(false)
    setMessage('')
    try {
      if (mode === 'image' && comparison) {
        const result = await shareDriverComparisonImage(comparison, label)
        setMessage(result === 'copied' ? 'Image copied for Discord.' : 'Image downloaded.')
      } else {
        await navigator.clipboard.writeText(window.location.href)
        setMessage(comparison ? 'Comparison link copied.' : 'Driver Search link copied.')
      }
    } catch {
      if (mode === 'image') setMessage('The image could not be created. Try again or copy the link.')
      else setManual(true)
    } finally {
      setPending(undefined)
    }
  }
  return <div className="comparison-actions">
    {comparison && <button className="button" type="button" disabled={Boolean(pending)} onClick={() => void share('image')}>
      {pending === 'image' ? 'Preparing image…' : 'Share Comparison'}
    </button>}
    <button className="button button--secondary" type="button" disabled={Boolean(pending)} onClick={() => void share('link')}>
      {pending === 'link' ? 'Copying…' : 'Copy Link'}
    </button>
    <span role="status">{manual ? 'Select and copy the link below.' : message}</span>
    {manual && <input readOnly aria-label="Driver Search link" value={window.location.href} onFocus={(event) => event.currentTarget.select()} />}
  </div>
}

function StatRows({ left, right, cup }: { left: DriverStats; right: DriverStats; cup: boolean }) {
  const rows: Array<[string, string | number, string | number]> = [
    ['Race Starts', left.starts, right.starts],
    ['Wins', left.wins, right.wins],
    ['Podiums', left.podiums, right.podiums],
    ['Top 5s', left.top5, right.top5],
    ['Top 10s', left.top10, right.top10],
    ['Poles', left.poles, right.poles],
    ['Fastest Laps', left.fastestLaps, right.fastestLaps],
    ['Average Finish', fmt(left.averageFinish), fmt(right.averageFinish)],
    [
      'Best Finish',
      left.bestFinish ? place(left.bestFinish) : '—',
      right.bestFinish ? place(right.bestFinish) : '—',
    ],
    [
      'Worst Finish',
      left.worstFinish ? place(left.worstFinish) : '—',
      right.worstFinish ? place(right.worstFinish) : '—',
    ],
    ['Average Start', fmt(left.averageStart), fmt(right.averageStart)],
    ['Laps Led', left.lapsLed, right.lapsLed],
  ]
  if (cup) rows.splice(7, 0, ['Stage Wins', left.stageWins, right.stageWins])
  return (
    <div className="comparison-stat-rows">
      {rows.map(([label, a, b]) => (
        <div key={label}>
          <strong>{a}</strong>
          <span>{label}</span>
          <strong>{b}</strong>
        </div>
      ))}
    </div>
  )
}

const historyStats = (stats: DriverStats, cup: boolean, rally = false) => [
  ['Starts', stats.starts], ['Wins', stats.wins], ['Podiums', stats.podiums], ['Top 5s', stats.top5],
  ['Top 10s', stats.top10], ['Poles', stats.poles], ['Fastest Laps', stats.fastestLaps],
  ...(cup ? [['Stage Wins', stats.stageWins]] : []), ...(rally ? [['Feature Starts', stats.featureStarts], ['Feature Wins', stats.featureWins], ['Heat Starts', stats.heatStarts], ['Heat Wins', stats.heatWins]] : []), ['Avg Finish', fmt(stats.averageFinish)],
  ['Best Finish', stats.bestFinish ? place(stats.bestFinish) : '—'], ['Avg Start', fmt(stats.averageStart)],
  ['Laps Led', stats.lapsLed],
] as Array<[string, string | number]>

function DriverHistoryView({ history, cup, rally = false }: { history: ReturnType<typeof calculateDriverHistory>; cup: boolean; rally?: boolean }) {
  const [activeStat, setActiveStat] = useState('starts')
  const statFilters = [
    { key: 'starts', label: 'Starts', value: history.stats.starts, matches: () => true },
    { key: 'wins', label: 'Wins', value: history.stats.wins, matches: (item: typeof history.races[number]) => item.result.finish === 1 },
    { key: 'podiums', label: 'Podiums', value: history.stats.podiums, matches: (item: typeof history.races[number]) => item.result.finish <= 3 },
    { key: 'top5', label: 'Top 5s', value: history.stats.top5, matches: (item: typeof history.races[number]) => item.result.finish <= 5 },
    { key: 'top10', label: 'Top 10s', value: history.stats.top10, matches: (item: typeof history.races[number]) => item.result.finish <= 10 },
    { key: 'poles', label: 'Poles', value: history.stats.poles, matches: (item: typeof history.races[number]) => Boolean(item.result.pole || item.result.start === 1) },
    { key: 'fastest', label: 'Fastest Laps', value: history.stats.fastestLaps, matches: (item: typeof history.races[number]) => Boolean(item.result.fastestLap) },
    ...(cup ? [{ key: 'stageWins', label: 'Stage Wins', value: history.stats.stageWins, matches: (item: typeof history.races[number]) => (item.result.stageWins ?? 0) > 0 }] : []),
    ...(rally ? [{ key: 'featureWins', label: 'Feature Wins', value: history.stats.featureWins, matches: (item: typeof history.races[number]) => (item.result.featureWins ?? 0) > 0 }, { key: 'heatWins', label: 'Heat Wins', value: history.stats.heatWins, matches: (item: typeof history.races[number]) => (item.result.heatWins ?? 0) > 0 }] : []),
    { key: 'averageFinish', label: 'Avg Finish', value: fmt(history.stats.averageFinish), matches: () => true },
    { key: 'bestFinish', label: 'Best Finish', value: history.stats.bestFinish ? place(history.stats.bestFinish) : '—', matches: (item: typeof history.races[number]) => item.result.finish === history.stats.bestFinish },
    { key: 'averageStart', label: 'Avg Start', value: fmt(history.stats.averageStart), matches: () => true },
    { key: 'lapsLed', label: 'Laps Led', value: history.stats.lapsLed, matches: (item: typeof history.races[number]) => (item.result.lapsLed ?? 0) > 0 },
  ]
  const selected = statFilters.find((item) => item.key === activeStat) ?? statFilters[0]
  const filteredHistory = { ...history, races: history.races.filter(selected.matches) }
  return <>
    <section className="comparison-panel driver-history-profile">
      <div className="comparison-panel__heading"><div><p className="eyebrow">Driver record</p><h2><DriverProfileLink name={history.driver.name} /></h2></div><strong>{history.stats.starts} {history.stats.starts === 1 ? 'start' : 'starts'}</strong></div>
      <p className="driver-history-stat-help">Select a statistic to see the races behind it.</p>
      <div className="driver-history-stat-grid">{statFilters.map((item) => (
        <button type="button" className={selected.key === item.key ? 'is-active' : ''} aria-pressed={selected.key === item.key}
          key={item.key} onClick={() => {
            setActiveStat(item.key)
            requestAnimationFrame(() => {
              const section = document.getElementById('driver-race-history')
              section?.focus({ preventScroll: true })
              section?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' })
            })
          }}>
          <strong>{item.value}</strong><span>{item.label}</span><small>View races</small>
        </button>
      ))}</div>
    </section>
    <DriverRaceHistory histories={[filteredHistory]} heading={selected.key === 'starts' ? 'All Races' : `${selected.label} Races`} onClear={selected.key === 'starts' ? undefined : () => setActiveStat('starts')} />
  </>
}

function DriverRaceHistory({ histories, heading = 'Race History', onClear }: { histories: Array<ReturnType<typeof calculateDriverHistory>>; heading?: string; onClear?: () => void }) {
  const raceMap = new Map<string, { race: ComparisonDataset['races'][number]; results: Map<string, ComparisonDataset['races'][number]['results'][number]> }>()
  histories.forEach((history) => history.races.forEach(({ race, result }) => {
    const item = raceMap.get(race.key) ?? { race, results: new Map() }
    item.results.set(history.driver.key, result)
    raceMap.set(race.key, item)
  }))
  const rows = [...raceMap.values()].sort((a, b) => b.race.date.localeCompare(a.race.date) || (b.race.round ?? 0) - (a.race.round ?? 0))
  return <section className="comparison-panel" id="driver-race-history" aria-labelledby="history-title" tabIndex={-1}>
    <div className="comparison-panel__heading">
      <div><p className="eyebrow">Complete record</p><h2 id="history-title">{heading}</h2></div>
      <div className="driver-history-result-count">
        <strong>{rows.length} {rows.length === 1 ? 'race' : 'races'}</strong>
        {onClear && <button type="button" onClick={onClear}>Show all races</button>}
      </div>
    </div>
    {!rows.length ? <p role="status">{onClear
      ? 'No races match this statistic. Select Show all races to clear it.'
      : 'No races match this selection. Try another series or season.'}</p> :
      <div className="comparison-race-table driver-history-table" tabIndex={0} role="region" aria-label="Race history, scrollable">
        <table aria-labelledby="history-title">
          <thead><tr>
            <th scope="col">Date</th><th scope="col">Series</th><th scope="col" className="table-name-cell">Season / Track</th>
            {histories.map(({ driver }) => <th scope="col" key={driver.key}><DriverProfileLink name={driver.name} /></th>)}
            <th scope="col">Results</th>
          </tr></thead>
          <tbody>{rows.map(({ race, results }) => {
            const title = race.eventName || race.displayTrack || race.track || 'Race results'
            return <tr key={race.key}>
              <td>{race.displayDate || race.date || 'TBD'}</td>
              <td><span className="comparison-series-tag">{seriesLabels[race.series]}</span></td>
              <td className="table-name-cell">
                <small>{race.seasonName} · Round {race.round || '—'}</small>
                <Link className="comparison-race-link" to={race.resultsUrl}>{title}</Link>
              </td>
              {histories.map(({ driver }) => {
                const result = results.get(driver.key)
                return <td key={driver.key}>{result ? <>
                  <strong>{place(result.finish)}</strong><small>Start {place(result.start)} · {result.points ?? '—'} pts</small>
                </> : <span className="driver-history-dns">Did not start</span>}</td>
              })}
              <td><details>
                <summary aria-label={`Details for ${title}, ${race.seasonName}`}>Details</summary>
                <div className="comparison-race-detail">
                  {histories.map(({ driver }) => {
                    const result = results.get(driver.key)
                    return result ? <div key={driver.key}>
                      <strong><DriverProfileLink name={driver.name} /></strong>
                      <span>Finish {place(result.finish)} · Start {place(result.start)}</span>
                      <span>Points {result.points ?? '—'} · Laps led {result.lapsLed ?? 0}</span>
                      {race.series === 'cup' && <span>Stage points {result.stagePoints ?? 0} · Stage wins {result.stageWins ?? 0}</span>}
                      <span>{result.pole ? 'Pole · ' : ''}{result.fastestLap ? 'Fastest lap · ' : ''}{result.status || 'Status unavailable'}</span>
                    </div> : null
                  })}
                  <Link to={race.resultsUrl}>View Full Race Results</Link>
                </div>
              </details></td>
            </tr>
          })}</tbody>
        </table>
      </div>}
  </section>
}

function MultiDriverComparison({ dataset, drivers, series, season }: { dataset: ComparisonDataset; drivers: DriverOption[]; series: 'all' | ComparisonSeries; season: string }) {
  const histories = drivers.map((driver) => calculateDriverHistory(dataset, driver, { series, season }))
  const pairs = drivers.flatMap((left, index) => drivers.slice(index + 1).map((right) => calculateDriverComparison(dataset, left, right, { series, season })))
  const cup = series === 'cup' || histories.some((history) => history.stats.stageWins > 0)
  return <>
    <section className="comparison-panel multi-comparison-overview"><p className="eyebrow">Career / filtered statistics</p><h2>{drivers.length}-Driver Comparison</h2><div className="multi-driver-grid">{histories.map((history) => <article key={history.driver.key}><h3><DriverProfileLink name={history.driver.name} /></h3>{historyStats(history.stats, cup, series === 'grrx-rally').map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</article>)}</div></section>
    <section className="comparison-panel">
      <p className="eyebrow">Every pairing</p>
      <h2>Head-to-Head Matchups</h2>
      <div className="multi-pair-grid">{pairs.map((pair) => (
        <article key={`${pair.driverA.key}-${pair.driverB.key}`}>
          <span>
            {pair.sharedRaces.length} {pair.sharedRaces.length === 1 ? 'race' : 'races'} together
            {pair.ties > 0 && ` · ${pair.ties} ${pair.ties === 1 ? 'tie' : 'ties'}`}
          </span>
          <div><strong><DriverProfileLink name={pair.driverA.name} /></strong><b>{pair.driverAWins}</b></div>
          <div><strong><DriverProfileLink name={pair.driverB.name} /></strong><b>{pair.driverBWins}</b></div>
          <dl className="multi-pair-stats">
            <div><dt>Avg. finish</dt><dd>{fmt(pair.sharedA.averageFinish)} / {fmt(pair.sharedB.averageFinish)}</dd></div>
            <div><dt>Top 5s</dt><dd>{pair.sharedA.top5} / {pair.sharedB.top5}</dd></div>
            <div><dt>Poles</dt><dd>{pair.sharedA.poles} / {pair.sharedB.poles}</dd></div>
            <div><dt>Fastest laps</dt><dd>{pair.sharedA.fastestLaps} / {pair.sharedB.fastestLaps}</dd></div>
            <div><dt>Laps led</dt><dd>{pair.sharedA.lapsLed} / {pair.sharedB.lapsLed}</dd></div>
          </dl>
        </article>
      ))}</div>
    </section>
    <DriverRaceHistory histories={histories} />
  </>
}

export function DriverComparisonPage() {
  const [params, setParams] = useSearchParams()
  const [slots, setDriverSlots] = useState(1)
  const driverSlots = Math.max(slots, ...[1, 2, 3, 4].filter((index) => params.has(`driver${index}`)))
  const [data, setData] = useState<ComparisonDataset | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [trackSort, setTrackSort] = useState('races')
  useEffect(() => {
    const controller = new AbortController()
    loadDriverComparisonData(controller.signal)
      .then((payload) => { if (!controller.signal.aborted) setData(payload) })
      .catch(() => {
        if (!controller.signal.aborted) setError('Driver Search is temporarily unavailable. Please try again.')
      })
    return () => controller.abort()
  }, [retry])
  const options = useMemo(() => (data ? comparisonDriverOptions(data) : []), [data])
  const originalKeys = useMemo(() => {
    const keys = new Map<string, string | null>()
    for (const race of data?.races ?? []) {
      for (const result of race.results) {
        const original = result.originalDriverKey
        if (!original || original === result.driverKey) continue
        keys.set(original, keys.has(original) && keys.get(original) !== result.driverKey ? null : result.driverKey)
      }
    }
    return keys
  }, [data])
  const findDriver = (key: string | null) => options.find((item) => item.key === key) ??
    options.find((item) => item.key === (key && originalKeys.get(key)))
  const selectedDrivers = [1, 2, 3, 4].flatMap((index) => {
    const driver = findDriver(params.get(`driver${index}`))
    return driver && ![1, 2, 3, 4].slice(0, index - 1).some((prior) => findDriver(params.get(`driver${prior}`))?.key === driver.key) ? [driver] : []
  })
  const driverA = selectedDrivers[0]
  const driverB = selectedDrivers[1]
  const series = (
    ['cup', 'gt', 'indycar', 'grrx-rally'].includes(params.get('series') ?? '') ? params.get('series') : 'all'
  ) as 'all' | ComparisonSeries
  const update = (values: Record<string, string | undefined>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        Object.entries(values).forEach(([key, value]) =>
          value && value !== 'all' ? next.set(key, value) : next.delete(key),
        )
        return next
      },
      { state: { preserveScroll: true } },
    )
  const seasons = (() => {
    if (!data) return []
    if (series === 'all')
      return [...new Set(data.races.map((race) => race.date.slice(0, 4)).filter(Boolean))]
        .sort()
        .reverse()
        .map((year) => ({ key: `year:${year}`, name: year }))
    return data.seasons
      .filter((item) => item.series === series)
      .map((item) => ({ key: item.key, name: item.name }))
  })()
  const requestedSeason = params.get('season') || 'all'
  const season = seasons.some(({ key }) => key === requestedSeason) ? requestedSeason : 'all'
  const comparison = data && selectedDrivers.length === 2
    ? calculateDriverComparison(data, driverA, driverB, { series, season }) : undefined
  const history = data && selectedDrivers.length === 1
    ? calculateDriverHistory(data, driverA, { series, season }) : undefined
  const tracks = comparison
    ? [...comparison.byTrack].sort((a, b) =>
        trackSort === 'name'
          ? a.label.localeCompare(b.label)
          : trackSort === 'a'
            ? b.driverAWins - b.driverBWins - (a.driverAWins - a.driverBWins)
            : trackSort === 'b'
              ? b.driverBWins - b.driverAWins - (a.driverBWins - a.driverAWins)
              : b.races - a.races,
      )
    : []
  if (error)
    return (
      <div className="comparison-page container">
        <ErrorState
          message={error}
          onRetry={() => {
            setError('')
            setRetry((value) => value + 1)
          }}
        />
      </div>
    )
  if (!data)
    return (
      <div className="comparison-page container">
        <LoadingState label="Loading Driver Search…" />
      </div>
    )
  const share = <ShareActions key={params.toString()} comparison={comparison}
    label={`${comparisonLeagueLabels[series]} • ${seasons.find((item) => item.key === season)?.name ?? 'All Seasons'}`} />
  const recent = comparison?.recentForm ?? []
  const wins = recent.filter((mark) => mark === 'W').length
  const losses = recent.filter((mark) => mark === 'L').length
  const summary = comparison
    ? comparison.sharedRaces.length
      ? `${comparison.driverAWins === comparison.driverBWins ? 'The matchup is tied' : `${comparison.driverAWins > comparison.driverBWins ? driverA!.name : driverB!.name} leads the matchup`} ${Math.max(comparison.driverAWins, comparison.driverBWins)}–${Math.min(comparison.driverAWins, comparison.driverBWins)} across ${comparison.sharedRaces.length} shared ${comparison.sharedRaces.length === 1 ? 'race' : 'races'}${comparison.ties ? ` with ${comparison.ties} tied result${comparison.ties === 1 ? '' : 's'}` : ''}.`
      : 'These drivers have not competed in the same GRR race under the selected filters.'
    : ''
  return (
    <div className="comparison-page">
      <header className="comparison-hero">
        <div className="container">
          <p className="eyebrow">Grassroots Racing statistics</p>
          <h1>Driver Search</h1>
          <p>Explore any GRR driver’s complete record, or compare up to four drivers.</p>
        </div>
      </header>
      <div className="container comparison-content">
        <section className="comparison-controls driver-history-controls" aria-label="Driver Search controls">
          <div className="driver-history-searches">{Array.from({ length: driverSlots }, (_, offset) => {
            const index = offset + 1
            const value = findDriver(params.get(`driver${index}`))
            return <div className="driver-history-search-row" key={index}>
              <DriverSearch label={index === 1 ? 'Find a driver' : `Driver ${index}`} value={value} options={options}
                disabledKeys={selectedDrivers.filter((driver) => driver.key !== value?.key).map((driver) => driver.key)}
                onChange={(driver) => {
                  setDriverSlots(driverSlots)
                  update({ [`driver${index}`]: driver?.key })
                }} />
              {index > 1 && <button className="driver-history-remove" type="button" aria-label={`Remove driver ${index}`} onClick={() => {
                const values: Record<string, string | undefined> = {}
                for (let move = index; move < driverSlots; move += 1) values[`driver${move}`] = params.get(`driver${move + 1}`) ?? undefined
                values[`driver${driverSlots}`] = undefined
                update(values)
                setDriverSlots(driverSlots - 1)
                requestAnimationFrame(() => document.querySelectorAll<HTMLInputElement>('.driver-history-search-row input')[index - 2]?.focus())
              }}>Remove</button>}
            </div>
          })}</div>
          {driverSlots < 4 && <button className="button button--secondary driver-history-add" type="button" onClick={() => {
            setDriverSlots(driverSlots + 1)
            requestAnimationFrame(() => document.querySelectorAll<HTMLInputElement>('.driver-history-search-row input')[driverSlots]?.focus())
          }}>+ Add Driver</button>}
          {selectedDrivers.length > 1 && <span className="driver-history-mode">Comparing {selectedDrivers.length} drivers</span>}
        </section>
        <div className="comparison-filterbar">
          <div className="filter-group" role="group" aria-label="Series filter">
            {Object.entries(seriesLabels).map(([key, label]) => (
              <button
                className={series === key ? 'filter-button is-active' : 'filter-button'}
                aria-pressed={series === key}
                type="button"
                key={key}
                onClick={() => update({ series: key, season: undefined })}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            Season
            <select value={season} onChange={(event) => update({ season: event.target.value })}>
              <option value="all">All Seasons</option>
              {seasons.map((item) => (
                <option value={item.key} key={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {season !== requestedSeason && <p role="status">This season is unavailable. Showing all seasons for the selected series.</p>}
        {selectedDrivers.length > 0 && !comparison && share}
        {!selectedDrivers.length ? (
          <section className="comparison-empty">
            <h2>Search the GRR record book</h2>
            <p>Select one driver for their complete history. Add more drivers whenever you want to compare.</p>
          </section>
        ) : history ? (
          <DriverHistoryView key={JSON.stringify([driverA.key, series, season])} history={history}
            cup={series === 'cup' || history.stats.stageWins > 0} rally={series === 'grrx-rally'} />
        ) : selectedDrivers.length > 2 ? (
          <MultiDriverComparison dataset={data} drivers={selectedDrivers} series={series} season={season} />
        ) : (
          comparison && (
            <>
              <section className="comparison-score" id="comparison-share">
                <div>
                  <small>Driver 1</small>
                  <h2><DriverProfileLink name={driverA.name} /></h2>
                </div>
                <div className="comparison-score__numbers">
                  <strong>{comparison.driverAWins}</strong>
                  <span>—</span>
                  <strong>{comparison.driverBWins}</strong>
                  <small>{comparison.sharedRaces.length} {comparison.sharedRaces.length === 1 ? 'race' : 'races'} together</small>
                </div>
                <div>
                  <small>Driver 2</small>
                  <h2><DriverProfileLink name={driverB.name} /></h2>
                </div>
                <p>{summary}</p>
                <span className="comparison-score__league">{comparisonLeagueLabels[series]}</span>
              </section>
              {share}
              <section className="comparison-panel">
                <p className="eyebrow">Career / filtered statistics</p>
                <div className="comparison-names">
                  <strong><DriverProfileLink name={driverA.name} /></strong>
                  <strong><DriverProfileLink name={driverB.name} /></strong>
                </div>
                <StatRows
                  left={comparison.careerA}
                  right={comparison.careerB}
                  cup={
                    series === 'cup' ||
                    comparison.careerA.stageWins > 0 ||
                    comparison.careerB.stageWins > 0
                  }
                />
              </section>
              <section className="comparison-panel">
                <p className="eyebrow">Head-to-head races only</p>
                <h2>Head-to-Head</h2>
                <div className="comparison-names">
                  <strong><DriverProfileLink name={driverA.name} /></strong>
                  <strong><DriverProfileLink name={driverB.name} /></strong>
                </div>
                <StatRows
                  left={comparison.sharedA}
                  right={comparison.sharedB}
                  cup={
                    series === 'cup' ||
                    comparison.sharedA.stageWins > 0 ||
                    comparison.sharedB.stageWins > 0
                  }
                />
              </section>
              {series === 'all' && comparison.bySeries.length > 0 && (
                <section className="comparison-panel">
                  <p className="eyebrow">By discipline</p>
                  <h2>By Series</h2>
                  <div className="comparison-breakdown">
                    {comparison.bySeries.map((item) => (
                      <button
                        type="button"
                        key={item.key}
                        onClick={() => update({ series: item.key, season: undefined })}
                      >
                        <strong>{item.label}</strong>
                        <span>
                          {driverA.name} {item.driverAWins} — {item.driverBWins} {driverB.name}
                        </span>
                        <small>{item.races} {item.races === 1 ? 'race' : 'races'}</small>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {recent.length > 0 && <section className="comparison-panel comparison-form">
                <p className="eyebrow">Last {recent.length} {recent.length === 1 ? 'matchup' : 'matchups'} · {driverA.name}</p>
                <div className="comparison-form__marks">
                  {recent.map((mark, index) => (
                    <span className={`is-${mark.toLowerCase()}`} key={index} role="img"
                      aria-label={mark === 'W' ? 'Win' : mark === 'L' ? 'Loss' : 'Tie'}>{mark}</span>
                  ))}
                </div>
                <strong>{wins === losses ? 'Tied' : `${wins > losses ? driverA.name : driverB.name} leads`}{' '}
                  {Math.max(wins, losses)}–{Math.min(wins, losses)}
                </strong>
              </section>}
              {comparison.sharedRaces.length > 0 && (
                <section className="comparison-panel">
                  <p className="eyebrow">Rivalry records</p>
                  <h2>Biggest Performances</h2>
                  <div className="comparison-records">
                    {comparison.biggestA && (
                      <div>
                        <span>Biggest {driverA.name} advantage</span>
                        <strong>+{comparison.biggestA.margin} positions</strong>
                        <small>{comparison.biggestA.race.eventName || comparison.biggestA.race.track}</small>
                      </div>
                    )}
                    {comparison.biggestB && (
                      <div>
                        <span>Biggest {driverB.name} advantage</span>
                        <strong>+{comparison.biggestB.margin} positions</strong>
                        <small>{comparison.biggestB.race.eventName || comparison.biggestB.race.track}</small>
                      </div>
                    )}
                    {comparison.closest && (
                      <div>
                        <span>Closest race</span>
                        <strong>
                          {comparison.closest.margin} position
                          {comparison.closest.margin === 1 ? '' : 's'}
                        </strong>
                        <small>{comparison.closest.race.eventName || comparison.closest.race.track}</small>
                      </div>
                    )}
                    {comparison.bestCombined && (
                      <div>
                        <span>Best combined finish</span>
                        <strong>
                          P{comparison.bestCombined.finishA} + P{comparison.bestCombined.finishB}
                        </strong>
                        <small>{comparison.bestCombined.race.eventName || comparison.bestCombined.race.track}</small>
                      </div>
                    )}
                    <div>
                      <span>Current streak</span>
                      <strong>
                        {comparison.currentStreak.driver === 'tie'
                          ? 'Tied result'
                          : comparison.currentStreak.driver === 'a'
                            ? driverA.name
                            : driverB.name}
                      </strong>
                      <small>
                        {comparison.currentStreak.races} race
                        {comparison.currentStreak.races === 1 ? '' : 's'}
                      </small>
                    </div>
                  </div>
                </section>
              )}
              <section className="comparison-panel">
                <div className="comparison-panel__heading">
                  <div>
                    <p className="eyebrow">Every shared start</p>
                    <h2>Races Together</h2>
                  </div>
                  <strong>{comparison.sharedRaces.length}</strong>
                </div>
                {!comparison.sharedRaces.length ? (
                  <p>No shared races found for this series or season.</p>
                ) : (
                  <>
                    <div className="comparison-race-table" tabIndex={0} role="region" aria-label="Races together, scrollable">
                      <table aria-label="Races together">
                        <thead>
                          <tr>
                            <th scope="col">Date</th>
                            <th scope="col">Series</th>
                            <th className="table-name-cell" scope="col">Track</th>
                            <th scope="col"><DriverProfileLink name={driverA.name} /></th>
                            <th scope="col"><DriverProfileLink name={driverB.name} /></th>
                            <th scope="col">Winner</th>
                            <th scope="col">Results</th>
                          </tr>
                        </thead>
                        <tbody>
                          {comparison.sharedRaces.map((item) => (
                            <tr key={item.race.key}>
                              <td>{item.race.displayDate || item.race.date || 'TBD'}</td>
                              <td>{seriesLabels[item.race.series]}</td>
                              <td className="table-name-cell"><Link className="comparison-race-link" to={item.race.resultsUrl}>{item.race.eventName || item.race.displayTrack || item.race.track}</Link></td>
                              <td className={item.winner === 'a' ? 'is-winner' : item.winner === 'b' ? 'is-loser' : ''}>
                                {place(item.finishA)}
                              </td>
                              <td className={item.winner === 'b' ? 'is-winner' : item.winner === 'a' ? 'is-loser' : ''}>
                                {place(item.finishB)}
                              </td>
                              <td>
                                {item.winner === 'tie'
                                  ? 'Tie'
                                  : item.winner === 'a'
                                    ? driverA.name
                                    : driverB.name}
                              </td>
                              <td>
                                <details>
                                  <summary aria-label={`Details for ${item.race.eventName || item.race.track}, ${item.race.seasonName}`}>Details</summary>
                                  <div className="comparison-race-detail">
                                    <span>
                                      Round {item.race.round ?? '—'} • {item.race.seasonName}
                                    </span>
                                    <span>
                                      Starts: {place(item.driverA.start)} / {place(item.driverB.start)}
                                    </span>
                                    <span>
                                      Points: {item.driverA.points ?? '—'} /{' '}
                                      {item.driverB.points ?? '—'}
                                    </span>
                                    {raceWinnerName(item.race) && (
                                      <span>Race winner: {raceWinnerName(item.race)}</span>
                                    )}
                                    <span>Position difference: {item.margin} {item.margin === 1 ? 'position' : 'positions'}</span>
                                    <span>
                                      Laps led: {item.driverA.lapsLed ?? 0} /{' '}
                                      {item.driverB.lapsLed ?? 0}
                                    </span>
                                    <span>
                                      Pole:{' '}
                                      {item.driverA.pole
                                        ? driverA.name
                                        : item.driverB.pole
                                          ? driverB.name
                                          : 'Neither'}
                                    </span>
                                    <span>
                                      Fastest lap:{' '}
                                      {item.driverA.fastestLap
                                        ? driverA.name
                                        : item.driverB.fastestLap
                                          ? driverB.name
                                          : 'Neither'}
                                    </span>
                                    {item.race.series === 'cup' && (
                                      <span>
                                        Stage points: {item.driverA.stagePoints ?? 0} /{' '}
                                        {item.driverB.stagePoints ?? 0}
                                      </span>
                                    )}
                                    {item.race.series === 'gt' && (
                                      <span>
                                        Class: {item.driverA.className} / {item.driverB.className}
                                        {item.differentGtClasses
                                          ? ' • Compared by overall finish'
                                          : ''}
                                        {' • '}Class P{item.driverA.classFinish ?? '—'} / P
                                        {item.driverB.classFinish ?? '—'} • Overall P
                                        {item.driverA.overallFinish ?? '—'} / P
                                        {item.driverB.overallFinish ?? '—'}
                                      </span>
                                    )}
                                    <Link to={item.race.resultsUrl}>View Full Race Results</Link>
                                  </div>
                                </details>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="comparison-race-cards">
                      {comparison.sharedRaces.map((item) => (
                        <details key={item.race.key}>
                          <summary>
                            <strong><Link className="comparison-race-link" to={item.race.resultsUrl}>{item.race.eventName || item.race.displayTrack || item.race.track}</Link></strong>
                            <span>
                              {seriesLabels[item.race.series]} • {item.race.displayDate || item.race.date || 'TBD'}
                            </span>
                            <span className={item.winner === 'a' ? 'is-winner' : item.winner === 'b' ? 'is-loser' : ''}>
                              {driverA.name} <b>{place(item.finishA)}</b>
                            </span>
                            <span className={item.winner === 'b' ? 'is-winner' : item.winner === 'a' ? 'is-loser' : ''}>
                              {driverB.name} <b>{place(item.finishB)}</b>
                            </span>
                            <small>
                              {item.winner === 'tie'
                                ? 'Tied finish'
                                : `${item.winner === 'a' ? driverA.name : driverB.name} +${item.margin} ${item.margin === 1 ? 'position' : 'positions'}`}
                            </small>
                          </summary>
                          <div>
                            <p>
                              Round {item.race.round ?? '—'} • {item.race.seasonName}
                            </p>
                            <p>
                              Starts: {place(item.driverA.start)} / {place(item.driverB.start)}
                            </p>
                            <p>
                              Points: {item.driverA.points ?? '—'} / {item.driverB.points ?? '—'}
                            </p>
                            {raceWinnerName(item.race) && (
                              <p>Race winner: {raceWinnerName(item.race)}</p>
                            )}
                            <p>Position difference: {item.margin} {item.margin === 1 ? 'position' : 'positions'}</p>
                            <p>
                              Laps led: {item.driverA.lapsLed ?? 0} / {item.driverB.lapsLed ?? 0}
                            </p>
                            <p>
                              Pole:{' '}
                              {item.driverA.pole
                                ? driverA.name
                                : item.driverB.pole
                                  ? driverB.name
                                  : 'Neither'}
                            </p>
                            <p>
                              Fastest lap:{' '}
                              {item.driverA.fastestLap
                                ? driverA.name
                                : item.driverB.fastestLap
                                  ? driverB.name
                                  : 'Neither'}
                            </p>
                            {item.race.series === 'cup' && (
                              <p>
                                Stage points: {item.driverA.stagePoints ?? 0} /{' '}
                                {item.driverB.stagePoints ?? 0}
                              </p>
                            )}
                            {item.race.series === 'gt' && (
                              <p>
                                {item.driverA.className} / {item.driverB.className}
                                {item.differentGtClasses ? ' • Overall finish compared' : ''}
                                {' • '}Class P{item.driverA.classFinish ?? '—'} / P
                                {item.driverB.classFinish ?? '—'} • Overall P
                                {item.driverA.overallFinish ?? '—'} / P
                                {item.driverB.overallFinish ?? '—'}
                              </p>
                            )}
                            <Link className="button button--compact" to={item.race.resultsUrl}>
                              View Full Race Results
                            </Link>
                          </div>
                        </details>
                      ))}
                    </div>
                  </>
                )}
              </section>
              {tracks.length > 0 && (
                <section className="comparison-panel">
                  <div className="comparison-panel__heading">
                    <div>
                      <p className="eyebrow">Shared-race records</p>
                      <h2>By Track</h2>
                    </div>
                    <label>
                      Sort
                      <select
                        value={trackSort}
                        onChange={(event) => setTrackSort(event.target.value)}
                      >
                        <option value="races">Most races together</option>
                        <option value="a">Driver 1 advantage</option>
                        <option value="b">Driver 2 advantage</option>
                        <option value="name">Track name</option>
                      </select>
                    </label>
                  </div>
                  <div className="comparison-track-grid">
                    {tracks.map((item) => (
                      <div key={item.key}>
                        <strong>{item.label}</strong>
                        <span>
                          {item.driverAWins}–{item.driverBWins}
                          {item.ties ? `–${item.ties} ties` : ''}
                        </span>
                        <small>
                          {item.races} race{item.races === 1 ? '' : 's'}
                        </small>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )
        )}
      </div>
    </div>
  )
}
