import { useEffect, useMemo, useState } from 'react'
import type { RaceEvent, RaceEventsLoader } from '../../types/league'
import { GtDecisions } from './GtDecisions'
import { OverlayDialog } from '../OverlayDialog'
import { EmptyState, ErrorState, LoadingState } from './States'
import { LiveDataTable, type LiveColumn } from './LiveDataTable'
import type { PngExportOptions } from '../../utils/tableExport'
import { defaultRaceSessionIndex, isOverallSession } from '../../utils/raceSessionSelection'
import {
  certificateWinners,
  downloadRaceWinnerCertificates,
  type CertificateLeague,
} from '../../utils/raceWinnerCertificate'

const raceColumns: LiveColumn[] = [
  { key: 'position', label: 'Pos' },
  { key: 'driver', label: 'Driver' },
  { key: 'start', label: 'Start' },
  { key: 'interval', label: 'Int' },
  { key: 'laps', label: 'Laps' },
  { key: 'led', label: 'Led' },
  { key: 'racePoints', label: 'Race Pts' },
  { key: 'stagePoints', label: 'Stg Pts' },
  { key: 'bonus', label: 'Bonus' },
  { key: 'penalty', label: 'Pen' },
  { key: 'total', label: 'Total' },
  { key: 'incidents', label: 'Inc' },
  { key: 'status', label: 'Status' },
  { key: 'passes', label: 'Passes' },
  { key: 'quality', label: 'Quality' },
]
const stageColumns: LiveColumn[] = [
  { key: 'position', label: 'Pos' },
  { key: 'driver', label: 'Driver' },
  { key: 'stagePoints', label: 'Stage Pts' },
]

const podiumClass = (row: Record<string, string | number>) =>
  Number(row.podiumPosition ?? row.position) === 1
    ? 'results-row--gold'
    : Number(row.podiumPosition ?? row.position) === 2
      ? 'results-row--silver'
      : Number(row.podiumPosition ?? row.position) === 3
        ? 'results-row--bronze'
        : ''

export function RaceResultsExplorer({
  title,
  loader,
  columns,
  secondaryColumns,
  overallColumns,
  overallPngOptions,
  league,
}: {
  title: string
  loader: RaceEventsLoader
  columns?: LiveColumn[]
  secondaryColumns?: LiveColumn[]
  overallColumns?: LiveColumn[]
  overallPngOptions?: PngExportOptions
  league: CertificateLeague
}) {
  const [events, setEvents] = useState<RaceEvent[]>()
  const [eventIndex, setEventIndex] = useState(0)
  const [originalRace,setOriginalRace]=useState('')
  const [sessionIndex, setSessionIndex] = useState(0)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [season, setSeason] = useState('')
  const [certificateStatus, setCertificateStatus] = useState('')
  const [showCertificateClassPicker, setShowCertificateClassPicker] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    loader(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setEvents(result.events)
        setSeason(result.season ?? '')
        const requestedEvent = new URLSearchParams(window.location.search).get('event')
        const requestedIndex = requestedEvent
          ? result.events.findIndex((event) =>
              event.sourceEventId === requestedEvent || String(event.id) === requestedEvent,
            )
          : -1
        const nextEventIndex = requestedIndex >= 0
          ? requestedIndex
          : (result.defaultEventIndex ?? Math.max(0, result.events.length - 1))
        setEventIndex(nextEventIndex)
        setSessionIndex(defaultRaceSessionIndex(result.events[nextEventIndex]))
        setError('')
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Race results are temporarily unavailable.')
      })
    return () => controller.abort()
  }, [loader, retry])

  const event = events?.[eventIndex]
  const session = event?.sessions[sessionIndex] ?? event?.sessions[0]
  const overallSession = session ? isOverallSession(session.label) : false
  const tableLoader = useMemo(
    () => async () => ({ rows: session?.rows ?? [], label: event?.label }),
    [event?.label, session?.rows],
  )
  const winners = event && session ? certificateWinners(league, event, session) : []
  const requiresCertificateClass = league === 'gt' && session?.label === 'Overall' && winners.length > 1
  if (error) return <ErrorState message={error} onRetry={() => { setError(''); setEvents(undefined); setRetry((value) => value + 1) }} />
  if (!events) return <LoadingState label={`Loading ${title}…`} />
  if (!event) return <EmptyState title="No race results yet" message="Published results will appear here for this season." />

  const downloadCertificate = (className?: string) => {
    setShowCertificateClassPicker(false)
    setCertificateStatus('Preparing certificate PDF...')
    if (!session) return
    downloadRaceWinnerCertificates({ league, season, event, session, className })
      .then(() => setCertificateStatus('Winner certificate PDF downloaded.'))
      .catch((reason: unknown) =>
        setCertificateStatus(
          reason instanceof Error ? reason.message : 'The certificate could not be created.',
        ),
      )
  }

  return (
    <>
      <div className="results-controls">
        <label>
          <span>Select race</span>
          <select
            value={eventIndex}
            onChange={(change) => {
              const nextEventIndex = Number(change.target.value)
              setEventIndex(nextEventIndex)
              setSessionIndex(defaultRaceSessionIndex(events[nextEventIndex]))
              setShowCertificateClassPicker(false)
            }}
          >
            {events.map((item, index) => (
              <option value={index} key={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button button--compact"
          type="button"
          onClick={() => {
            const nextEventIndex = events.length - 1
            setEventIndex(nextEventIndex)
            setSessionIndex(defaultRaceSessionIndex(events[nextEventIndex]))
            setShowCertificateClassPicker(false)
          }}
        >
          Latest Race
        </button>
        {winners.length > 0 && (
          <button
            className="button button--compact button--secondary"
            type="button"
            onClick={() => {
              if (requiresCertificateClass) {
                setCertificateStatus('')
                setShowCertificateClassPicker(true)
                return
              }
              downloadCertificate()
            }}
          >
            Download Winner Cert{winners.length > 1 ? 's' : ''} PDF
          </button>
        )}
      </div>
      {showCertificateClassPicker && (
        <OverlayDialog className="certificate-class-prompt" onDismiss={() => setShowCertificateClassPicker(false)} aria-labelledby="certificate-class-title">
          <div className="certificate-class-prompt__panel">
            <p className="eyebrow">Race winner certificate</p>
            <h2 id="certificate-class-title">Select a class</h2>
            <p>Choose which class winner certificate you want to download.</p>
            <div className="certificate-class-prompt__actions">
              {winners.map((winner) => (
                <button
                  className="button button--compact"
                  type="button"
                  key={winner.className}
                  onClick={() => downloadCertificate(winner.className)}
                >
                  {winner.className}
                </button>
              ))}
              <button
                className="button button--compact button--secondary"
                type="button"
                onClick={() => setShowCertificateClassPicker(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </OverlayDialog>
      )}
      {certificateStatus && <p className="data-note" role="status">{certificateStatus}</p>}
      {league === 'gt' && event.official != null && <section className="steward-status"><strong>{event.official?'Official Results':'Unofficial Results'}</strong><p>{event.official?'Stewarding review is complete and the race classification has been finalized.':'Race results are subject to change pending stewarding review and official classification.'}</p>{event.sourceEventId && event.sessions.some(s=>s.rows.some(r=>r.timeSeconds||r.championshipDeduction||r.status==='DSQ')) && <button className="filter-button" onClick={()=>setOriginalRace(originalRace===event.sourceEventId?'':event.sourceEventId!)}>{originalRace===event.sourceEventId?'View current results':'View original results'}</button>}</section>}
      {originalRace && originalRace===event.sourceEventId ? <GtDecisions key={originalRace} eventId={originalRace} original/> : !session ? <EmptyState title="No published sessions for this race" /> : <>
      <p className="results-legend">
        <span className="fastest-lap-dot" aria-hidden="true" /> Fastest lap
      </p>
      <LiveDataTable
        key={`${event.id}-${session.label}-${session.id}`}
        title={`${title} — ${event.label} — ${session.label}`}
        columns={
          league==='gt' && session.rows.some(r=>r.timeSeconds||r.championshipDeduction||r.status==='DSQ') ? [...(overallSession?overallColumns??columns??raceColumns:secondaryColumns??columns??stageColumns),{key:'stewardPenalty',label:'Stewarding',linkKey:'stewardLink'}] : overallSession && overallColumns
            ? overallColumns
            : overallSession
              ? (columns ?? raceColumns)
              : (secondaryColumns ?? stageColumns)
        }
        loader={tableLoader}
        toolbarActions={
          event.sessions.length > 1 ? (
            <div className="result-tabs" role="group" aria-label="Race session">
              {event.sessions.map((item, index) => (
                <button
                  className={sessionIndex === index ? 'filter-button is-active' : 'filter-button'}
                  type="button"
                  aria-pressed={sessionIndex === index}
                  key={`${event.id}-${item.label}-${item.id}`}
                  onClick={() => {
                    setSessionIndex(index)
                    setShowCertificateClassPicker(false)
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : undefined
        }
        search
        tableClassName="data-table--race-results"
        rowClassName={podiumClass}
        pngOptions={overallSession ? overallPngOptions : undefined}
      />
      </>}
      {league==='gt'&&event.sourceEventId&&<GtDecisions key={event.sourceEventId} eventId={event.sourceEventId}/>}
    </>
  )
}
