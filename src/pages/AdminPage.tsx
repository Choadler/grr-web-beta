import { useRaceReview } from '../components/admin/useRaceReview'
import { useResultFile } from '../components/admin/useResultFile'
import { AdminSection, AdminNotice, AdminLoadState, type AdminSectionControl } from '../components/admin/AdminSection'
import { useAdminSave } from '../components/admin/useAdminSave'
import { SponsorPopupSwitch } from '../components/admin/SponsorPopupSwitch'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { LeagueStatusSwitch } from '../components/admin/LeagueStatusSwitch'
import { LeagueAdminNav, type LeagueAdminTool } from '../components/admin/LeagueAdminNav'
import { ImportSourceViewer, type ImportSource } from '../components/admin/ImportSourceViewer'
import { loadIndyAdmin, loadIndyImportSource, mutateIndyAdmin, defaultIndyPoints } from '../services/indycarAdmin'
import { parseIndycarResultJson } from '../services/indycarImport'
import type {
  IndyAdminState,
  IndyImportPreview,
  IndyManagedResult,
  IndyPointsConfig,
  IndyScheduledEvent,
  IndySeason,
} from '../types/indycarAdmin'

const id = () => crypto.randomUUID()
const newSeason = (): IndySeason => ({
  id: id(),
  name: 'IndyCar Season 1',
  status: 'draft',
  isComplete: false,
  raceTime: '20:00',
  timezone: 'America/New_York',
})

function RaceEditor({
  title,
  event,
  rows,
  refresh,
  close,
}: {
  event: IndyScheduledEvent
  rows: IndyManagedResult[]
  refresh: (message?: string, savedState?: IndyAdminState) => Promise<void>
  close: () => void
  title: React.RefObject<HTMLHeadingElement | null>
}) {
  const [results, setResults] = useState(rows)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const { busy, runSave, saveError } = useAdminSave()
  const move = (from: number, to: number) => {
    if (to < 0 || to >= results.length || from === to) return
    const next = [...results]
    const [driver] = next.splice(from, 1)
    next.splice(to, 0, driver)
    setResults(next.map((row, index) => ({ ...row, position: index + 1 })))
  }
  const save = () => runSave(async () => {
    const updated = await mutateIndyAdmin({ action: 'saveResults', eventId: event.id, results })
    await refresh('Race order, penalties, and points were updated.', updated)
    close()
  })
  return (
    <div className="admin-race-editor">
      <div className="admin-race-editor__heading">
        <div>
          <p className="eyebrow">Race review</p>
          <h3 ref={title} tabIndex={-1}>
            Round {event.round}: {event.track}
          </h3>
        </div>
        <button className="button button--compact button--secondary" type="button" disabled={busy} onClick={close}>
          Close race
        </button>
      </div>
      <p>
        Drag drivers into order, use the move buttons for keyboard control, and enter penalty-point
        deductions before rescoring.
      </p>
      <AdminNotice error={saveError} />
      <div className="admin-table-wrap" role="region" aria-label="Race classification editor" tabIndex={0}>
        <table className="admin-table admin-results-editor">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Pos</th>
              <th scope="col" className="table-name-cell">Driver</th>
              <th scope="col">Start</th>
              <th scope="col">Race Pts</th>
              <th scope="col">Bonus</th>
              <th scope="col">Penalty</th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {results.map((driver, index) => (
              <tr
                key={driver.id ?? `${driver.customerId}-${driver.driver}`}
                draggable={!busy}
                onDragEnd={() => setDragIndex(null)}
                onDragStart={() => setDragIndex(index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (!busy && dragIndex !== null) move(dragIndex, index)
                  setDragIndex(null)
                }}
              >
                <td>
                  <span className="drag-handle" title="Drag to reorder" aria-hidden="true">
                    ↕
                  </span>
                  <button
                    type="button"
                    aria-label={`Move ${driver.driver} up`}
                    disabled={busy || index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${driver.driver} down`}
                    disabled={busy || index === results.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    ↓
                  </button>
                </td>
                <td>{index + 1}</td>
                <td className="table-name-cell">{driver.driver}</td>
                <td>{driver.start || '-'}</td>
                <td>{driver.racePoints}</td>
                <td>{driver.bonus}</td>
                <td>
                  <input
                    aria-label={`Penalty points for ${driver.driver}`}
                    type="number"
                    min="0"
                    disabled={busy}
                    value={driver.penalty}
                    onChange={(event) =>
                      setResults(
                        results.map((row, rowIndex) =>
                          rowIndex === index
                            ? { ...row, penalty: Math.max(0, Number(event.target.value) || 0) }
                            : row,
                        ),
                      )
                    }
                  />
                </td>
                <td>{driver.racePoints + driver.bonus - driver.penalty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="button" type="button" disabled={busy} onClick={() => void save()}>
        {busy ? 'Rescoring…' : 'Save & rescore race'}
      </button>
    </div>
  )
}

function SeasonEditor({
  state,
  seasonId,
  refresh,
  ...section
}: { state: IndyAdminState; seasonId?: string; refresh: (message?: string, savedState?: IndyAdminState) => Promise<void> } & AdminSectionControl) {
  const [season, setSeason] = useState<IndySeason>(
    state.seasons.find((item) => item.id === seasonId) ?? state.seasons.find((item) => item.status === 'active') ?? state.seasons[0] ?? newSeason(),
  )
  const [copyFrom, setCopyFrom] = useState('')
  const [copy, setCopy] = useState({ settings: true, schedule: false })
  const isNew = !state.seasons.some((item) => item.id === season.id)
  const { busy, saveError, runSave } = useAdminSave()
  const save = () => runSave(async () => {
    const updated = await mutateIndyAdmin({ action: 'saveSeason', season, copyFrom: isNew ? copyFrom : '', copy })
    await refresh('Season saved.', updated)
  })
  const activate = (item: IndySeason) => {
    if (!confirm(`Set ${item.name} as the active public IndyCar season?`)) return
    void runSave(async () => {
      const updated = await mutateIndyAdmin({ action: 'saveSeason', season: { ...item, status: 'active' } })
      setSeason({ ...item, status: 'active' })
      await refresh(`${item.name} is now the active IndyCar season.`, updated)
    })
  }
  return (
    <AdminSection eyebrow="Season control" title="IndyCar season" {...section}>
      {saveError && <p className="admin-notice admin-notice--error" role="alert">{saveError}</p>}
      <div className="admin-season-picker">
        <div><strong>Season Manager</strong><p>Select a season to edit or choose which season is public.</p></div>
        <button
          className="button button--secondary"
          type="button"
          disabled={busy || isNew}
          onClick={() => {
            setSeason(newSeason())
            setCopyFrom('')
          }}
        >
          {isNew ? 'Creating New Season' : '+ Create New Season'}
        </button>
      </div>
      {state.seasons.length ? <div className="admin-table-wrap" role="region" aria-label="IndyCar seasons" tabIndex={0}><table className="admin-table admin-season-list">
        <thead><tr><th scope="col" className="table-name-cell">Season</th><th scope="col">Status</th><th scope="col">Race Time</th><th scope="col">Actions</th></tr></thead>
        <tbody>{state.seasons.map((item) => <tr className={!isNew && item.id === season.id ? 'is-selected' : undefined} key={item.id}>
          <td className="table-name-cell"><strong>{item.name}</strong></td><td><span className={`admin-season-status admin-season-status--${item.status}`}>{item.status}</span></td><td>{item.raceTime} · {item.timezone}</td>
          <td><div className="admin-season-list__actions"><button type="button" disabled={busy} onClick={() => { setSeason(item); setCopyFrom('') }}>Edit</button><button className="button button--compact" type="button" disabled={busy || item.status === 'active'} onClick={() => void activate(item)}>{item.status === 'active' ? 'Active Season' : 'Set Active'}</button></div></td>
        </tr>)}</tbody>
      </table></div> : <p className="admin-notice">No IndyCar seasons have been created yet. Create the first season to get started.</p>}
      <h3 className="admin-season-editor-title">{isNew ? 'Create New Season' : `Edit ${season.name}`}</h3>
      <div className="admin-form-grid">
        <label>
          Season name
          <input
            value={season.name}
            onChange={(event) => setSeason({ ...season, name: event.target.value })}
          />
        </label>
        <label>
          Status
          <select
            value={season.status}
            onChange={(event) =>
              setSeason({ ...season, status: event.target.value as IndySeason['status'] })
            }
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label className="admin-season-completion">
          Championship state
          <span><input type="checkbox" checked={season.isComplete} onChange={(event) => setSeason({ ...season, isComplete: event.target.checked })} /> Season results are final and champion is official</span>
          <small>Only finalized seasons display champions and celebrate on public standings.</small>
        </label>
        <label>
          Race time
          <input
            type="time"
            value={season.raceTime}
            onChange={(event) => setSeason({ ...season, raceTime: event.target.value })}
          />
        </label>
        <label>
          Time zone
          <input
            value={season.timezone}
            onChange={(event) => setSeason({ ...season, timezone: event.target.value })}
          />
        </label>
      </div>
      {isNew && state.seasons.length ? <fieldset className="admin-copy-options"><legend>Initialize from another season</legend>
        <label>Copy from<select value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}><option value="">Start blank</option>{state.seasons.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {copyFrom ? <div><label><input type="checkbox" checked={copy.settings} onChange={(event) => setCopy({ ...copy, settings: event.target.checked })} /> Scoring settings</label><label><input type="checkbox" checked={copy.schedule} onChange={(event) => setCopy({ ...copy, schedule: event.target.checked })} /> Schedule structure</label></div> : null}
        <small>Results, standings, penalties, completed-race state, and imported JSON are never copied.</small>
      </fieldset> : null}
      <button
        className="button"
        type="button"
        disabled={busy || !season.name}
        onClick={() => void save()}
      >
        {busy ? 'Saving…' : 'Save season'}
      </button>
    </AdminSection>
  )
}

function PointsEditor({
  state,
  seasonId,
  refresh,
  ...section
}: {
  state: IndyAdminState
  seasonId: string
  refresh: (message?: string, savedState?: IndyAdminState) => Promise<void>
} & AdminSectionControl) {
  const { busy, runSave, saveError } = useAdminSave()
  const [config, setConfig] = useState<IndyPointsConfig>(
    state.points[seasonId] ?? defaultIndyPoints,
  )
  const updatePosition = (index: number, points: number) =>
    setConfig({
      ...config,
      positions: config.positions.map((rule, ruleIndex) =>
        ruleIndex === index ? { ...rule, points } : rule,
      ),
    })
  const save = async () => {
    const updated = await mutateIndyAdmin({ action: 'savePoints', seasonId, points: config })
    await refresh('Points table saved.', updated)
  }
  return (
    <AdminSection eyebrow="Scoring" title="Points table" {...section}>
      <AdminNotice error={saveError} />
      <div className="admin-card__actions">
        <button
          className="button button--compact"
          type="button"
          disabled={busy}
          onClick={() => { if (confirm('Reset this draft to the default points table?')) setConfig(defaultIndyPoints) }}
        >
          Reset draft
        </button>
      </div>
      <div className="admin-form-grid admin-form-grid--bonuses">
        <label>
          Pole bonus
          <input
            type="number"
            min="0"
            value={config.poleBonus}
            onChange={(event) => setConfig({ ...config, poleBonus: Number(event.target.value) })}
          />
        </label>
        <label>
          Lead a lap bonus
          <input
            type="number"
            min="0"
            value={config.lapLedBonus}
            onChange={(event) => setConfig({ ...config, lapLedBonus: Number(event.target.value) })}
          />
        </label>
        <label>
          Most laps led bonus
          <input
            type="number"
            min="0"
            value={config.mostLapsLedBonus}
            onChange={(event) =>
              setConfig({ ...config, mostLapsLedBonus: Number(event.target.value) })
            }
          />
        </label>
      </div>
      <div className="points-grid">
        {config.positions.map((rule, index) => (
          <label key={rule.position}>
            <span>P{rule.position}</span>
            <input
              aria-label={`Points for position ${rule.position}`}
              type="number"
              min="0"
              value={rule.points}
              onChange={(event) => updatePosition(index, Number(event.target.value))}
            />
          </label>
        ))}
      </div>
      <button className="button" type="button" disabled={busy} onClick={() => void runSave(save)}>
        {busy ? 'Saving…' : 'Save points table'}
      </button>
    </AdminSection>
  )
}

function ScheduleEditor({
  state,
  seasonId,
  refresh,
  ...section
}: {
  state: IndyAdminState
  seasonId: string
  refresh: (message?: string, savedState?: IndyAdminState) => Promise<void>
} & AdminSectionControl) {
  const seasonEvents = state.schedule
    .filter((event) => event.seasonId === seasonId)
    .sort((a, b) => a.round - b.round)
  const completedCount = seasonEvents.filter((event) => event.status === 'completed').length
  const scheduledCount = seasonEvents.filter((event) => event.status === 'scheduled').length
  const scheduleSummary = `${completedCount} completed · ${scheduledCount} scheduled · ${seasonEvents.length} total`
  const blank = (): IndyScheduledEvent => ({
    id: id(),
    seasonId,
    round: seasonEvents.length + 1,
    date: '',
    track: '',
    laps: 0,
    status: 'scheduled',
  })
  const [event, setEvent] = useState<IndyScheduledEvent>(blank())
  const { busy, runSave, saveError } = useAdminSave()
  const { viewId: viewEventId, title: raceTitle, openRace, closeRace } = useRaceReview()
  const save = async () => {
    const updated = await mutateIndyAdmin({ action: 'saveEvent', event })
    setEvent(blank())
    await refresh('Schedule updated.', updated)
  }
  const remove = async (item: IndyScheduledEvent) => {
    if (!confirm(`Remove round ${item.round} at ${item.track}? This permanently removes the event and its imports and results.`)) return
    const updated = await mutateIndyAdmin({ action: 'deleteEvent', eventId: item.id })
    if (viewEventId === item.id) closeRace()
    await refresh('Event removed.', updated)
  }
  const deleteResults = async (eventId: string) => {
    if (!confirm('Delete the published results for this race? The scheduled event will remain.'))
      return
    const updated = await mutateIndyAdmin({ action: 'deleteResults', eventId })
    if (viewEventId === eventId) closeRace()
    await refresh('Race results deleted. The event is scheduled again.', updated)
  }
  return (
    <AdminSection eyebrow="Calendar" title="Schedule" summary={scheduleSummary} {...section}>
      <AdminNotice error={saveError} />
      {busy && <p role="status">Updating schedule…</p>}
      <div className="admin-table-wrap" role="region" aria-label="Season schedule" tabIndex={0}>
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col">Date</th>
              <th scope="col" className="table-name-cell">Track</th>
              <th scope="col">Laps</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {seasonEvents.length ? (
              seasonEvents.map((item) => {
                const hasResults = Boolean(state.results[item.id]?.length)
                return (
                  <tr key={item.id}>
                    <td>{item.round}</td>
                    <td>{item.date}</td>
                    <td className="table-name-cell">{item.track}</td>
                    <td>{item.laps}</td>
                    <td>{item.status}</td>
                    <td>
                      {hasResults && (
                        <>
                          <button type="button" disabled={busy} aria-expanded={viewEventId === item.id} onClick={event => openRace(item.id, event.currentTarget)}>
                            Edit Race
                          </button>{' '}
                          <button
                            className="admin-action--danger"
                            type="button"
                            disabled={busy}
                            onClick={() => void runSave(() => deleteResults(item.id))}
                          >
                            Delete Results
                          </button>{' '}
                        </>
                      )}
                      <button type="button" className="admin-action--danger" disabled={busy} onClick={() => void runSave(() => remove(item))}>
                        Remove
                      </button>
                    </td>
                  </tr>
                )
              })
            ) : (
              <tr>
                <td colSpan={6}>No scheduled events yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {viewEventId && state.results[viewEventId]?.length ? (
        <RaceEditor
          key={viewEventId}
          event={seasonEvents.find((item) => item.id === viewEventId)!}
          rows={state.results[viewEventId]}
          refresh={refresh}
          title={raceTitle}
          close={closeRace}
        />
      ) : null}
      <h3>{seasonEvents.some((item) => item.id === event.id) ? 'Edit event' : 'Add event'}</h3>
      <div className="admin-form-grid">
        <label>
          Round
          <input
            type="number"
            min="1"
            value={event.round}
            onChange={(e) => setEvent({ ...event, round: Number(e.target.value) })}
          />
        </label>
        <label>
          Date
          <input
            type="date"
            value={event.date}
            onChange={(e) => setEvent({ ...event, date: e.target.value })}
          />
        </label>
        <label>
          Track
          <input
            value={event.track}
            onChange={(e) => setEvent({ ...event, track: e.target.value })}
          />
        </label>
        <label>
          Laps
          <input
            type="number"
            min="1"
            value={event.laps || ''}
            onChange={(e) => setEvent({ ...event, laps: Number(e.target.value) })}
          />
        </label>
      </div>
      <button
        className="button"
        type="button"
        disabled={busy || !event.date || !event.track || !event.laps}
        onClick={() => void runSave(save)}
      >
        Save event
      </button>
    </AdminSection>
  )
}

function ResultsImporter({
  state,
  seasonId,
  refresh,
  ...section
}: {
  state: IndyAdminState
  seasonId: string
  refresh: (message?: string, savedState?: IndyAdminState) => Promise<void>
} & AdminSectionControl) {
  const [preview, setPreview] = useState<IndyImportPreview | null>(null)
  const [rawJson, setRawJson] = useState<unknown>(null)
  const [filename, setFilename] = useState('')
  const [eventId, setEventId] = useState('')
  const { viewId, title: raceTitle, openRace, closeRace } = useRaceReview()
  const [source, setSource] = useState<ImportSource | null>(null)
  const { busy, runSave, saveError } = useAdminSave()
  const { reading, fileError, readFile, fileInput, clearFile } = useResultFile()
  const events = state.schedule.filter((item) => item.seasonId === seasonId)
  const publishedSeasons = state.seasons
    .filter((season) => season.id === seasonId)
    .map((season) => ({
      season,
      events: state.schedule
        .filter(
          (item) =>
            item.seasonId === season.id &&
            item.status === 'completed' &&
            Boolean(state.results[item.id]?.length),
        )
        .sort((a, b) => a.round - b.round),
    }))
    .filter((group) => group.events.length)
  const publishedCount = publishedSeasons.reduce((total, group) => total + group.events.length, 0)
  const lastImport = state.imports.filter((item) => item.seasonId === seasonId).at(-1)
  const lastImportedEvent = events.find((item) => item.id === lastImport?.eventId)

  function resetPreview() {
    setPreview(null)
    setRawJson(null)
    setFilename('')
    setEventId('')
  }
  function showPreview(payload: unknown, name: string) {
    setPreview(parseIndycarResultJson(payload))
    setRawJson(payload)
    setFilename(name)
  }
  const publish = async () => {
    if (!preview || !eventId) return
    const target = events.find(event => event.id === eventId)
    if (target?.status === 'completed' && !confirm('Replace the published results for ' + target.track + '?')) return
    const updated = await mutateIndyAdmin({
      action: 'publishResults',
      seasonId,
      eventId,
      preview,
      rawJson,
      filename,
    })
    resetPreview()
    clearFile()
    if (viewId === eventId) closeRace()
    setSource(null)
    await refresh('Race results published and standings recalculated.', updated)
  }
  return (
    <AdminSection
      eyebrow="Race control"
      title="Import Race"
      summary={`${publishedCount} published`}
      {...section}
    >
      <p>
        The original JSON is retained for auditing. Nothing is published until you review the
        preview and assign it to a scheduled event.
      </p>
      <label className="json-drop">
        Race results JSON
        <input
          type="file"
          ref={fileInput}
          accept="application/json,.json"
          disabled={reading || busy}
          onChange={(event) => void readFile(event.currentTarget, resetPreview, showPreview)}
        />
      </label>
      {reading && <p role="status">Reading race results…</p>}
      <AdminNotice error={fileError || saveError} />
      {preview && (
        <div className="import-preview">
          <p>{filename}</p>
          <div className="import-preview__summary">
            <div>
              <strong>{preview.track}</strong>
              <span>
                {preview.drivers.length} drivers · Subsession {preview.subsessionId ?? 'not found'}
              </span>
            </div>
            <label>
              Scheduled event
              <select disabled={busy} value={eventId} onChange={(event) => setEventId(event.target.value)}>
                <option value="">Select event…</option>
                {events.map((item) => (
                  <option key={item.id} value={item.id}>
                    Round {item.round}: {item.track} — {item.date}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {preview.warnings.map((warning) => (
            <p className="admin-notice" key={warning}>
              {warning}
            </p>
          ))}
          <div className="admin-table-wrap" role="region" aria-label="Import preview" tabIndex={0}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Pos</th>
                  <th scope="col" className="table-name-cell">Driver</th>
                  <th scope="col">Start</th>
                  <th scope="col">Laps</th>
                  <th scope="col">Led</th>
                  <th scope="col">Inc</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {preview.drivers.map((driver) => (
                  <tr key={`${driver.customerId}-${driver.driver}`}>
                    <td>{driver.position}</td>
                    <td className="table-name-cell">{driver.driver}</td>
                    <td>{driver.start || '—'}</td>
                    <td>{driver.laps}</td>
                    <td>{driver.lapsLed}</td>
                    <td>{driver.incidents}</td>
                    <td>{driver.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            className="button"
            type="button"
            disabled={!eventId || busy}
            onClick={() => void runSave(publish)}
          >
            {busy ? 'Working…' : 'Publish race results'}
          </button>
        </div>
      )}
      {lastImport && (
        <div className="admin-upload-success" role="status">
          <span className="admin-upload-success__mark" aria-hidden="true">
            ✓
          </span>
          <div>
            <h3>Race uploaded</h3>
            <p>
              {lastImportedEvent
                ? `Round ${lastImportedEvent.round}: ${lastImportedEvent.track}`
                : 'Results were added to the active season.'}
            </p>
            <small>
              {lastImport.filename} · {new Date(lastImport.importedAt).toLocaleString()}
            </small>
          </div>
        </div>
      )}
      <h3>Published races</h3>
      {publishedSeasons.length ? (
        publishedSeasons.map(({ season, events: publishedEvents }) => (
          <div key={season.id}>
            <h4>{season.name}</h4>
            {publishedEvents.map((item) => (
              <p className="admin-published-race" key={item.id}>
                <strong>
                  Round {item.round}: {item.track}
                </strong>{' '}
                <button className="button button--secondary button--compact" type="button" disabled={busy} aria-expanded={viewId === item.id} onClick={event => openRace(item.id, event.currentTarget)}>
                  Edit Race
                </button>{' '}
                {state.imports.find((entry) => entry.eventId === item.id) ? <button className="button button--secondary button--compact" type="button" disabled={busy} onClick={() => void runSave(async () => setSource(await loadIndyImportSource(state.imports.find((entry) => entry.eventId === item.id)!, state)))}>View Original JSON</button> : null}{' '}
                <button
                  className="button button--danger button--compact"
                  type="button"
                  disabled={busy}
                  onClick={() => void runSave(async () => {
                    if (
                      !confirm(
                        'Delete the published results for this race? The scheduled event will remain.',
                      )
                    )
                      return
                    const updated = await mutateIndyAdmin({ action: 'deleteResults', eventId: item.id })
                    if (viewId === item.id) closeRace()
                    setSource(null)
                    await refresh('Race results deleted. The event is scheduled again.', updated)
                  })}
                >
                  Delete Results
                </button>
              </p>
            ))}
          </div>
        ))
      ) : (
        <p>No published races yet.</p>
      )}
      {viewId && state.results[viewId]?.length ? (
        <RaceEditor
          key={viewId}
          event={state.schedule.find((item) => item.id === viewId)!}
          rows={state.results[viewId]}
          refresh={refresh}
          title={raceTitle}
          close={closeRace}
        />
      ) : null}
      {source ? <ImportSourceViewer source={source} close={() => setSource(null)} /> : null}
    </AdminSection>
  )
}

const indycarAdminTools: LeagueAdminTool[] = [
  { path: 'seasons', eyebrow: 'Season control', title: 'Seasons', description: 'Create seasons, choose the active season, and manage race timing.' },
  { path: 'points', eyebrow: 'Scoring', title: 'Points', description: 'Configure finishing-position and bonus-point values.' },
  { path: 'schedule', eyebrow: 'Calendar', title: 'Schedule', description: 'Create, reorder, update, and remove scheduled events.' },
  { path: 'results', eyebrow: 'Race control', title: 'Race Results', description: 'Import iRacing results, review race order, penalties, and scoring.' },
]

export function IndycarAdminPage() {
  const { tool } = useParams<{ tool?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<IndyAdminState | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const refresh = async (message = '', savedState?: IndyAdminState) => {
    try {
      setState(savedState?.seasons ? savedState : await loadIndyAdmin())
      setError('')
      setSaved(message)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load IndyCar administration.')
      setSaved('')
    }
  }
  useEffect(() => {
    let active = true
    loadIndyAdmin()
      .then((nextState) => {
        if (active) setState(nextState)
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error ? reason.message : 'Could not load IndyCar administration.',
          )
      })
    return () => {
      active = false
    }
  }, [])
  const selectedSeason = useMemo(
    () => state?.seasons.find((item) => item.id === searchParams.get('season')) ?? state?.seasons.find((item) => item.status === 'active') ?? state?.seasons[0],
    [state, searchParams],
  )
  if (tool && !indycarAdminTools.some((item) => item.path === tool)) return <Navigate to="/admin/indycar" replace />
  if (!state) return <AdminLoadState league="IndyCar" error={error} retry={() => { setError(''); void refresh() }} />
  return (
    <section className="admin-dashboard">
      <div className="container">
        <div className="admin-page-heading">
          <div>
            <p className="eyebrow">Grassroots Racing Administration</p>
            <h1>Manage IndyCar</h1>
          </div>
          <Link className="button button--secondary" to="/admin">
            Dashboard
          </Link>
        </div>
        {state.seasons.length ? <div className="admin-season-context">
          <div><span>IndyCar</span><strong>{selectedSeason?.name}</strong>{selectedSeason ? <em>{selectedSeason.status}</em> : null}</div>
          <label>Season<select value={selectedSeason?.id ?? ''} onChange={(event) => setSearchParams({ season: event.target.value })}>{state.seasons.map((season) => <option key={season.id} value={season.id}>{season.name} ({season.status})</option>)}</select></label>
        </div> : null}
        {!tool && <LeagueStatusSwitch league="indycar" />}
        {!tool ? <p className="admin-dashboard__intro">Choose a tool to manage this league.</p> : null}
        <LeagueAdminNav basePath="/admin/indycar" leagueName="IndyCar" tools={indycarAdminTools} activeTool={tool} />
        <AdminNotice error={error} saved={saved} />
        {!tool && selectedSeason ? <section className="admin-card admin-card--standalone"><header className="admin-card__standalone-heading"><small>Season overview</small><h2>{selectedSeason.name}</h2></header><div className="admin-season-metrics">
          <div><strong>{new Set(state.schedule.filter((event) => event.seasonId === selectedSeason.id).flatMap((event) => (state.results[event.id] ?? []).map((row) => row.customerId ? `id:${row.customerId}` : `name:${row.driver.toLowerCase()}`))).size}</strong><span>Drivers with results</span></div>
          <div><strong>{state.schedule.filter((event) => event.seasonId === selectedSeason.id).length}</strong><span>Scheduled races</span></div>
          <div><strong>{state.schedule.filter((event) => event.seasonId === selectedSeason.id && event.status === 'completed').length}</strong><span>Completed races</span></div>
        </div></section> : null}
        {tool === 'seasons' ? <SeasonEditor key={selectedSeason?.id} state={state} seasonId={selectedSeason?.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'points' ? <PointsEditor key={`points-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'schedule' ? <ScheduleEditor key={`schedule-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'results' ? <ResultsImporter key={`results-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {tool && tool !== 'seasons' && !selectedSeason ? <p className="admin-notice">Create a season in <Link to="/admin/indycar/seasons">Seasons</Link> before using this tool.</p> : null}
      </div>
    </section>
  )
}


export function AdminPage() {
  return (
    <section className="admin-dashboard" aria-labelledby="admin-title">
      <div className="container">
        <p className="eyebrow">Grassroots Racing Administration</p>
        <h1 id="admin-title">Admin Dashboard</h1>
        <SponsorPopupSwitch />
        <div className="admin-dashboard-grid">
          <Link className="admin-module" to="/admin/wrapped">
            <span>Community</span>
            <strong>GRR Wrapped</strong>
            <p>Generate, preview, and launch annual driver and community recaps.</p>
            <span className="admin-module__action">Open GRR Wrapped →</span>
          </Link>
          <Link className="admin-module" to="/admin/accounts">
            <span>Community</span>
            <strong>Member Accounts</strong>
            <p>Manage accounts, driver claims, and administrative access.</p>
            <span className="admin-module__action">Open member accounts →</span>
          </Link>
          <Link className="admin-module" to="/admin/indycar">
            <span>IndyCar</span>
            <strong>Manage IndyCar</strong>
            <p>Seasons, points, schedule, JSON imports, results, and standings.</p>
            <span className="admin-module__action">Open management →</span>
          </Link>
          <Link className="admin-module" to="/admin/grrx-rally">
            <span>GRRx Rally</span>
            <strong>Manage GRRx Rally</strong>
            <p>Configure seasons, rosters, event formats, session progression, scoring, and results.</p>
            <span className="admin-module__action">Open management →</span>
          </Link>
          <Link className="admin-module" to="/admin/cup">
            <span>Cup Series</span>
            <strong>Manage Cup Series</strong>
            <p>Sync seasons, manage the schedule and penalties, and publish the sporting code.</p>
            <span className="admin-module__action">Open management →</span>
          </Link>
          <Link className="admin-module" to="/admin/gt">
            <span>GT League</span>
            <strong>Manage GT League</strong>
            <p>
              Classes, teams, points, schedules, results, stewarding, sporting code, and Discord announcements.
            </p>
            <span className="admin-module__action">Open management →</span>
          </Link>
          <Link className="admin-module" to="/admin/gallery">
            <span>Community</span>
            <strong>Manage Gallery</strong>
            <p>Review, approve, reject, and remove community race photos.</p>
            <span className="admin-module__action">Open moderation →</span>
          </Link>
          <Link className="admin-module" to="/admin/partners">
            <span>Partnerships</span>
            <strong>Partners</strong>
            <p>Manage partner logos, offers, and their order on the public Partners page.</p>
            <span className="admin-module__action">Manage partners →</span>
          </Link>
          <Link className="admin-module" to="/admin/sponsorships">
            <span>Partnerships</span>
            <strong>Sponsorship Inquiries</strong>
            <p>Review proposals, view brand assets, track outreach, and contact potential sponsors.</p>
            <span className="admin-module__action">Open inquiries →</span>
          </Link>
        </div>
      </div>
    </section>
  )
}
