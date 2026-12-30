import { useSearchParams } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'
import type { DataLoader, RaceEvent, RaceEventsLoader, RaceEventsResult } from '../../types/league'
import { originalGtResults } from '../../services/gtStewarding'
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

function originalColumns(overall: boolean): LiveColumn[] {
  return [
    { key: 'position', label: 'Pos' },
    { key: 'driver', label: 'Name' },
    { key: 'class', label: 'Class' },
    overall ? { key: 'podiumPosition', label: 'Class Pos' } : { key: 'overallPosition', label: 'Overall Pos' },
    { key: 'team', label: 'Team' },
    { key: 'total', label: 'Total' },
    { key: 'status', label: 'Status' },
  ]
}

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
  const [results, setResults] = useState<RaceEventsResult>()
  const { events, season = '', defaultEventIndex, classLabels } = results ?? {}
  const defaultIndex = defaultEventIndex ?? Math.max(0, (events?.length ?? 1) - 1)
  const [params, setParams] = useSearchParams()
  const [originalRace, setOriginalRace] = useState<string>()
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [certificateStatus, setCertificateStatus] = useState('')
  const [showCertificateClassPicker, setShowCertificateClassPicker] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    loader(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setResults(result)
        setError('')
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Race results are temporarily unavailable.')
      })
    return () => controller.abort()
  }, [loader, retry])

  const requestedEvent = params.get('event')
  const requestedIndex = requestedEvent
    ? events?.findIndex(item => (item.sourceEventId || String(item.id)) === requestedEvent) ?? -1
    : -1
  const legacyIndex = requestedEvent && requestedIndex < 0
    ? events?.findIndex(item => String(item.id) === requestedEvent) ?? -1 : -1
  const eventIndex = requestedIndex >= 0 ? requestedIndex : legacyIndex >= 0 ? legacyIndex : defaultIndex
  const event = events?.[eventIndex]
  const requestedSession = params.get('session')
  const matchedSession = event?.sessions.findIndex(item => item.label === requestedSession) ?? -1
  const sessionIndex = matchedSession >= 0 ? matchedSession : defaultRaceSessionIndex(event)
  function selectRace(next: RaceEvent, sessionLabel?: string) {
    const query = new URLSearchParams(params)
    query.set('event', next.sourceEventId || String(next.id))
    if (sessionLabel) query.set('session', sessionLabel)
    else query.delete('session')
    setParams(query, { state: { preserveScroll: true } })
    if (!sessionLabel) setOriginalRace(undefined)
    setCertificateStatus('')
    setShowCertificateClassPicker(false)
  }
  const session = event?.sessions[sessionIndex] ?? event?.sessions[0]
  const overallSession = session ? isOverallSession(session.label) : false
  const sourceId = event?.sourceEventId
  const hasOriginal = league === 'gt' && !!sourceId && event?.official != null &&
    event.sessions.some(s => s.rows.some(r => r.timeSeconds || r.championshipDeduction || r.status === 'DSQ'))
  const showingOriginal = Boolean(hasOriginal && originalRace === sourceId)
  const loadOriginal = useMemo(
    () => hasOriginal && sourceId ? originalGtResults(sourceId, classLabels) : undefined,
    [hasOriginal, sourceId, classLabels],
  )
  const tableLoader = useMemo<DataLoader>(
    () => async signal => ({
      rows: showingOriginal && loadOriginal
        ? await loadOriginal(signal, overallSession ? undefined : session?.label)
        : session?.rows ?? [],
      label: event?.label,
      emptyMessage: showingOriginal ? 'No original results are available for this selection.' : undefined,
    }),
    [event?.label, session, showingOriginal, loadOriginal, overallSession],
  )
  const winners = event && session ? certificateWinners(league, event, session) : []
  const requiresCertificateClass = league === 'gt' && session?.label === 'Overall' && winners.length > 1
  if (error) return <ErrorState message={error} onRetry={() => { setError(''); setResults(undefined); setRetry((value) => value + 1) }} />
  if (!events) return <LoadingState label={`Loading ${title}…`} />
  if (!event) return <EmptyState title="No race results yet" message="Published results will appear here for this season." />

  const downloadCertificate = (className?: string) => {
    setShowCertificateClassPicker(false)
    if (!session || preparing) return
    setPreparing(true)
    setCertificateStatus('Preparing certificate PDF…')
    downloadRaceWinnerCertificates({ league, season, event, session, className })
      .then(() => setCertificateStatus('Winner certificate PDF downloaded.'))
      .catch((reason: unknown) =>
        setCertificateStatus(
          reason instanceof Error ? reason.message : 'The certificate could not be created.',
        ),
      )
      .finally(() => setPreparing(false))
  }

  return (
    <>
      {requestedEvent && requestedIndex < 0 && legacyIndex < 0 &&
        <p className="data-note" role="status">That race is unavailable. Showing {event.label}.</p>}
      {requestedSession && matchedSession < 0 && session &&
        <p className="data-note" role="status">That session is unavailable. Showing {session.label}.</p>}
      <div className="results-controls">
        <label>
          <span>Select race</span>
          <select
            value={eventIndex}
            onChange={change => selectRace(events[Number(change.target.value)])}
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
          onClick={() => selectRace(events[events.length - 1])}
        >
          Latest Race
        </button>
        {winners.length > 0 && (
          <button
            className="button button--compact button--secondary"
            disabled={preparing}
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
      {league === 'gt' && event.official != null && (
        <section className="steward-status">
          <div role="status">
            <strong>{showingOriginal ? 'Original imported results' : event.official ? 'Official Results' : 'Unofficial Results'}</strong>
            <p>{showingOriginal
              ? 'Classification before stewarding adjustments. Winner certificates use the current results.'
              : event.official
                ? 'Stewarding review is complete and the race classification has been finalized.'
                : 'Race results are subject to change pending stewarding review and official classification.'}</p>
          </div>
          {hasOriginal && (
            <button className="button button--compact button--secondary" type="button"
              onClick={() => setOriginalRace(showingOriginal ? undefined : sourceId)}>
              {showingOriginal ? 'View current results' : 'View original results'}
            </button>
          )}
        </section>
      )}
      {!session ? <EmptyState title="No published sessions for this race" /> : <>
      <p className="results-legend">
        {league === 'gt' && <span className="gt-podium-legend">Class podiums</span>}
        {!showingOriginal && <><span className="fastest-lap-dot" aria-hidden="true" /> Fastest lap</>}
      </p>
      <LiveDataTable
        key={`${sourceId ?? event.id}-${session.label}-${session.id}-${showingOriginal}`}
        title={`${showingOriginal ? 'GT Original Results' : title} — ${event.label} — ${session.label}`}
        columns={
          showingOriginal
            ? originalColumns(overallSession)
            : overallSession
              ? (overallColumns ?? columns ?? raceColumns)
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
                  onClick={() => selectRace(event, item.label)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : undefined
        }
        search
        gtResults={league !== 'gt' ? undefined : showingOriginal ? 'original' : 'current'}
        tableClassName={league === 'gt' ? 'data-table--race-results data-table--gt-race-results' : 'data-table--race-results'}
        rowClassName={podiumClass}
        pngOptions={overallSession ? overallPngOptions : undefined}
      />
      </>}
      {league === 'gt' && sourceId && <GtDecisions key={sourceId} eventId={sourceId} />}
    </>
  )
}
