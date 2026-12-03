import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  cupLogoUrl, cupResultsUrl, cupScheduleState, groupCupEvents, loadCupSchedule, nextCupEvent,
  type CupScheduleEvent,
} from '../../services/cupSchedule'

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
const calendarDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const calendarMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

function DriverMark({ name, photo }: { name: string; photo?: string | null }) {
  const [failed, setFailed] = useState(false)
  if (photo && !failed) return <img className="cup-race__avatar" src={photo} alt="" width="22" height="22" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  return <span className="cup-race__avatar" aria-hidden="true">{name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('')}</span>
}

export function CupRaceCard({ event, season, next = false, now, preview = false, logo }: {
  event: CupScheduleEvent; season: string; next?: boolean; now?: number; preview?: boolean; logo?: string
}) {
  const [previewTime] = useState(Date.now)
  const date = event.date ? new Date(event.date + 'T00:00:00Z') : null
  const time = new Date('2000-01-01T' + event.time + ':00Z')
  const image = logo ?? (event.logoId ? cupLogoUrl(event.logoId) : '')
  const [failedLogo, setFailedLogo] = useState('')
  const winner = event.winner
  return <article className={['cup-race', event.chase ? 'cup-race--chase' : '', next ? 'cup-race--next' : ''].join(' ')}>
    <div className="cup-race__date">
      <small>{date ? weekday.format(date) : 'Round ' + event.round}</small>
      <strong>{date ? calendarDay.format(date) : 'TBD'}</strong>
      {date && Number.isFinite(+time) && <time dateTime={event.date + 'T' + event.time}>{clock.format(time)} ET</time>}
    </div>
    <div className="cup-race__event">
      <div><small>Round {event.round}{event.chase ? ' · Chase' : ''}</small>
        <h3>{event.eventName}</h3>
        {event.track !== event.eventName && <p>{event.track}</p>}
        {event.distance && <p>{event.distance}</p>}
        {event.status === 'completed' && event.description && <p>{event.description}</p>}
      </div>
      {image && image !== failedLogo && <img className="cup-race__logo" src={image} alt="" width="172" height="64" loading="lazy" onError={() => setFailedLogo(image)} />}
    </div>
    <div className="cup-race__info">
      {event.status === 'completed' && (winner || event.pole) ? <>
        <div className="cup-race__honors">
          {winner && <div className="cup-race__honor">
            <div className="cup-race__honor-label">
              <DriverMark key={event.profilePhoto} name={winner} photo={event.profilePhoto} />
              <small>Winner</small>
            </div>
            {!preview && event.winnerId
              ? <Link className="cup-race__winner" to={`/driver-profile?${new URLSearchParams({ name: winner, series: 'cup' })}`}>{winner}</Link>
              : <span className="cup-race__winner">{winner}</span>}
            {event.carNumber && <small>#{event.carNumber}</small>}
          </div>}
          {event.pole && <div className="cup-race__honor">
            <div className="cup-race__honor-label">
              <DriverMark key={event.poleProfilePhoto} name={event.pole} photo={event.poleProfilePhoto} />
              <small>Pole</small>
            </div>
            {preview ? <span className="cup-race__pole">{event.pole}</span> : <Link className="cup-race__pole" to={`/driver-profile?${new URLSearchParams({ name: event.pole, series: 'cup' })}`}>{event.pole}</Link>}
          </div>}
        </div>
        {event.eventStatus !== 'scheduled' && <small>Schedule status · {event.eventStatus}</small>}
      </> : <>
        <strong>{next ? event.eventStatus === 'postponed' ? 'Next race · Postponed' : 'Next race' : cupScheduleState(event, now ?? previewTime)}</strong>
        {event.description && <p>{event.description}</p>}
      </>}
    </div>
    {event.status === 'completed' && (preview ? <span className="button button--secondary">Race results →</span> :
      <Link className="button button--secondary" to={cupResultsUrl(season, event.eventId)}>Race results <span aria-hidden="true">→</span></Link>)}
  </article>
}

export function CupSchedule({ season }: { season: string | null }) {
  const [payload, setPayload] = useState<Awaited<ReturnType<typeof loadCupSchedule>>>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    loadCupSchedule(season, controller.signal).then(setPayload).catch(() => {
      if (!controller.signal.aborted) setError('The Cup schedule is temporarily unavailable.')
    })
    return () => controller.abort()
  }, [season, retry])

  if (error) return <p role="alert">{error} <button className="button button--secondary" onClick={() => { setError(''); setRetry(retry + 1) }}>Retry</button></p>
  if (!payload) return <p role="status">Loading Cup schedule…</p>
  const groups = groupCupEvents(payload.schedule)
  const next = payload.season.status === 'active' ? nextCupEvent(payload.schedule, now) : undefined
  return <div className="cup-schedule">
    {payload.schedule.some((event) => event.chase) && <p className="cup-schedule__legend">Chase for the Cup</p>}
    {!groups.size && <p>This season has no imported races.</p>}
    {[...groups].map(([month, events]) => <section key={month} className="cup-schedule__month" aria-labelledby={'cup-month-' + month}>
      <h2 id={'cup-month-' + month}>{month === 'TBD' ? 'Dates TBD' : calendarMonth.format(new Date(month + '-01T00:00:00Z'))}</h2>
      {events.map((event) => <CupRaceCard key={event.eventId} event={event} season={payload.season.id} next={next?.eventId === event.eventId} now={now} />)}
    </section>)}
  </div>
}
