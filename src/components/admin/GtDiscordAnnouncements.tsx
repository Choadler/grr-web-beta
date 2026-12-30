import { useEffect, useId, useRef, useState } from 'react'
import { adminFetch } from '../../services/adminSession'
import type { GtAdminState } from '../../types/gtAdmin'

type Kind = 'results' | 'standings'
type Status = 'pending' | 'sending' | 'sent' | 'failed' | 'uncertain'
type HistoryRow = {
  id: string
  race: string
  kind: Kind
  trigger: 'automatic' | 'manual'
  status: Status
  sentAt: number | null
  error: string | null
  retryable: number
  prerequisite: Status | null
}
type Cursor = [number, string]
type History = { rows: HistoryRow[]; next?: Cursor | null }
type Action =
  | { action: 'post'; eventId: string; kind: Kind | 'both'; requestId: string }
  | { action: 'retry'; id: string }

const endpoint = '/admin/api/gt/announcements'
const names = { results: 'Race Results', standings: 'Standings', both: 'Both Announcements' }
const statuses: Record<Status, string> = {
  pending: 'Pending', sending: 'Sending', sent: 'Sent', failed: 'Failed', uncertain: 'Delivery uncertain',
}

async function requestHistory(query = '', action?: Action, signal?: AbortSignal): Promise<History> {
  const response = await adminFetch(endpoint + query, {
    method: action ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: action ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    body: action ? JSON.stringify(action) : undefined,
    signal,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !Array.isArray(payload?.rows))
    throw new Error(payload?.error ?? 'Could not confirm the request. Refresh announcement history before reposting.')
  return payload
}

export function GtDiscordAnnouncements({ state }: { state: GtAdminState }) {
  const races = state.schedule.filter((race) =>
    race.status === 'completed' && state.results[race.id]?.length &&
    state.seasons.some((season) => season.id === race.seasonId && season.status !== 'draft'))
    .sort((a, b) => b.date.localeCompare(a.date) || b.round - a.round)
  const [raceId, setRaceId] = useState('')
  const race = races.find((item) => item.id === raceId) ?? races[0]
  const [history, setHistory] = useState<History>({ rows: [] })
  const [busy, setBusy] = useState(!import.meta.env.DEV)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState<{ action: Action; race: string; kind: Kind | 'both' }>()
  const dialog = useRef<HTMLDialogElement>(null)
  const inFlight = useRef(false)
  const headingId = useId()
  const dialogId = useId()

  useEffect(() => {
    if (import.meta.env.DEV) return
    const controller = new AbortController()
    requestHistory('', undefined, controller.signal).then(setHistory).catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [])

  const update = async (action?: Action, cursor?: Cursor) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setFeedback('')
    setError('')
    try {
      if (action) {
        const outcome = await requestHistory('', action)
        const summary = outcome.rows.map((row) =>
          `${names[row.kind]}: ${statuses[row.status]}${row.error ? ` — ${row.error}` : ''}`).join(' · ')
        setFeedback(summary)
      }
      const query = cursor ? '?' + new URLSearchParams({ beforeTime: String(cursor[0]), beforeId: cursor[1] }) : ''
      const next = await requestHistory(query)
      setHistory((previous) => ({ rows: cursor ? [...previous.rows, ...next.rows] : next.rows, next: next.next }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update Discord announcements.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const confirm = (action: Action, label: string, kind: Kind | 'both') => {
    setConfirmation({ action, race: label, kind })
  }

  useEffect(() => {
    if (confirmation) dialog.current?.showModal()
  }, [confirmation])

  const raceLabel = (item: (typeof races)[number]) => `Round ${item.round} — ${item.track}${item.date ? ` · ${item.date}` : ''}`
  const disabled = busy || import.meta.env.DEV

  return <section className="admin-card admin-card--standalone" aria-labelledby={headingId}>
    <header className="admin-card__standalone-heading"><h2 id={headingId}>Discord Announcements</h2></header>
    <div className="admin-card__content">
      {import.meta.env.DEV && <p>Discord delivery is available through the Cloudflare admin API.</p>}
      <div className="admin-form-grid">
        <label>Completed Race
          <select value={race?.id ?? ''} disabled={disabled || !race} onChange={(event) => setRaceId(event.target.value)}>
            {!race && <option value="">No published races</option>}
            {races.map((item) => <option key={item.id} value={item.id}>{raceLabel(item)}</option>)}
          </select>
        </label>
      </div>
      <div className="gt-discord-actions">
        {(['results', 'standings', 'both'] as const).map((kind) =>
          <button key={kind} type="button" className="button button--compact button--secondary" disabled={disabled || !race}
            onClick={() => race && confirm({ action: 'post', eventId: race.id, kind, requestId: crypto.randomUUID() }, raceLabel(race), kind)}>
            Post {names[kind]}
          </button>)}
      </div>
      {(busy || feedback) && <p className="admin-notice" role="status">{busy ? 'Working…' : feedback}</p>}
      {error && <p className="admin-notice admin-notice--error" role="alert">{error}</p>}

      <h3>Announcement History</h3>
      <button type="button" disabled={disabled} onClick={() => void update()}>Refresh History</button>
      <div className="admin-table-wrap" role="region" tabIndex={0} aria-label="Discord announcement history">
        <table className="admin-table">
          <thead><tr><th scope="col" className="table-name-cell">Race</th><th scope="col">Message</th><th scope="col">Trigger</th><th scope="col">Status</th><th scope="col">Sent</th><th scope="col">Action</th></tr></thead>
          <tbody>
            {history.rows.map((row) => <tr key={row.id}>
              <th scope="row" className="table-name-cell">{row.race}</th>
              <td>{names[row.kind]}</td>
              <td>{row.trigger === 'automatic' ? 'Automatic' : 'Manual'}</td>
              <td>{statuses[row.status]}
                {row.error && <div><small>{row.error}</small></div>}
                {row.status === 'pending' && row.prerequisite && row.prerequisite !== 'sent' &&
                  <div><small>Waiting for Race Results ({statuses[row.prerequisite]}).</small></div>}
              </td>
              <td>{row.sentAt ? new Date(row.sentAt * 1000).toLocaleString() : '—'}</td>
              <td>{Boolean(row.retryable) && <button type="button" disabled={disabled}
                onClick={() => confirm({ action: 'retry', id: row.id }, row.race, row.kind)}>Retry</button>}</td>
            </tr>)}
            {!history.rows.length && <tr><td colSpan={6}>{busy ? 'Loading announcement history…' : 'No announcements to display.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {history.next && <button type="button" disabled={disabled} onClick={() => void update(undefined, history.next ?? undefined)}>Load Older Announcements</button>}
    </div>

    <dialog ref={dialog} onClose={() => setConfirmation(undefined)} className="gt-discord-confirmation admin-card" aria-labelledby={dialogId}>
      {confirmation && <>
        <h3 id={dialogId}>{confirmation.action.action === 'retry' ? 'Retry Discord Announcement?' : 'Send Discord Announcement?'}</h3>
        <p><strong>{confirmation.race}</strong></p>
        <p>{confirmation.kind === 'both' ? 'Send Race Results first, then Championship Standings.' : `Send ${names[confirmation.kind]}.`}</p>
        <p>Each message will notify <strong>@GT3 Driver</strong> and <strong>@GTP Driver</strong>.</p>
        {confirmation.action.action === 'retry' && <p>If this message is part of a pair, successful delivery may release the pending standings message.</p>}
        <div className="gt-discord-actions">
          <button type="button" className="button button--secondary" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="button" disabled={busy} onClick={() => {
            dialog.current?.close()
            void update(confirmation.action)
          }}>{confirmation.kind === 'both' ? 'Send Announcements' : 'Send Announcement'}</button>
        </div>
      </>}
    </dialog>
  </section>
}
