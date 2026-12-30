import { useRaceReview } from '../components/admin/useRaceReview'
import { useResultFile } from '../components/admin/useResultFile'
import { AdminSection as Section, AdminLoadState, AdminNotice, type AdminSectionControl as Control } from '../components/admin/AdminSection'
import { useAdminSave } from '../components/admin/useAdminSave'
import { Fragment, useEffect, useId, useMemo, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { SportingCodeAdmin } from '../components/admin/SportingCodeAdmin'
import { GtClassRemoval } from '../components/admin/GtClassRemoval'
import { GtScheduleLogoEditor } from '../components/admin/GtScheduleLogoEditor'
import { LeagueAdminNav, type LeagueAdminTool } from '../components/admin/LeagueAdminNav'
import { ImportSourceViewer, type ImportSource } from '../components/admin/ImportSourceViewer'
import { GtStewarding } from '../components/admin/GtStewarding'
import { GtDiscordAnnouncements } from '../components/admin/GtDiscordAnnouncements'
import { defaultGtPoints, gtClasses, gtClassesForSeason, loadGtAdmin, loadGtImportSource, mutateGtAdmin, prepareGtAdminState } from '../services/gtAdmin'
import { parseGtResultJson } from '../services/gtImport'
import { normalizeGtDriverName } from '../config/gtRoster'
import { canonicalGtCarName, gtCarNames } from '../config/gtCars'
import type {
  GtAdminState,
  GtClassKey,
  GtDriverAssignment,
  GtImportPreview,
  GtManagedResult,
  GtPointsConfig,
  GtRaceFormat,
  GtScheduledEvent,
  GtSeason,
  GtTeam,
} from '../types/gtAdmin'

const id = () => crypto.randomUUID()
function CarInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const listId = useId()
  return <>
    <input
      value={value}
      list={listId}
      onChange={(event) => onChange(canonicalGtCarName(event.target.value))}
      onBlur={(event) => onChange(canonicalGtCarName(event.target.value))}
      placeholder="Select or enter a car"
    />
    <datalist id={listId}>{gtCarNames.map((car) => <option value={car} key={car} />)}</datalist>
  </>
}
const newSeason = (): GtSeason => ({
  id: id(),
  name: 'GT League Season 1',
  status: 'draft',
  isComplete: false,
  raceTime: '20:00',
  timezone: 'America/New_York',
  dropWeeks: 0,
  dropStartRound: 2,
  legacyRosterFallback: 0,
})

function SeasonEditor({
  state,
  seasonId,
  refresh,
  ...control
}: { state: GtAdminState; seasonId?: string; refresh: (message?: string, savedState?: GtAdminState) => Promise<void> } & Control) {
  const [season, setSeason] = useState(
    state.seasons.find((item) => item.id === seasonId) ?? state.seasons.find((item) => item.status === 'active') ?? state.seasons[0] ?? newSeason(),
  )
  const [copyFrom, setCopyFrom] = useState('')
  const [copy, setCopy] = useState({ drivers: true, teams: true, schedule: false, settings: true })
  const isNew = !state.seasons.some((item) => item.id === season.id)
  const { busy, saveError, runSave } = useAdminSave()
  const save = () => runSave(async () => {
    const updated = await mutateGtAdmin({ action: 'saveSeason', season, copyFrom: isNew ? copyFrom : '', copy })
    await refresh('GT season saved.', updated)
  })
  const activate = (item: GtSeason) => {
    if (!confirm(`Set ${item.name} as the active public GT season?`)) return
    void runSave(async () => {
      const updated = await mutateGtAdmin({ action: 'saveSeason', season: { ...item, status: 'active' } })
      setSeason({ ...item, status: 'active' })
      await refresh(`${item.name} is now the active GT season.`, updated)
    })
  }
  return (
    <Section title="GT League season" eyebrow="Season control" {...control}>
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
      {state.seasons.length ? <div className="admin-table-wrap" role="region" aria-label="GT seasons" tabIndex={0}><table className="admin-table admin-season-list">
        <thead><tr><th scope="col" className="table-name-cell">Season</th><th scope="col">Status</th><th scope="col">Race Time</th><th scope="col">Actions</th></tr></thead>
        <tbody>{state.seasons.map((item) => <tr className={!isNew && item.id === season.id ? 'is-selected' : undefined} key={item.id}>
          <td className="table-name-cell"><strong>{item.name}</strong></td><td><span className={`admin-season-status admin-season-status--${item.status}`}>{item.status}</span></td><td>{item.raceTime} · {item.timezone}</td>
          <td><div className="admin-season-list__actions"><button type="button" disabled={busy} onClick={() => { setSeason(item); setCopyFrom('') }}>Edit</button><button className="button button--compact" type="button" disabled={busy || item.status === 'active'} onClick={() => void activate(item)}>{item.status === 'active' ? 'Active Season' : 'Set Active'}</button></div></td>
        </tr>)}</tbody>
      </table></div> : <p className="admin-notice">No GT seasons have been created yet. Create the first season to get started.</p>}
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
              setSeason({ ...season, status: event.target.value as GtSeason['status'] })
            }
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label className="admin-season-completion">
          Championship state
          <span><input type="checkbox" checked={season.isComplete} onChange={(event) => setSeason({ ...season, isComplete: event.target.checked })} /> Season results are final and champions are official</span>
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
        <label>
          Driver drop weeks
          <input
            type="number"
            min="0"
            step="1"
            value={season.dropWeeks ?? 0}
            onChange={(event) => setSeason({ ...season, dropWeeks: Math.max(0, Math.trunc(Number(event.target.value) || 0)) })}
          />
          <small>Each driver’s lowest-scoring completed round, including an absence worth 0 points, is dropped.</small>
        </label>
        <label>
          Calculate drops after round
          <input
            type="number"
            min="1"
            step="1"
            value={season.dropStartRound ?? 2}
            onChange={(event) => setSeason({ ...season, dropStartRound: Math.max(1, Math.trunc(Number(event.target.value) || 1)) })}
          />
          <small>Drop selections stay hidden until this round has been completed.</small>
        </label>
      </div>
      {isNew && state.seasons.length ? <fieldset className="admin-copy-options"><legend>Initialize from another season</legend>
        <label>Copy from<select value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}><option value="">Start blank</option>{state.seasons.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {copyFrom ? <div>{([['drivers', 'Driver roster'], ['teams', 'Teams and assignments'], ['schedule', 'Schedule structure'], ['settings', 'Scoring settings']] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={copy[key]} onChange={(event) => setCopy({ ...copy, [key]: event.target.checked })} /> {label}</label>)}</div> : null}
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
    </Section>
  )
}

function PointsEditor({
  state,
  seasonId,
  refresh,
  ...control
}: {
  state: GtAdminState
  seasonId: string
  refresh: (message?: string, savedState?: GtAdminState) => Promise<void>
} & Control) {
  const { busy, runSave, saveError } = useAdminSave()
  const [format, setFormat] = useState<GtRaceFormat>('standard')
  const [config, setConfig] = useState<GtPointsConfig>(
    state.points[seasonId]?.[format] ?? structuredClone(defaultGtPoints),
  )
  return (
    <Section
      title="Race format points tables"
      eyebrow="Scoring"
      summary="Standard and endurance tables apply to future and unofficial races. Official races retain their race-day points table."
      {...control}
    >
      <AdminNotice error={saveError} />
      {busy && <p role="status">Updating points…</p>}
      <label>
        Race format
        <select
          disabled={busy}
          value={format}
          onChange={(event) => {
            const next = event.target.value as GtRaceFormat
            setFormat(next)
            setConfig(state.points[seasonId]?.[next] ?? structuredClone(defaultGtPoints))
          }}
        >
          <option value="standard">Standard</option>
          <option value="endurance">Endurance</option>
        </select>
      </label>
      <p className="admin-notice">
        All season classes use this table and are scored independently within their own class.
      </p>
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
          Fastest lap bonus
          <input
            type="number"
            min="0"
            value={config.fastestLapBonus}
            onChange={(event) =>
              setConfig({ ...config, fastestLapBonus: Number(event.target.value) })
            }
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
              type="number"
              min="0"
              value={rule.points}
              onChange={(event) =>
                setConfig({
                  ...config,
                  positions: config.positions.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, points: Number(event.target.value) } : item,
                  ),
                })
              }
            />
          </label>
        ))}
      </div>
      <button
        className="button"
        type="button"
        disabled={busy}
        onClick={() => void runSave(async () => {
          const updated = await mutateGtAdmin({ action: 'savePoints', seasonId, format, points: config })
          await refresh(`${format === 'standard' ? 'Standard' : 'Endurance'} points saved.`, updated)
        })}
      >
        {busy ? 'Saving…' : 'Save points table'}
      </button>
    </Section>
  )
}

function ClassSettings({ state, season, refresh }: {
  state: GtAdminState
  season: GtSeason
  refresh: (message: string, savedState?: GtAdminState) => Promise<void>
}) {
  const saved = gtClassesForSeason(state, season.id)
  const [removing, setRemoving] = useState('')
  const [newName, setNewName] = useState('')
  const [category, setCategory] = useState('')
  const target = saved.find(item => item.key === removing)
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const locked = season.isComplete || season.status === 'archived'
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const move = (index: number, direction: number) => {
    const next = [...draft]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    const entry = next[index]
    next[index] = next[target]
    next[target] = entry
    setDraft(next)
  }
  const change = async (body: Record<string, unknown>, message: string) => {
    setSaving(true)
    setError('')
    try {
      const next = await mutateGtAdmin({ ...body, seasonId: season.id })
      setDraft(gtClassesForSeason(next, season.id))
      setRemoving('')
      if (body.action === 'createClass') { setNewName(''); setCategory('') }
      await refresh(message, next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save class settings.')
    } finally { setSaving(false) }
  }
  return <Section title="Class Settings" eyebrow="Competition" standalone>
    {locked && <p className="admin-notice">Class settings are locked for completed and archived seasons.</p>}
    {!draft.length && <p className="admin-notice">This season has no saved class definitions.</p>}
    {error && <p className="admin-notice admin-notice--error" role="alert">{error}</p>}
    {draft.length > 0 && <form className="admin-class-settings" onSubmit={async (event) => {
      event.preventDefault()
      await change({ action: 'saveClassPresentation', classes: draft.map(({key, label, color}) => ({key, label, color: color ?? null})) }, 'Class settings saved.')
    }}>
      {draft.map((entry, index) => {
        const count = (state.storedRoster ?? state).assignments.filter((driver) =>
          driver.seasonId === season.id && driver.classKey === entry.key && driver.active !== false,
        ).length
        const vehicleCategory = entry.vehicleCategory ?? gtClasses.find(item => item.key === entry.key)?.vehicleCategory
        return <fieldset className="admin-form-grid" key={entry.key} disabled={locked || saving || Boolean(target)}>
          <legend>{index + 1}. {entry.label}</legend>
          <label>Class Name<input required maxLength={100} value={entry.label}
            onChange={(event) => setDraft(draft.map((item) => item.key === entry.key
              ? { ...item, label: event.target.value } : item))} /></label>
          <label>Class Color<input type="color" value={entry.color ?? '#a3e635'}
            onChange={(event) => setDraft(draft.map((item) => item.key === entry.key
              ? { ...item, color: event.target.value } : item))} /></label>
          <p>{vehicleCategory && `${vehicleCategory} · `}{count} assigned {count === 1 ? 'driver' : 'drivers'}</p>
          <div className="admin-form-actions">
            <button className="button button--secondary button--compact" type="button" disabled={index === 0} onClick={() => move(index, -1)}
              aria-label={`Move ${entry.label} up`}>Move up</button>
            <button className="button button--secondary button--compact" type="button" disabled={index === draft.length - 1} onClick={() => move(index, 1)}
              aria-label={`Move ${entry.label} down`}>Move down</button>
            {!locked && <button className="admin-action--danger" type="button" disabled={dirty || saving}
              aria-label={`Remove ${entry.label}`} onClick={() => { setError(''); setRemoving(entry.key) }}>Remove class</button>}
          </div>
        </fieldset>
      })}
      <div className="admin-form-actions">
        <button className="button" disabled={locked || saving || !dirty}>{saving ? 'Saving…' : 'Save class settings'}</button>
        <button className="button button--secondary" type="button" disabled={saving || !dirty} onClick={() => setDraft(saved)}>Reset changes</button>
        {dirty && <span role="status">Unsaved changes</span>}
      </div>
    </form>}
    {target && !locked && <GtClassRemoval key={target.key} season={season} definition={target} classes={saved} state={state}
      busy={saving} close={() => { setRemoving(''); setError('') }}
      submit={(drivers, teams) => change({ action: 'removeClass', classKey: target.key, drivers, teams }, 'Class removed from the current roster.')} />}
    {!locked && !target && <form className="admin-class-settings" onSubmit={event => {
      event.preventDefault()
      void change({ action: 'createClass', label: newName, vehicleCategory: category || null }, 'Class created.')
    }}>
      <fieldset className="admin-form-grid" disabled={saving || dirty}>
        <legend>Add class</legend>
        <label>New class name<input required maxLength={100} value={newName} onChange={e => setNewName(e.target.value)} /></label>
        <label>Vehicle category (optional)<select value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">Unspecified</option><option>GT3</option><option>GTP</option>
        </select></label>
        <button className="button" disabled={saving || !newName.trim()}>Create class</button>
      </fieldset>
    </form>}
    {dirty && <p>Save or reset your edits before adding or removing a class.</p>}
  </Section>
}

function AssignmentsEditor({
  state,
  seasonId,
  refresh,
  ...control
}: {
  state: GtAdminState
  seasonId: string
  refresh: (message?: string, savedState?: GtAdminState) => Promise<void>
} & Control) {
  const seasonClasses = gtClassesForSeason(state, seasonId)
  const blank = (): GtDriverAssignment => ({
    seasonId,
    customerId: 0,
    driver: '',
    classKey: seasonClasses[0]?.key ?? '',
    team: '',
    car: '',
  })
  const rows = state.assignments.filter((entry) => entry.seasonId === seasonId)
  const { busy, runSave, saveError } = useAdminSave()
  const [newItem, setNewItem] = useState(blank())
  const existingClass = rows.find(
    (row) => row.customerId === newItem.customerId && row.active !== false,
  )?.classKey
  const requiresClassChange = Boolean(existingClass && existingClass !== newItem.classKey)
  const [editing, setEditing] = useState<GtDriverAssignment | null>(null)
  const [editingClass, setEditingClass] = useState<GtClassKey | null>(null)
  const [changingClass, setChangingClass] = useState(false)
  const [savingAssignment, setSavingAssignment] = useState(false)
  const [assignmentError, setAssignmentError] = useState('')
  const [search, setSearch] = useState('')
  const [classFilter, setClassFilter] = useState('all')
  const [carFilter, setCarFilter] = useState('all')
  const [sort, setSort] = useState<'driver' | 'classKey' | 'car' | 'team'>('driver')
  const [descending, setDescending] = useState(false)
  const cars = [...new Set(rows.map((row) => row.car).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  )
  const activeCar = cars.includes(carFilter) ? carFilter : 'all'
  const visibleRows = rows
    .filter((row) => {
      const query = search.trim().toLowerCase()
      const matchesSearch =
        !query ||
        [row.driver, row.car, row.team, String(row.customerId)].some((value) =>
          value.toLowerCase().includes(query),
        )
      return (
        matchesSearch &&
        (classFilter === 'all' || row.classKey === classFilter) &&
        (activeCar === 'all' || row.car === activeCar)
      )
    })
    .sort((left, right) => {
      const comparison = String(left[sort] || '').localeCompare(
        String(right[sort] || ''),
        undefined,
        { numeric: true, sensitivity: 'base' },
      )
      return descending ? -comparison : comparison
    })
  const changeSort = (next: typeof sort) => {
    if (sort === next) setDescending((value) => !value)
    else {
      setSort(next)
      setDescending(false)
    }
  }
  const editFields = (
    value: GtDriverAssignment,
    setValue: (next: GtDriverAssignment) => void,
    mode: 'add' | 'edit' | 'move' = 'add',
  ) => (
    <div className="admin-form-grid">
      <label>
        Customer ID
        <input
          type="number"
          min="1"
          value={value.customerId > 0 ? value.customerId : ''}
          placeholder="Assigned on import"
          readOnly={mode === 'move'}
          onChange={(event) =>
            setValue({ ...value, customerId: Number(event.target.value) || value.customerId })
          }
        />
      </label>
      <label>
        Driver
        <input
          value={value.driver}
          readOnly={mode === 'move'}
          onChange={(event) => setValue({ ...value, driver: event.target.value })}
        />
      </label>
      <label>
        {mode === 'move' ? 'New class' : 'GRR class'}
        <select
          value={value.classKey}
          disabled={mode === 'edit'}
          onChange={(event) => {
            const classKey = event.target.value as GtClassKey
            if (mode === 'move') {
              const previous = rows.find(
                (row) => row.customerId === value.customerId && row.classKey === classKey,
              )
              setValue({ ...value, classKey, team: previous?.team ?? value.team, car: previous?.car || value.car })
            } else {
              setValue({ ...value, classKey })
            }
          }}
        >
          {seasonClasses.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Team
        <input
          value={value.team}
          onChange={(event) => setValue({ ...value, team: event.target.value })}
        />
      </label>
      <label>
        Car
        <CarInput value={value.car} onChange={(car) => setValue({ ...value, car })} />
      </label>
    </div>
  )
  return (
    <Section
      title="Driver class assignments"
      eyebrow="Roster"
      summary={`${rows.length} drivers assigned`}
      {...control}
    >
      <p>
        Search and filter the season roster below. Customer IDs marked pending will be connected
        when you use Save New Drivers on a matching iRacing import.
      </p>
      <p>
        Use Change class on an active assignment to set the class for new imports. Published
        results, points, and stats stay with the class the driver raced in.
      </p>
      <AdminNotice error={saveError} />
      {busy && <p role="status">Updating roster…</p>}
      <details>
        <summary>Add a new driver</summary>
        {editFields(newItem, setNewItem)}
        <button
          className="button"
          type="button"
          disabled={busy || savingAssignment || !newItem.customerId || !newItem.driver || !newItem.classKey || requiresClassChange}
          onClick={() => void runSave(async () => {
            const updated = await mutateGtAdmin({ action: 'saveAssignment', assignment: newItem })
            setNewItem(blank())
            await refresh('Driver assignment saved.', updated)
          })}
        >
          Add driver
        </button>
        {requiresClassChange && <p>Use Change class on this driver’s active roster row.</p>}
      </details>
      <div className="admin-form-grid">
        <label>
          Search roster
          <input
            type="search"
            value={search}
            placeholder="Driver, team, car, or ID"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label>
          Class
          <select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
            <option value="all">All classes</option>
            {seasonClasses.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Car
          <select value={activeCar} onChange={(event) => setCarFilter(event.target.value)}>
            <option value="all">All cars</option>
            {cars.map((car) => (
              <option key={car} value={car}>
                {car}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p role="status">{visibleRows.length} of {rows.length} drivers shown</p>
      {(search || activeCar !== 'all' || classFilter !== 'all') && <button className="button button--compact button--secondary" type="button"
        onClick={() => { setSearch(''); setCarFilter('all'); setClassFilter('all') }}>Clear filters</button>}
      <div className="admin-table-wrap" role="region" aria-label="Driver assignments" tabIndex={0}>
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col" className="table-name-cell" aria-sort={sort === 'driver' ? (descending ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => changeSort('driver')}>
                  Driver {sort === 'driver' ? (descending ? '▼' : '▲') : ''}
                </button>
              </th>
              <th scope="col">ID</th>
              <th scope="col" aria-sort={sort === 'classKey' ? (descending ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => changeSort('classKey')}>
                  Class {sort === 'classKey' ? (descending ? '▼' : '▲') : ''}
                </button>
              </th>
              <th scope="col" aria-sort={sort === 'team' ? (descending ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => changeSort('team')}>
                  Team {sort === 'team' ? (descending ? '▼' : '▲') : ''}
                </button>
              </th>
              <th scope="col" aria-sort={sort === 'car' ? (descending ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => changeSort('car')}>
                  Car {sort === 'car' ? (descending ? '▼' : '▲') : ''}
                </button>
              </th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {!visibleRows.length && <tr><td colSpan={6}>{rows.length ? 'No drivers match the current filters.' : 'No drivers assigned yet.'}</td></tr>}
            {visibleRows.map((row) => (
              <Fragment key={`${row.customerId}:${row.classKey}:${row.driver}`}>
                <tr>
                  <td className="table-name-cell">{row.driver}</td>
                  <td>{row.customerId > 0 ? row.customerId : 'Pending'}</td>
                  <td>
                    {(state.classes[seasonId] ?? seasonClasses).find((item) => item.key === row.classKey)?.label}
                    {row.active === false ? ' (Historical)' : ''}
                  </td>
                  <td>{row.team || '—'}</td>
                  <td>{row.car || '—'}</td>
                  <td>
                    {row.active === false ? null : (
                      <>
                        <button
                          type="button"
                          disabled={busy || savingAssignment}
                          onClick={() => {
                            setAssignmentError('')
                            if (!changingClass && editing?.customerId === row.customerId && editingClass === row.classKey) {
                              setEditing(null)
                              setEditingClass(null)
                            } else {
                              setEditing({ ...row })
                              setEditingClass(row.classKey)
                              setChangingClass(false)
                            }
                          }}
                        >
                          Edit
                        </button>{' '}
                        <button
                          type="button"
                          disabled={busy || savingAssignment}
                          onClick={() => {
                            setAssignmentError('')
                            setEditing({ ...row })
                            setEditingClass(row.classKey)
                            setChangingClass(true)
                          }}
                        >
                          Change class
                        </button>{' '}
                      </>
                    )}
                    <button
                      type="button"
                      className="admin-action--danger"
                      disabled={busy || savingAssignment}
                      onClick={() => void runSave(async () => {
                        if (!confirm(`Remove ${row.driver}'s class assignment?`)) return
                        const updated = await mutateGtAdmin({
                          action: 'deleteAssignment',
                          seasonId,
                          customerId: row.customerId,
                          classKey: row.classKey,
                        })
                        await refresh('Assignment removed.', updated)
                      })}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
                {editing?.customerId === row.customerId && editingClass === row.classKey ? (
                  <tr className="admin-table__editor">
                    <td colSpan={6}>
                      {editFields(editing, setEditing, changingClass ? 'move' : 'edit')}
                      <div className="admin-card__actions">
                        <button
                          className="button"
                          type="button"
                          disabled={busy || savingAssignment || !editing.driver || (changingClass && editingClass === editing.classKey)}
                          onClick={async () => {
                            setSavingAssignment(true)
                            setAssignmentError('')
                            try {
                              const saved = await mutateGtAdmin(
                                changingClass
                                  ? {
                                      action: 'moveAssignmentClass',
                                      fromClassKey: row.classKey,
                                      assignment: editing,
                                    }
                                  : { action: 'saveAssignment', assignment: editing },
                              )
                              await refresh(
                                changingClass
                                  ? 'Driver moved to the new class. Published results and points were preserved.'
                                  : 'Driver assignment saved.',
                                saved,
                              )
                              setEditing(null)
                              setEditingClass(null)
                            } catch (reason) {
                              setAssignmentError(reason instanceof Error ? reason.message : 'Could not save the driver assignment.')
                            } finally {
                              setSavingAssignment(false)
                            }
                          }}
                        >
                          {savingAssignment ? 'Saving…' : changingClass ? 'Save class change' : 'Save changes'}
                        </button>
                        <button type="button" disabled={busy || savingAssignment} onClick={() => { setEditing(null); setEditingClass(null) }}>
                          Cancel
                        </button>
                      </div>
                      {assignmentError && <p className="admin-notice admin-notice--error" role="alert">{assignmentError}</p>}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function TeamsEditor({
  state,
  seasonId,
  refresh,
  ...control
}: {
  state: GtAdminState
  seasonId: string
  refresh: (message?: string, savedState?: GtAdminState) => Promise<void>
} & Control) {
  const seasonClasses = gtClassesForSeason(state, seasonId)
  const drivers = state.assignments
    .filter((item) => item.seasonId === seasonId && item.active !== false)
    .sort((a, b) => a.driver.localeCompare(b.driver))
  const teams = state.teams.filter((item) => item.seasonId === seasonId)
  const blank = (): GtTeam => ({
    id: id(),
    seasonId,
    name: '',
    classKey: seasonClasses[0]?.key ?? '',
    car: '',
    memberIds: [],
    memberNames: [],
  })
  const { busy, runSave, saveError } = useAdminSave()
  const [team, setTeam] = useState(blank())
  const [search, setSearch] = useState('')
  const [showAllClasses, setShowAllClasses] = useState(false)
  const visible = drivers.filter(
    (driver) =>
      (showAllClasses ||
        driver.classKey === team.classKey ||
        team.memberNames.includes(driver.driver)) &&
      (!search.trim() ||
        `${driver.driver} ${driver.car} ${driver.classKey}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  )
  const selected = (driver: GtDriverAssignment) => team.memberNames.includes(driver.driver)
  const toggle = (driver: GtDriverAssignment) =>
    setTeam((current) =>
      selected(driver)
        ? {
            ...current,
            memberNames: current.memberNames.filter((name) => name !== driver.driver),
            memberIds: current.memberIds.filter(
              (_, index) => current.memberNames[index] !== driver.driver,
            ),
          }
        : {
            ...current,
            memberNames: [...current.memberNames, driver.driver],
            memberIds: [...current.memberIds, driver.customerId],
          },
    )
  return (
    <Section
      title="Teams"
      eyebrow="Team management"
      summary={`${teams.length} team${teams.length === 1 ? '' : 's'}`}
      {...control}
    >
      <AdminNotice error={saveError} />
      {busy && <p role="status">Updating teams…</p>}
      <div className="admin-team-workspace">
        <aside className="admin-team-sidebar" aria-label="GT teams">
          <div className="admin-team-sidebar__heading">
            <div>
              <p className="eyebrow">Season roster</p>
              <h3>Your teams</h3>
            </div>
            <span>{teams.length}</span>
          </div>
          <div className="admin-team-tabs">
        <button
          type="button"
          disabled={busy}
          aria-pressed={!teams.some((item) => item.id === team.id)}
          className={!teams.some((item) => item.id === team.id) ? 'is-active' : ''}
          onClick={() => setTeam(blank())}
        >
          + New team
        </button>
        {teams.map((item) => (
          <button
            type="button"
            disabled={busy}
            aria-pressed={team.id === item.id}
            className={team.id === item.id ? 'is-active' : ''}
            key={item.id}
            onClick={() => setTeam({ ...item })}
          >
            <strong>{item.name}</strong>
            <span>
              {seasonClasses.find((entry) => entry.key === item.classKey)?.label} ·{' '}
              {item.memberNames.length} driver{item.memberNames.length === 1 ? '' : 's'}
            </span>
          </button>
        ))}
          </div>
          {!teams.length && <p className="admin-team-empty">No teams created yet.</p>}
        </aside>
        <div className="admin-team-editor">
          <div className="admin-team-editor__heading">
            <div>
              <p className="eyebrow">
                {teams.some((item) => item.id === team.id) ? 'Edit team' : 'New team'}
              </p>
              <h3>{team.name || 'Team details'}</h3>
            </div>
            <span>1. Details</span>
          </div>
      <div className="admin-form-grid admin-team-details">
        <label>
          Team name
          <input
            value={team.name}
            onChange={(event) => setTeam({ ...team, name: event.target.value })}
          />
        </label>
        <label>
          Class
          <select
            value={team.classKey}
            onChange={(event) => setTeam({ ...team, classKey: event.target.value as GtClassKey })}
          >
            {seasonClasses.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Car
          <CarInput value={team.car} onChange={(car) => setTeam({ ...team, car })} />
        </label>
      </div>
      <div className="admin-team-editor__heading admin-team-editor__heading--drivers">
        <div>
          <span>2. Drivers</span>
          <p>
        Select the drivers on this team. Saving applies the team name, class, and car to their
        roster assignments and existing results.
          </p>
        </div>
        <strong>{team.memberNames.length} selected</strong>
      </div>
      <label className="admin-team-search">
        Find drivers
        <input
          type="search"
          value={search}
          placeholder="Search by driver, car, or class"
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className="admin-team-selection">
        <div>
          {team.memberNames.map((name) => (
            <button
              type="button"
              key={name}
              aria-label={`Remove ${name} from team`}
              onClick={() => {
                const driver = drivers.find((item) => item.driver === name)
                if (driver) toggle(driver)
              }}
            >
              {name} ×
            </button>
          ))}
        </div>
        {!team.memberNames.length && <p>No drivers selected yet.</p>}
      </div>
      <div className="admin-team-toolbar">
        <label>
          <input
            type="checkbox"
            checked={showAllClasses}
            onChange={(event) => setShowAllClasses(event.target.checked)}
          />{' '}
          Show drivers from all classes
        </label>
        <span>{visible.length} available</span>
        <button
          type="button"
          onClick={() =>
            setTeam((current) => {
              const additions = visible.filter(
                (driver) => !current.memberNames.includes(driver.driver),
              )
              return {
                ...current,
                memberNames: [...current.memberNames, ...additions.map((driver) => driver.driver)],
                memberIds: [...current.memberIds, ...additions.map((driver) => driver.customerId)],
              }
            })
          }
        >
          Select visible
        </button>
        <button type="button" onClick={() => setTeam({ ...team, memberIds: [], memberNames: [] })}>
          Clear
        </button>
      </div>
      <div className="admin-team-picker">
        {visible.map((driver) => (
          <label
            className={selected(driver) ? 'is-selected' : ''}
            key={`${driver.customerId}:${driver.driver}`}
          >
            <input type="checkbox" checked={selected(driver)} onChange={() => toggle(driver)} />
            <span>
              <strong>{driver.driver}</strong>
              <small>
                {seasonClasses.find((entry) => entry.key === driver.classKey)?.label} ·{' '}
                {driver.car || 'No car'}
              </small>
            </span>
          </label>
        ))}
        {!visible.length && <p className="admin-team-empty">No matching drivers.</p>}
      </div>
      <div className="admin-team-savebar">
        <div>
          <span>3. Save</span>
          <small>Saving updates roster assignments and existing results.</small>
        </div>
      <div className="admin-card__actions">
        <button
          className="button"
          type="button"
          disabled={busy || !team.classKey || !team.name || !team.memberNames.length}
          onClick={() => void runSave(async () => {
            const savedTeam = {
              ...team,
              memberIds: team.memberNames.map(
                (name) => drivers.find((driver) => driver.driver === name)?.customerId ?? 0,
              ),
            }
            const updated = await mutateGtAdmin({ action: 'saveTeam', team: savedTeam })
            setTeam(blank())
            await refresh('GT team saved and team standings updated.', updated)
          })}
        >
          {teams.some((item) => item.id === team.id) ? 'Save changes' : 'Create team'}
        </button>
        {teams.some((item) => item.id === team.id) && (
          <button type="button" onClick={() => setTeam(blank())}>
            Cancel edit
          </button>
        )}
        {teams.some((item) => item.id === team.id) && (
          <button
            type="button"
            className="admin-action--danger"
            disabled={busy}
            onClick={() => void runSave(async () => {
              if (!confirm(`Delete ${team.name}?`)) return
              const updated = await mutateGtAdmin({ action: 'deleteTeam', teamId: team.id })
              setTeam(blank())
              await refresh('GT team deleted.', updated)
            })}
          >
            Delete team
          </button>
        )}
      </div>
      </div>
        </div>
      </div>
      <div className="admin-table-wrap admin-team-table" role="region" aria-label="Season teams" tabIndex={0}>
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col" className="table-name-cell">Team</th>
              <th scope="col">Class</th>
              <th scope="col">Car</th>
              <th scope="col">Drivers</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {teams.length ? (
              teams.map((row) => (
                <tr key={row.id}>
                  <td className="table-name-cell">{row.name}</td>
                  <td>{seasonClasses.find((entry) => entry.key === row.classKey)?.label}</td>
                  <td>{row.car || '—'}</td>
                  <td>{row.memberNames.join(', ')}</td>
                  <td>
                    <button type="button" onClick={() => setTeam({ ...row })}>
                      Edit
                    </button>{' '}
                    <button
                      type="button"
                      className="admin-action--danger"
                      disabled={busy}
                      onClick={() => void runSave(async () => {
                        if (!confirm(`Delete ${row.name}?`)) return
                        const updated = await mutateGtAdmin({ action: 'deleteTeam', teamId: row.id })
                        if (team.id === row.id) setTeam(blank())
                        await refresh('GT team deleted.', updated)
                      })}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5}>No teams created yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function ScheduleEditor({
  state,
  seasonId,
  refresh,
  ...control
}: {
  state: GtAdminState
  seasonId: string
  refresh: (message?: string, savedState?: GtAdminState) => Promise<void>
} & Control) {
  const seasonClasses = gtClassesForSeason(state, seasonId)
  const rows = state.schedule
    .filter((item) => item.seasonId === seasonId)
    .sort((a, b) => a.round - b.round)
  const blank = (): GtScheduledEvent => ({
    id: id(),
    seasonId,
    round: rows.length + 1,
    date: '',
    track: '',
    laps: 0,
    format: 'standard',
    status: 'scheduled',
  })
  const [event, setEvent] = useState(blank())
  const currentEvent = rows.find(row => row.id === event.id)
  const { viewId, title: raceTitle, openRace, closeRace } = useRaceReview()
  const [logoEventId, setLogoEventId] = useState('')
  const { busy, runSave, saveError } = useAdminSave()
  const completed = rows.filter((item) => item.status === 'completed').length
  const standard = rows.filter((item) => item.format === 'standard').length
  const endurance = rows.filter((item) => item.format === 'endurance').length
  return (
    <Section
      title="Schedule Management"
      eyebrow="Calendar"
      summary={`${completed} completed · ${rows.length - completed} scheduled · ${standard} standard · ${endurance} endurance · ${rows.length} total`}
      {...control}
    >
      <AdminNotice error={saveError} />
      {busy && <p role="status">Updating schedule…</p>}
      <h3>Race schedule</h3>
      <div className="admin-table-wrap" role="region" aria-label="Season schedule" tabIndex={0}>
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col">Date</th>
              <th scope="col" className="table-name-cell">Track</th>
              <th scope="col">Format</th>
              <th scope="col">Laps</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length && <tr><td colSpan={7}>No scheduled events yet.</td></tr>}
            {rows.map((row) => (
              <Fragment key={row.id}>
              <tr>
                <td>{row.round}</td>
                <td>{row.date}</td>
                <td className="table-name-cell">{row.track}{row.trackConfig ? <small className="admin-table__subline">{row.trackConfig}</small> : null}</td>
                <td>
                  <select
                    aria-label={`Race format for round ${row.round}`}
                    disabled={busy || Number(row.official) === 1 || row.id === event.id}
                    value={row.format}
                    onChange={(change) => void runSave(async () => {
                      const updated = await mutateGtAdmin({
                        action: 'saveEvent',
                        event: { ...row, format: change.target.value as GtRaceFormat },
                      })
                      await refresh(`Round ${row.round} format updated.`, updated)
                    })}
                  >
                    <option value="standard">Standard</option>
                    <option value="endurance">Endurance</option>
                  </select>
                </td>
                <td>{row.laps}</td>
                <td>{row.status}</td>
                <td>
                  <button type="button" disabled={busy} onClick={() => setEvent(row)}>Edit schedule</button>{' '}
                  <button type="button" disabled={Boolean(logoEventId)} onClick={() => setLogoEventId(row.id)}>
                    {row.logoId ? 'Manage logo' : 'Add logo'}
                  </button>{' '}
                  {state.results[row.id]?.length ? (
                    <>
                      <button type="button" disabled={busy} aria-expanded={viewId === row.id} onClick={event => openRace(row.id, event.currentTarget)}>
                        Edit Race
                      </button>{' '}
                      <button
                        className="admin-action--danger"
                        type="button"
                        disabled={busy || Number(row.official) === 1}
                        onClick={() => void runSave(async () => {
                          if (!confirm('Delete these GT race results and their current adjustment projection? All stewarding decisions and appeals will be retained and reapplied automatically when you reimport the race JSON.')) return
                          const updated = await mutateGtAdmin({ action: 'deleteResults', eventId: row.id })
                          if (viewId === row.id) closeRace()
                          await refresh('GT results cleared. Stewarding decisions were preserved and will be reapplied when you reimport the JSON.', updated)
                        })}
                      >
                        {Number(row.official) === 1 ? 'Reopen in Stewarding first' : 'Delete Results'}
                      </button>{' '}
                    </>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy || Number(row.official) === 1}
                    className="admin-action--danger"
                    onClick={() => void runSave(async () => {
                      if (!confirm(`Remove round ${row.round} at ${row.track}? This permanently removes the event and its imports and results.`)) return
                      const updated = await mutateGtAdmin({ action: 'deleteEvent', eventId: row.id })
                      if (event.id === row.id) setEvent(blank())
                      if (viewId === row.id) closeRace()
                      if (logoEventId === row.id) setLogoEventId('')
                      await refresh('Event removed.', updated)
                    })}
                  >
                    Remove
                  </button>
                </td>
              </tr>
              {logoEventId === row.id && <tr><td colSpan={7}>
                <GtScheduleLogoEditor event={row} onClose={() => setLogoEventId('')} onSaved={refresh} />
              </td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <h3>{currentEvent ? 'Edit event' : 'Add event'}</h3>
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
          Race format
          <select
            disabled={Number(currentEvent?.official) === 1}
            value={event.format}
            onChange={(e) => setEvent({ ...event, format: e.target.value as GtRaceFormat })}
          >
            <option value="standard">Standard</option>
            <option value="endurance">Endurance</option>
          </select>
        </label>
        <label>
          Track
          <input
            value={event.track}
            onChange={(e) => setEvent({ ...event, track: e.target.value })}
          />
        </label>
        <label>
          Track configuration
          <input
            value={event.trackConfig ?? ''}
            onChange={(e) => setEvent({ ...event, trackConfig: e.target.value })}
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
        onClick={() => void runSave(async () => {
          // Result deletion can update the row while this form is open.
          // Keep only schedule fields from the draft, including unsaved track edits.
          const { round, date, format, track, trackConfig, laps } = event
          const schedule = currentEvent
            ? { ...currentEvent, round, date, format, track, trackConfig, laps }
            : event
          const updated = await mutateGtAdmin({ action: 'saveEvent', event: schedule })
          setEvent(blank())
          await refresh('GT schedule updated.', updated)
        })}
      >
        Save event
      </button>
      {currentEvent && <button className="button button--secondary" type="button" disabled={busy} onClick={() => setEvent(blank())}>Cancel edit</button>}
      {viewId && state.results[viewId]?.length ? (
        <RaceEditor
          key={viewId}
          event={rows.find((item) => item.id === viewId)!}
          rows={state.results[viewId]}
          refresh={refresh}
          title={raceTitle}
          close={closeRace}
          classes={state.classes[seasonId] ?? seasonClasses}
        />
      ) : null}
    </Section>
  )
}

function RaceEditor({
  title,
  event,
  rows,
  refresh,
  close,
  classes,
}: {
  event: GtScheduledEvent
  rows: GtManagedResult[]
  refresh: (message?: string, savedState?: GtAdminState) => Promise<void>
  close: () => void
  title: React.RefObject<HTMLHeadingElement | null>
  classes: { key: GtClassKey; label: string; retired?: boolean }[]
}) {
  const [results, setResults] = useState(() =>
    [...rows].sort((left, right) => left.overallPosition - right.overallPosition),
  )
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const { busy, runSave, saveError } = useAdminSave()
  const editLocked = Number(event.official) === 1 || Boolean(event.hasStewardingAdjustments)

  const move = (from: number, to: number) => {
    if (busy || editLocked || to < 0 || to >= results.length || from === to) return
    setResults((current) => {
      const reordered = [...current]
      const [moved] = reordered.splice(from, 1)
      reordered.splice(to, 0, moved)
      return reordered.map((row, index) => ({ ...row, overallPosition: index + 1 }))
    })
  }


  const save = () => runSave(async () => {
    if (editLocked) return
    const updated = await mutateGtAdmin({ action: 'saveResults', eventId: event.id, results })
    await refresh('GT race order, class assignments, penalties, and points were updated.', updated)
    close()
  })
  return (
    <div className="admin-race-editor">
      <div className="admin-race-editor__heading">
        <h3 ref={title} tabIndex={-1}>
          Edit Round {event.round}: {event.track}
        </h3>
        <button className="button button--compact button--secondary" type="button" disabled={busy} onClick={close}>
          Close
        </button>
      </div>

      {editLocked ? <p className="admin-notice" role="status">
        {Number(event.official) === 1 ? 'This race is official. Reopen it in ' : 'This race has active stewarding decisions. Review them in '}
        <Link to={'/admin/gt/stewarding?' + new URLSearchParams({ season: event.seasonId })}>GT Stewarding</Link>.
        {Number(event.official) !== 1 && ' Reimport corrected JSON to preserve the decisions.'}
      </p> : <p>
        Drag drivers into overall finishing order or use the move buttons. Adjust class, team, or
        penalty values before rescoring. Each GT class is positioned and scored independently.
      </p>}
      {saveError && <p className="admin-notice admin-notice--error" role="alert">{saveError}</p>}
      <div className="admin-table-wrap" role="region" aria-label="Race classification editor" tabIndex={0}>
        <table className="admin-table admin-results-editor">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Overall</th>
              <th scope="col" className="table-name-cell">Driver</th>
              <th scope="col">Class</th>
              <th scope="col">Start</th>
              <th scope="col">Team</th>
              <th scope="col">Penalty</th>
              <th scope="col">Current total</th>
            </tr>
          </thead>
          <tbody>
            {results.map((row, index) => (
              <tr
                key={row.id ?? row.customerId ?? row.driver}
                draggable={!busy && !editLocked}
                onDragStart={() => setDragIndex(index)}
                onDragOver={(dragEvent) => dragEvent.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) move(dragIndex, index)
                  setDragIndex(null)
                }}
                onDragEnd={() => setDragIndex(null)}
              >
                <td>
                  <span className="drag-handle" title="Drag to reorder" aria-hidden="true">
                    &#8597;
                  </span>
                  <button
                    type="button"
                    aria-label={`Move ${row.driver} up`}
                    disabled={busy || editLocked || index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    &uarr;
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${row.driver} down`}
                    disabled={busy || editLocked || index === results.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    &darr;
                  </button>
                </td>
                <td>{index + 1}</td>
                <td className="table-name-cell">{row.driver}</td>
                <td>
                  <select
                    aria-label={'Class for ' + row.driver}
                    value={row.classKey}
                    disabled={busy || editLocked}
                    onChange={(event) =>
                      setResults(
                        results.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, classKey: event.target.value as GtClassKey }
                            : item,
                        ),
                      )
                    }
                  >
                    {classes.filter(item => !item.retired || rows.some(old => old.id === row.id && old.driver === row.driver && old.classKey === item.key)).map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{row.start}</td>
                <td>
                  <input
                    aria-label={'Team for ' + row.driver}
                    value={row.team}
                    disabled={busy || editLocked}
                    onChange={(event) =>
                      setResults(
                        results.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, team: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    aria-label={'Penalty points for ' + row.driver}
                    value={row.penalty}
                    disabled={busy || editLocked}
                    onChange={(event) =>
                      setResults(
                        results.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, penalty: Math.max(0, Number(event.target.value) || 0) }
                            : item,
                        ),
                      )
                    }
                  />
                </td>
                <td>{row.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        className="button"
        type="button"
        disabled={busy || editLocked}
        onClick={save}
      >
        {busy ? 'Rescoring...' : 'Save & rescore race'}
      </button>
    </div>
  )
}

function Importer({
  state,
  seasonId,
  refresh,
  ...control
}: {
  state: GtAdminState
  seasonId: string
  refresh: (message?: string, savedState?: GtAdminState) => Promise<void>
} & Control) {
  const seasonClasses = gtClassesForSeason(state, seasonId)
  const [preview, setPreview] = useState<GtImportPreview | null>(null)
  const [drivers, setDrivers] = useState<GtManagedResult[]>([])
  const [rawJson, setRawJson] = useState<unknown>(null)
  const [filename, setFilename] = useState('')
  const [eventId, setEventId] = useState('')
  const { viewId, title: raceTitle, openRace, closeRace } = useRaceReview()
  const [source, setSource] = useState<ImportSource | null>(null)
  const { reading, fileError, readFile, fileInput, clearFile } = useResultFile()
  const { busy, runSave, saveError } = useAdminSave()
  const [publishError, setPublishError] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deletingEventId, setDeletingEventId] = useState('')
  const pending = busy || publishing || Boolean(deletingEventId) || reading
  const [rosterMismatch, setRosterMismatch] = useState(false)
  const events = state.schedule.filter((item) => item.seasonId === seasonId)
  const unassigned = drivers.filter((item) => !item.classKey).length
  const rosterIds = new Set(
    state.assignments.filter((item) => item.seasonId === seasonId).map((item) => item.customerId),
  )
  const newDrivers = drivers.filter(
    (driver) => driver.customerId && driver.classKey && !rosterIds.has(driver.customerId),
  )

  function resetPreview() {
    setRawJson(null)
    setPreview(null)
    setPublishError('')
    setFilename('')
    setEventId('')
    setDrivers([])
    setRosterMismatch(false)
  }
  function showPreview(payload: unknown, name: string) {
    const parsed = parseGtResultJson(payload)
    if (!parsed.drivers.length) throw new Error('The race results did not contain any driver names.')
    setRawJson(payload)
    setPreview(parsed)
    setFilename(name)
    const activeAssignments = state.assignments.filter(
      (item) => item.seasonId === seasonId && item.active !== false,
    )
    const hasMismatch = parsed.drivers.some((driver) => {
      const assignment = (driver.customerId ? activeAssignments.find((item) => item.customerId === driver.customerId) : undefined) ??
        (activeAssignments.filter((item) => normalizeGtDriverName(item.driver) === normalizeGtDriverName(driver.driver)).length === 1
          ? activeAssignments.find((item) => normalizeGtDriverName(item.driver) === normalizeGtDriverName(driver.driver))
          : undefined)
      return Boolean(assignment?.car && driver.car && normalizeGtDriverName(assignment.car) !== normalizeGtDriverName(driver.car))
    })
    setRosterMismatch(hasMismatch)
    setDrivers(
      parsed.drivers.map((driver) => {
        const name = normalizeGtDriverName(driver.driver)
        const matchingAssignments = activeAssignments.filter((item) =>
          (!driver.customerId || item.customerId <= 0) && normalizeGtDriverName(item.driver) === name,
        )
        const assignment =
          (driver.customerId ? activeAssignments.find((item) => item.customerId === driver.customerId) : undefined) ??
          (matchingAssignments.length === 1 ? matchingAssignments[0] : undefined)
        return {
          ...driver,
          classKey: assignment?.classKey ?? ('' as GtClassKey),
          classPosition: 0,
          team: assignment?.team ?? '',
          car: driver.car || assignment?.car || '',
          pole: false,
          fastestLap: false,
          racePoints: 0,
          bonus: 0,
          penalty: 0,
          total: 0,
        }
      }),
    )
  }
  return (
    <Section
      title="Import Race"
      eyebrow="Race control"
      summary={`${events.filter((item) => item.status === 'completed').length} published`}
      {...control}
    >
      <p>Review the iRacing results and assign the correct event before publishing. The original JSON is retained for auditing.</p>
      <label className="json-drop" id="gt-import-json">
        Race results JSON
        <input
          type="file"
          ref={fileInput}
          accept="application/json,.json"
          disabled={pending}
          onChange={(event) => void readFile(event.currentTarget, resetPreview, showPreview)}
        />
      </label>
      {reading && <p role="status">Reading race results…</p>}
      {busy && <p role="status">Updating race data…</p>}
      <AdminNotice error={fileError || saveError} />
      {preview && (
        <div className="import-preview">
          <p>{filename}</p>
          {preview.warnings.map(warning => <p key={warning} className="admin-notice">{warning}</p>)}
          {publishError && <p className="admin-notice admin-notice--error" role="alert">{publishError}</p>}
          {rosterMismatch && <div className="admin-notice admin-notice--error" role="alert"><p>The JSON car assignments differ from the active driver roster. Public race results use active roster cars, so update those assignments before publishing.</p><ul>{drivers.filter(driver => state.assignments.some(item => item.seasonId === seasonId && item.active !== false && item.customerId === driver.customerId && item.car && driver.car && normalizeGtDriverName(item.car) !== normalizeGtDriverName(driver.car))).map(driver => <li key={driver.customerId}>{driver.driver}: roster “{state.assignments.find(item => item.seasonId === seasonId && item.active !== false && item.customerId === driver.customerId)?.car}”, JSON “{driver.car}”</li>)}</ul><button type="button" disabled={pending} onClick={() => void runSave(async () => { const assignments = drivers.flatMap(driver => { const current = state.assignments.find(item => item.seasonId === seasonId && item.active !== false && item.customerId === driver.customerId); return current && driver.customerId && current.car !== driver.car ? [{ seasonId, customerId: driver.customerId, driver: driver.driver, classKey: current.classKey, team: current.team, car: driver.car }] : [] }); if (assignments.length) { const updated = await mutateGtAdmin({ action: 'saveAssignments', assignments }); await refresh(`${assignments.length} roster car assignment${assignments.length === 1 ? '' : 's'} updated from the race JSON.`, updated); } setRosterMismatch(false) })}>Update roster cars from JSON</button></div>}
          <p>Class changes for existing roster drivers apply to this race only.</p>
          <div className="import-preview__summary">
            <strong>
              {preview.track} · {drivers.length} drivers
            </strong>
            <label>
              Scheduled event
              <select disabled={pending} value={eventId} onChange={(event) => setEventId(event.target.value)}>
                <option value="">Select event…</option>
                {events.map((item) => (
                  <option key={item.id} value={item.id}>
                    Round {item.round}: {item.track} — {item.date} ({item.format === 'endurance' ? 'Endurance' : 'Standard'})
                  </option>
                ))}
              </select>
            </label>
          </div>
          {unassigned > 0 && (
            <p className="admin-notice admin-notice--error">
              Assign a GRR class to all {unassigned} unassigned driver{unassigned === 1 ? '' : 's'}{' '}
              before publishing.
            </p>
          )}
          <div className="admin-table-wrap" role="region" aria-label="Import preview" tabIndex={0}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Overall</th>
                  <th scope="col" className="table-name-cell">Driver</th>
                  <th scope="col">ID</th>
                  <th scope="col">GRR Class</th>
                  <th scope="col">Team</th>
                  <th scope="col">Car</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((driver, index) => (
                  <tr key={driver.customerId ?? driver.driver}>
                    <td>{driver.overallPosition}</td>
                    <td className="table-name-cell">{driver.driver}</td>
                    <td>{driver.customerId ?? '—'}</td>
                    <td>
                      <select
                        aria-label={'Class for ' + driver.driver}
                        disabled={pending}
                        value={driver.classKey}
                        onChange={(event) =>
                          setDrivers(
                            drivers.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, classKey: event.target.value as GtClassKey }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">Assign class…</option>
                        {seasonClasses.map((item) => (
                          <option key={item.key} value={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={'Team for ' + driver.driver}
                        disabled={pending}
                        value={driver.team}
                        onChange={(event) =>
                          setDrivers(
                            drivers.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, team: event.target.value } : item,
                            ),
                          )
                        }
                      />
                    </td>
                    <td>{driver.car || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="admin-card__actions">
            <button
              className="button button--secondary"
              type="button"
              disabled={pending || !newDrivers.length}
              onClick={() => void runSave(async () => {
                const assignments = newDrivers.map((driver) => ({
                  seasonId,
                  customerId: driver.customerId!,
                  driver: driver.driver,
                  classKey: driver.classKey,
                  team: driver.team,
                  car: driver.car,
                }))
                const updated = await mutateGtAdmin({ action: 'saveAssignments', assignments })
                await refresh(
                  `${assignments.length} class assignment${assignments.length === 1 ? '' : 's'} saved.`, updated,
                )
              })}
            >
              Save New Drivers
            </button>
            <button
              className="button"
              type="button"
              disabled={!eventId || unassigned > 0 || rosterMismatch || pending}
              onClick={async () => {
                const target = events.find(event => event.id === eventId)
                if (target?.status === 'completed' && !confirm('Replace the published results for ' + target.track + '?')) return
                setPublishing(true)
                setPublishError('')
                try {
                  const updated = await mutateGtAdmin({
                    action: 'publishResults',
                    seasonId,
                    eventId,
                    preview,
                    drivers,
                    rawJson,
                    filename,
                  })
                  resetPreview()
                  clearFile()
                  if (viewId === eventId) closeRace()
                  setSource(null)
                  await refresh('GT race published. All class standings were recalculated.', updated)
                } catch (reason) {
                  setPublishError(reason instanceof Error ? reason.message : 'Could not publish GT race results.')
                } finally {
                  setPublishing(false)
                }
              }}
            >
              {publishing ? 'Publishing…' : 'Publish race results'}
            </button>
          </div>
        </div>
      )}
      <h3>Published races</h3>
      {!events.some(item => item.status === 'completed') && <p>No published races yet.</p>}
      {deleteError && <p className="admin-notice admin-notice--error" role="alert">{deleteError}</p>}
      {events
        .filter((item) => item.status === 'completed')
        .map((item) => (
          <p className="admin-published-race" key={item.id}>
            <strong>
              Round {item.round}: {item.track}
            </strong>{' '}
            {item.official != null && <span>{item.official ? 'Official' : 'Unofficial'}</span>}
            <button className="button button--secondary button--compact" type="button" disabled={pending} aria-expanded={viewId === item.id} onClick={event => openRace(item.id, event.currentTarget)}>
              Edit Race
            </button>{' '}
            {state.imports.find((entry) => entry.eventId === item.id) ? <button className="button button--secondary button--compact" type="button" disabled={pending} onClick={() => void runSave(async () => setSource(await loadGtImportSource(state.imports.find((entry) => entry.eventId === item.id)!, state)))}>View Original JSON</button> : null}{' '}
            <button
              className="button button--danger button--compact"
              type="button"
              disabled={Number(item.official) === 1 || pending}
              onClick={async () => {
                if (!confirm('Delete these GT race results and their current adjustment projection? All stewarding decisions and appeals will be retained and reapplied automatically when you reimport the race JSON.')) return
                setDeleteError('')
                setDeletingEventId(item.id)
                try {
                  const updated = await mutateGtAdmin({ action: 'deleteResults', eventId: item.id })
                  if (viewId === item.id) closeRace()
                  setSource(null)
                  await refresh('GT results cleared. Stewarding decisions were preserved and will be reapplied when you reimport the JSON.', updated)
                } catch (reason) {
                  setDeleteError(reason instanceof Error ? reason.message : 'Could not delete GT race results.')
                } finally {
                  setDeletingEventId('')
                }
              }}
            >
              {deletingEventId === item.id ? 'Deleting…' : Number(item.official) === 1 ? 'Reopen in Stewarding first' : 'Delete Results'}
            </button>
          </p>
        ))}
      {viewId && state.results[viewId]?.length ? (
        <RaceEditor
          key={viewId}
          event={events.find((item) => item.id === viewId)!}
          rows={state.results[viewId]}
          refresh={refresh}
          title={raceTitle}
          close={closeRace}
          classes={state.classes[seasonId] ?? seasonClasses}
        />
      ) : null}
      {source ? <ImportSourceViewer source={source} close={() => setSource(null)} /> : null}
    </Section>
  )
}

const gtAdminTools: LeagueAdminTool[] = [
  { path: 'sporting-code', eyebrow: 'Published rules', title: 'Sporting Code', description: 'Edit, preview, publish, and restore the GT sporting code.' },
  { path: 'seasons', eyebrow: 'Season control', title: 'Seasons', description: 'Create seasons, choose the active season, and manage race timing.' },
  { path: 'classes', eyebrow: 'Competition', title: 'Class Settings', description: 'Manage class names, identification colors, and display order.' },
  { path: 'assignments', eyebrow: 'Driver roster', title: 'Driver Assignments', description: 'Assign drivers to classes, teams, and cars.' },
  { path: 'teams', eyebrow: 'Team roster', title: 'Teams', description: 'Create teams and manage their class, car, and membership.' },
  { path: 'points', eyebrow: 'Scoring', title: 'Points', description: 'Configure standard and endurance race points and bonuses.' },
  { path: 'schedule', eyebrow: 'Calendar', title: 'Schedule', description: 'Create, reorder, update, and remove scheduled events.' },
  { path: 'results', eyebrow: 'Race control', title: 'Race Results', description: 'Import iRacing results, review classes, penalties, and scoring.' },
  { path: 'stewarding', eyebrow: 'Race control', title: 'GT Stewarding', description: 'Review decisions, penalties and official race classifications.' },
  { path: 'discord-announcements', eyebrow: 'Discord', title: 'Discord Announcements', description: 'Post official results and standings, and review delivery history.' },
]

export function GtAdminPage() {
  const { tool } = useParams<{ tool?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<GtAdminState | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const refresh = async (message = '', savedState?: GtAdminState) => {
    try {
      setState(savedState?.seasons ? prepareGtAdminState(savedState) : await loadGtAdmin())
      setNotice(message)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load GT administration.')
    }
  }
  useEffect(() => {
    let active = true
    loadGtAdmin()
      .then((next) => {
        if (active) setState(next)
      })
      .catch((reason: unknown) => {
        if (active)
          setError(reason instanceof Error ? reason.message : 'Could not load GT administration.')
      })
    return () => {
      active = false
    }
  }, [])
  const selectedSeason = useMemo(
    () => state?.seasons.find((item) => item.id === searchParams.get('season')) ?? state?.seasons.find((item) => item.status === 'active') ?? state?.seasons[0],
    [state, searchParams],
  )
  if (tool && !gtAdminTools.some((item) => item.path === tool)) return <Navigate to="/admin/gt" replace />
  if (!state) return <AdminLoadState league="GT" error={error} retry={() => { setError(''); void refresh() }} />
  return (
    <section className="admin-dashboard">
      <div className="container">
        <div className="admin-page-heading">
          <div>
            <p className="eyebrow">Grassroots Racing Administration</p>
            <h1>Manage GT League</h1>
          </div>
          <Link className="button button--secondary" to="/admin">
            Dashboard
          </Link>
        </div>
        {state.seasons.length && tool !== 'discord-announcements' ? <div className="admin-season-context">
          <div><span>GT League</span><strong>{selectedSeason?.name}</strong>{selectedSeason ? <em>{selectedSeason.status}</em> : null}</div>
          <label>Season<select value={selectedSeason?.id ?? ''} onChange={(event) => setSearchParams({ season: event.target.value })}>{state.seasons.map((season) => <option key={season.id} value={season.id}>{season.name} ({season.status})</option>)}</select></label>
        </div> : null}
        {!tool ? <p className="admin-dashboard__intro">Choose a tool to manage this league.</p> : null}
        <LeagueAdminNav basePath="/admin/gt" leagueName="GT League" tools={gtAdminTools} activeTool={tool} />
        <AdminNotice error={error} saved={notice} />
        {!tool && selectedSeason ? <section className="admin-card admin-card--standalone"><header className="admin-card__standalone-heading"><small>Season overview</small><h2>{selectedSeason.name}</h2></header><div className="admin-season-metrics">
          <div><strong>{state.assignments.filter((item) => item.seasonId === selectedSeason.id && item.active !== false).length}</strong><span>Drivers</span></div>
          <div><strong>{state.teams.filter((item) => item.seasonId === selectedSeason.id).length}</strong><span>Teams</span></div>
          <div><strong>{state.schedule.filter((event) => event.seasonId === selectedSeason.id).length}</strong><span>Scheduled races</span></div>
          <div><strong>{state.schedule.filter((event) => event.seasonId === selectedSeason.id && event.status === 'completed').length}</strong><span>Completed races</span></div>
        </div></section> : null}
        {tool === 'sporting-code' ? <SportingCodeAdmin league="gt" /> : null}
        {tool === 'seasons' ? <SeasonEditor key={selectedSeason?.id} state={state} seasonId={selectedSeason?.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'classes' ? <ClassSettings key={selectedSeason.id} state={state} season={selectedSeason} refresh={refresh} /> : null}
        {selectedSeason && tool === 'assignments' ? <AssignmentsEditor key={`assignments-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'teams' ? <TeamsEditor key={`teams-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'points' ? <PointsEditor key={`points-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'schedule' ? <ScheduleEditor key={`schedule-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'results' ? <Importer key={`results-${selectedSeason.id}`} state={state} seasonId={selectedSeason.id} refresh={refresh} standalone /> : null}
        {selectedSeason && tool === 'stewarding' ? <GtStewarding key={selectedSeason.id} seasonId={selectedSeason.id} /> : null}
        {tool === 'discord-announcements' ? <GtDiscordAnnouncements state={state} /> : null}
        {tool && tool !== 'seasons' && tool !== 'sporting-code' && tool !== 'discord-announcements' && !selectedSeason ? <p className="admin-notice">Create a season in <Link to="/admin/gt/seasons">Seasons</Link> before using this tool.</p> : null}
      </div>
    </section>
  )
}
