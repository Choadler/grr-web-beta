import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLeagueStatus } from '../services/leagueStatus'
import { easternDate, bulkCalendarFilename, calendarFilename, googleCalendarUrl, icsCalendar, loadCombinedSchedule, monthDays, multiEventIcs, scheduleDisplay, shiftMonth, sortSchedule, updateScheduleParams, validMonth, type CombinedScheduleEvent, type ScheduleDisplay, type ScheduleSeason, type ScheduleSeries } from '../services/combinedSchedule'

type HistoryView = 'all' | 'upcoming' | 'completed'
type BulkScope = 'upcoming' | 'all'
const seriesLabels: Record<'all' | ScheduleSeries, string> = { all: 'All GRR series', cup: 'Cup Series', gt: 'GT League', indycar: 'IndyCar', 'grrx-rally': 'GRRx Rally' }
const seriesOptions = Object.entries(seriesLabels) as ['all' | ScheduleSeries, string][]
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const currentMonth = () => validMonth(null)
const calendarDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
function niceDate(event: CombinedScheduleEvent) {
  const date = Date.parse(event.date + 'T12:00:00Z')
  return Number.isFinite(date) ? calendarDate.format(date) : 'Date TBD'
}
const monthLabel = (month: string) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`))

function raceTimeLabel({ time, timezone }: CombinedScheduleEvent) {
  if (!time || !timezone) return null
  const zone = timezone === 'America/New_York' ? 'ET' : timezone
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return `${time} ${zone}`
  const hour = Number(time.slice(0, 2))
  return `${hour % 12 || 12}${time.slice(2)} ${hour < 12 ? 'AM' : 'PM'} ${zone}`
}

function downloadCalendar(content: string | undefined, filename: string) {
  if (!content) return
  const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function CalendarActions({ event }: { event: CombinedScheduleEvent }) {
  if (!event.date || event.state !== 'upcoming') return null
  const google = googleCalendarUrl(event, window.location.origin)
  return <div className="schedule-card__calendar" role="group" aria-label={`Calendar options for ${event.name}`}>
    {google && <a href={google} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>}
    <button type="button" onClick={() => downloadCalendar(icsCalendar(event, window.location.origin), calendarFilename(event))}>Download Calendar Event</button>
  </div>
}

function Winner({ event, compact = false }: { event: CombinedScheduleEvent; compact?: boolean }) {
  if (event.state !== 'completed') return null
  const winner = event.winners.length ? event.winners.join(' · ') : event.resultsUrl ? 'Results available' : 'Winner unavailable'
  return <span className={compact ? 'calendar-event__winner' : 'schedule-card__winner'}><span>{event.winners.length > 1 ? 'Winners' : 'Winner'}</span><strong>{winner}</strong></span>
}

function EventCard({ event }: { event: CombinedScheduleEvent }) {
  const body = <><div className="schedule-card__date"><strong>{niceDate(event)}</strong><span>{raceTimeLabel(event) ?? (event.date ? 'All-day calendar date' : 'Time TBD')}</span></div><div className="schedule-card__main"><div className="schedule-card__badges"><span className={`series-badge series-badge--${event.series}`}>{event.seriesLabel}</span><span className={`event-status event-status--${event.state}`}>{event.statusLabel}</span></div><h3>{event.name}</h3><p>{event.season}{event.round ? ` · Round ${event.round}` : ''}{event.track && event.track !== event.name ? ` · ${event.track}` : ''}</p><Winner event={event} /></div></>
  return <article className={`schedule-card schedule-card--${event.state}`}>
    {event.resultsUrl ? <Link className="schedule-card__result-link" to={event.resultsUrl} aria-label={`View results for ${event.name}, ${event.seriesLabel}, ${event.season}`}>{body}<span className="schedule-card__view">View results →</span></Link> : <div className="schedule-card__content">{body}</div>}
    <CalendarActions event={event} />
  </article>
}

function CalendarEvent({ event }: { event: CombinedScheduleEvent }) {
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const time = raceTimeLabel(event)
  const className = `calendar-event calendar-event--${event.series} calendar-event--${event.state}`
  const content = <>
    <span className="calendar-event__title">{event.name}</span>
    <span className="calendar-event__meta">{event.seriesLabel} · {event.statusLabel}</span>
    {event.state === 'upcoming' && time && <strong>{time}</strong>}
    <Winner event={event} compact />
  </>
  if (event.resultsUrl) return <Link className={className} to={event.resultsUrl}
    aria-label={`View results for ${event.name}, ${event.seriesLabel}, ${event.season}`}>{content}</Link>
  return <div className="calendar-event-wrap" onKeyDown={(key) => {
    if (key.key === 'Escape' && expanded) {
      setExpanded(false)
      trigger.current?.focus()
    }
  }}>
    <button ref={trigger} className={className} type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {content}
      <span className="calendar-event__toggle">{expanded ? 'Hide details −' : 'Details +'}</span>
    </button>
    {expanded && <div className="calendar-event__details">
      <strong>{event.season}{event.round ? ` · Round ${event.round}` : ''}</strong>
      <span>{event.track ?? 'Location unavailable'}</span>
      {event.state !== 'upcoming' && time && <span>{time}</span>}
      {!time && <span>Time unavailable{event.state === 'upcoming' && '. Calendar export is all day'}.</span>}
      <CalendarActions event={event} />
    </div>}
  </div>
}

function MonthCalendar({ events, month, setMonth }: { events: CombinedScheduleEvent[]; month: string; setMonth: (month: string, preserveScroll?: boolean) => void }) {
  const { leading, days } = monthDays(month)
  const dated = events.filter((event) => event.date?.startsWith(month))
  const byDate = new Map<string, CombinedScheduleEvent[]>()
  dated.forEach((event) => byDate.set(event.date!, [...(byDate.get(event.date!) ?? []), event]))
  const today = easternDate()
  return <section className="month-calendar" aria-labelledby="calendar-month-title">
    <div className="month-calendar__toolbar"><div className="month-calendar__title"><span>Race calendar</span><h2 id="calendar-month-title" aria-live="polite">{monthLabel(month)}</h2></div><div className="month-calendar__nav"><button className="month-calendar__step" type="button" onClick={() => setMonth(shiftMonth(month, -1), true)} aria-label="Previous month"><span aria-hidden="true">←</span> Previous</button><button type="button" onClick={() => setMonth(currentMonth())}>Today</button><button className="month-calendar__step" type="button" onClick={() => setMonth(shiftMonth(month, 1), true)} aria-label="Next month">Next <span aria-hidden="true">→</span></button></div></div>
    {!dated.length && <p className="schedule-empty">No races match these filters in {monthLabel(month)}.</p>}
    <div className="month-calendar__weekdays" aria-hidden="true">{weekdays.map((day) => <span key={day}>{day.slice(0, 3)}</span>)}</div>
    <div className="month-calendar__grid" role="list" aria-label={`${monthLabel(month)} race calendar`}>{Array.from({ length: leading }, (_, index) => <div className="month-calendar__blank" aria-hidden="true" key={`blank-${index}`} />)}{days.map((date) => { const dayEvents = byDate.get(date) ?? []; const isToday = date === today; return <section className={`month-calendar__day${dayEvents.length ? ' has-events' : ''}${isToday ? ' is-today' : ''}`} role="listitem" aria-label={`${Number(date.slice(-2))}, ${dayEvents.length} race${dayEvents.length === 1 ? '' : 's'}`} key={date}><time dateTime={date} aria-current={isToday ? 'date' : undefined}>{Number(date.slice(-2))}</time><div>{dayEvents.map((event) => <CalendarEvent event={event} key={event.id} />)}</div></section> })}</div>
    <div className="month-agenda" role="group" aria-label={`${monthLabel(month)} race agenda`}>{dated.length ? sortSchedule(dated, 'upcoming').map((event) => <div className="month-agenda__row" key={event.id}><time dateTime={event.date}>{niceDate(event)}</time><CalendarEvent event={event} /></div>) : null}</div>
  </section>
}

function BulkCalendar({ seasons, selectedSeason }: { seasons: ScheduleSeason[]; selectedSeason: string }) {
  const [open, setOpen] = useState(false)
  const [requestedSeries, setSeries] = useState<'all' | ScheduleSeries>('all')
  const { isActive } = useLeagueStatus()
  const [scope, setScope] = useState<BulkScope>('upcoming')
  const [useSeason, setUseSeason] = useState(selectedSeason !== 'all')
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const exportRequest = useRef<AbortController>(undefined)
  useEffect(() => () => exportRequest.current?.abort(), [])
  const availableSeries = seriesOptions.filter(([key]) => key === 'all' || isActive(key) || scope === 'all' && seasons.some((season) => season.series === key))
  const series = availableSeries.find(([key]) => key === requestedSeries)?.[0] ?? 'all'
  const exportCalendar = async () => {
    const controller = new AbortController()
    exportRequest.current = controller
    setExporting(true)
    setMessage('')
    try {
      const result = await loadCombinedSchedule(controller.signal, { series, season: useSeason ? selectedSeason : 'all' })
      const selected = result.events.filter((event) => (isActive(event.series) || event.state === 'completed') &&
        (scope === 'all' || event.state === 'upcoming') && (!useSeason || selectedSeason !== 'current' || isActive(event.series)))
      const content = multiEventIcs(selected, window.location.origin)
      if (content) downloadCalendar(content, bulkCalendarFilename(series))
      if (result.unavailableSeries.length) setMessage('Some series were unavailable for this export.')
      else if (!content) setMessage('No dated races match this calendar selection.')
    } catch {
      if (!controller.signal.aborted) setMessage('The calendar download is temporarily unavailable.')
    } finally {
      if (!controller.signal.aborted) setExporting(false)
    }
  }
  return <section className="bulk-calendar" aria-labelledby={open ? "bulk-calendar-title" : undefined}><button className="button" type="button" aria-expanded={open} aria-controls={open ? "bulk-calendar-options" : undefined} onClick={() => setOpen(!open)}>Add Schedule to Calendar</button>{open && <div id="bulk-calendar-options"><div><p className="eyebrow">One-time calendar import</p><h2 id="bulk-calendar-title">Add a GRR schedule</h2><p>Download the selected races as one calendar file. Download again after schedule changes.</p></div><div className="bulk-calendar__controls"><label><span>Series</span><select value={series} onChange={(event) => setSeries(event.target.value as 'all' | ScheduleSeries)}>{availableSeries.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label><span>Events included</span><select value={scope} onChange={(event) => setScope(event.target.value as BulkScope)}><option value="upcoming">Upcoming races only</option><option value="all">All available races, including history</option></select></label>{selectedSeason !== 'all' && <label className="bulk-calendar__check"><input type="checkbox" checked={useSeason} onChange={(event) => setUseSeason(event.target.checked)} /><span>Use the selected season filter</span></label>}</div><div className="bulk-calendar__actions"><button type="button" disabled={exporting} onClick={exportCalendar}>Download for Google Calendar import</button><button type="button" disabled={exporting} onClick={exportCalendar}>Download for Apple Calendar</button></div>{(exporting || message) && <p role="status">{exporting ? 'Preparing calendar…' : message}</p>}<p className="bulk-calendar__note">In Google Calendar, use Settings → Import &amp; export to import the downloaded file. Apple Calendar and other compatible apps can open it directly.</p></div>}</section>
}

export function SchedulePage() {
  const [params, setParams] = useSearchParams()
  const { isActive } = useLeagueStatus()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; payload?: Awaited<ReturnType<typeof loadCombinedSchedule>> }>()
  const requestedHistory = params.get('history') ?? params.get('view')
  const history = (['all', 'upcoming', 'completed'].includes(requestedHistory ?? '') ? requestedHistory : 'all') as HistoryView
  const display = scheduleDisplay(params.get('display'))
  const month = validMonth(params.get('month'))
  const season = params.get('season') ?? (history === 'completed' ? 'all' : 'current')
  const catalog = loaded?.payload?.seasons ?? []
  const availableSeries = seriesOptions.filter(([key]) => key === 'all' || isActive(key) || history === 'completed' && catalog.some((entry) => entry.series === key))
  const requestedSeries = params.get('series')
  const series = availableSeries.find(([key]) => key === requestedSeries)?.[0] ??
    (history === 'completed' && seriesOptions.some(([key]) => key === requestedSeries) ? requestedSeries as ScheduleSeries : 'all')
  const loadKey = series + ':' + season + ':' + attempt
  useEffect(() => {
    const controller = new AbortController()
    loadCombinedSchedule(controller.signal, { series, season })
      .then((payload) => setLoaded({ key: loadKey, payload }))
      .catch(() => { if (!controller.signal.aborted) setLoaded({ key: loadKey }) })
    return () => controller.abort()
  }, [loadKey, series, season])
  const payload = loaded?.key === loadKey ? loaded.payload : undefined
  const status = loaded?.key !== loadKey ? 'loading' : payload ? 'ready' : 'error'
  const partial = payload?.unavailableSeries ?? []
  const events = (payload?.events ?? []).filter((event) => isActive(event.series) || event.state === 'completed')
  const seasons = catalog.filter((event) => series === 'all' || event.series === series)
  const update = (key: string, value: string, defaultValue: string, preserveScroll = true) => setParams(updateScheduleParams(params, key, value, defaultValue), preserveScroll ? { state: { preserveScroll: true } } : undefined)
  const seasonEvents = events.filter((event) => (series === 'all' || event.series === series) && (season === 'all' || season === 'current' && event.seasonStatus === 'active' && isActive(event.series) || season === `${event.series}:${event.seasonId}`))
  const filtered = seasonEvents.filter((event) => history === 'all' || history === 'completed' && event.state === 'completed' || history === 'upcoming' && event.state !== 'completed')
  const upcoming = sortSchedule(filtered.filter((event) => event.state !== 'completed'), 'upcoming')
  const completed = sortSchedule(filtered.filter((event) => event.state === 'completed'), 'completed')
  const setDisplay = (value: ScheduleDisplay) => update('display', value, 'calendar')
  return <><header className="page-hero page-hero--compact schedule-hero"><div className="container"><p className="eyebrow">Every GRR series · One calendar</p><h1>Race Schedule</h1><p>Upcoming races and historical results across Grassroots Racing.</p></div></header><div className="page-content page-content--tight container schedule-page">
    <div className="schedule-view-toggle" role="group" aria-label="Schedule display"><button type="button" className={display === 'calendar' ? 'is-active' : ''} aria-pressed={display === 'calendar'} onClick={() => setDisplay('calendar')}>Calendar</button><button type="button" className={display === 'list' ? 'is-active' : ''} aria-pressed={display === 'list'} onClick={() => setDisplay('list')}>List</button></div>
    <form className="schedule-filters" aria-label="Schedule filters" onReset={(event) => { event.preventDefault(); setParams(display === 'list' ? { display: 'list' } : {}) }}><label><span>Series</span><select value={series} onChange={(event) => update('series', event.target.value, 'all')}>{availableSeries.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label><span>Season</span><select value={season} onChange={(event) => update('season', event.target.value, history === 'completed' ? 'all' : 'current')}>{!['current', 'all'].includes(season) && !seasons.some(item => season === item.series + ':' + item.seasonId) && <option value={season} disabled>{status === 'loading' ? 'Loading season…' : 'Season unavailable'}</option>}<option value="current">Current seasons</option><option value="all">All seasons</option>{seasons.map((event) => <option value={`${event.series}:${event.seasonId}`} key={`${event.series}:${event.seasonId}`}>{series === 'all' ? `${event.seriesLabel} · ` : ''}{event.season}{event.seasonStatus === 'active' && isActive(event.series) ? ' — Current' : ''}</option>)}</select></label><fieldset><legend>Event history</legend>{(['all', 'upcoming', 'completed'] as HistoryView[]).map((item) => <button type="button" className={history === item ? 'filter-button is-active' : 'filter-button'} aria-pressed={history === item} onClick={() => update('history', item, 'all')} key={item}>{item === 'all' ? 'All events' : item[0].toUpperCase() + item.slice(1)}</button>)}</fieldset><button className="schedule-filters__reset" type="reset">Reset filters</button></form>
    <BulkCalendar seasons={catalog} selectedSeason={season} />
    {status === 'loading' && <div className="state-message" role="status">Loading the complete GRR schedule…</div>}{status === 'error' && <div className="state-message" role="alert"><strong>Schedule unavailable</strong><button className="button" type="button" onClick={() => setAttempt(n => n + 1)}>Try again</button></div>}{partial.length > 0 && <p className="schedule-notice" role="status">Some series are temporarily unavailable; available schedule data is shown.</p>}
    {status === 'ready' && display === 'calendar' && <MonthCalendar events={filtered} month={month} setMonth={(value, preserveScroll) => update('month', value, currentMonth(), preserveScroll)} />}
    {status === 'ready' && display === 'list' && history !== 'completed' && <section className="schedule-section" aria-labelledby="upcoming-title"><div className="schedule-section__heading"><div><p className="eyebrow">Next on track</p><h2 id="upcoming-title">Upcoming Events</h2></div><span>{upcoming.length} event{upcoming.length === 1 ? '' : 's'}</span></div>{upcoming.length ? <div className="schedule-list">{upcoming.map((event) => <EventCard event={event} key={event.id} />)}</div> : <p className="schedule-empty">No upcoming events match these filters.</p>}</section>}
    {status === 'ready' && display === 'list' && history !== 'upcoming' && <section className="schedule-section schedule-section--past" aria-labelledby="past-title"><div className="schedule-section__heading"><div><p className="eyebrow">{completed.some(event => event.series === 'gt' && event.statusLabel === 'Unofficial results') ? 'Race history' : 'Official history'}</p><h2 id="past-title">Completed Races</h2></div><span>{completed.length} race{completed.length === 1 ? '' : 's'}</span></div>{completed.length ? <div className="schedule-list">{completed.map((event) => <EventCard event={event} key={event.id} />)}</div> : <p className="schedule-empty">No completed races match these filters.</p>}</section>}
  </div></>
}
