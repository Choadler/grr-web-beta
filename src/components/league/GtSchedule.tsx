import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DriverProfileLink } from '../DriverProfileLink'
import { ScheduleDriverMark } from './ScheduleDriverMark'
import { gtLogoUrl, loadGtSchedule } from '../../services/gtSchedule'
import type { GtScheduleEvent, GtSchedulePayload, ScheduleDriver } from '../../types/gtSchedule'
import { normalizeScheduleDate } from '../../utils/raceTime'

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

function GtHonor({ label, driver }: { label: string; driver?: ScheduleDriver }) {
  return <div className="cup-race__honor">
    <div className="cup-race__honor-label">
      {driver && <ScheduleDriverMark key={driver.photo} name={driver.name} photo={driver.photo} />}
      <small>{label}</small>
    </div>
    <span className="cup-race__winner">{driver ? <DriverProfileLink name={driver.name} series="gt" /> : '—'}</span>
  </div>
}

function GtRaceCard({ event, season, classes, next }: Pick<GtSchedulePayload, 'season' | 'classes'> & {
  event: GtScheduleEvent
  next: boolean
}) {
  const date = event.date ? new Date(event.date + 'T00:00:00Z') : null
  const time = new Date('2000-01-01T' + season.raceTime + ':00Z')
  const zone = season.timezone === 'America/New_York' ? 'ET' : season.timezone
  const completed = event.status === 'completed'
  const logo = event.logoDataUrl ?? (event.logoId ? gtLogoUrl(event.logoId) : '')
  const [failedLogo, setFailedLogo] = useState('')
  const resultsUrl = '/pages/gt-race-results?' + new URLSearchParams({ season: season.id, event: event.eventId })
  return <article className={`cup-race gt-race${next ? ' cup-race--next' : ''}`}>
    <div className="cup-race__date">
      <div className="gt-race__date-text">
        <small>{date ? weekday.format(date) : 'Date'}</small>
        <strong>{date ? day.format(date) : 'TBD'}</strong>
        {date && Number.isFinite(+time) && <time dateTime={event.date + 'T' + season.raceTime}>{clock.format(time)} {zone}</time>}
      </div>
      {logo && logo !== failedLogo && <img className="gt-race__logo" src={logo} alt="" width="144" height="56" loading="lazy" onError={() => setFailedLogo(logo)} />}
    </div>
    <div className="cup-race__event">
      <div>
        <small>Round {event.round} · {event.format === 'endurance' ? 'Endurance' : 'Sprint'}</small>
        <h3>{event.track}</h3>
        {event.trackConfig && event.trackConfig !== event.track && <p>{event.trackConfig}</p>}
      </div>
    </div>
    {completed
      ? <Link className="button button--secondary" to={resultsUrl}>{event.official == null ? 'Race results' : event.official ? 'Official results' : 'Unofficial results'} <span aria-hidden="true">→</span></Link>
      : <div className="cup-race__info"><strong>{next ? 'Next race' : event.date ? 'Upcoming' : 'Date TBD'}</strong></div>}
    {completed && classes.length > 0 && <div className="gt-race__classes" role="region" aria-label={`Round ${event.round} class honors`} tabIndex={0}>
      {classes.map(({ key, label }) => <section key={key} className="gt-race__class" aria-label={label}>
        <h4>{label}</h4>
        <div className="cup-race__honors">
          <GtHonor label="Winner" driver={event.honors[key]?.winner} />
          <GtHonor label="Pole" driver={event.honors[key]?.pole} />
        </div>
      </section>)}
    </div>}
  </article>
}

export function GtSchedule({ season }: { season: string | null }) {
  const [payload, setPayload] = useState<GtSchedulePayload>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    loadGtSchedule(season, controller.signal).then((result) => {
      if (!controller.signal.aborted) setPayload(result)
    }).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [season, retry])

  if (error) return <p role="alert">The GT schedule is temporarily unavailable. <button className="button button--secondary" onClick={() => { setError(false); setRetry(retry + 1) }}>Retry</button></p>
  if (!payload) return <p role="status">Loading GT schedule…</p>
  if (!payload.schedule.length) return <p>This season has no scheduled races.</p>

  const events = payload.schedule.map((event) => {
    const date = normalizeScheduleDate(event.date)
    return { ...event, date: Number.isFinite(Date.parse(date + 'T00:00:00Z')) ? date : '' }
  }).sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99') || a.round - b.round)
  const next = payload.season.status === 'active' ? events.find((event) => event.status === 'scheduled' && event.date) : undefined
  const groups = new Map<string, GtScheduleEvent[]>()
  for (const event of events) {
    const month = event.date.slice(0, 7)
    const group = groups.get(month) ?? []
    group.push(event)
    groups.set(month, group)
  }

  return <div className="cup-schedule">
    {[...groups].map(([month, races]) => <section className="cup-schedule__month" key={month} aria-labelledby={`gt-month-${month || 'tbd'}`}>
      <h2 id={`gt-month-${month || 'tbd'}`}>{month ? monthName.format(new Date(month + '-01T00:00:00Z')) : 'Dates TBD'}</h2>
      {races.map((event) => <GtRaceCard key={event.eventId} event={event} season={payload.season} classes={payload.classes} next={event === next} />)}
    </section>)}
  </div>
}
