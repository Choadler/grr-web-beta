import { useEffect, useRef, useState } from 'react'
import { AdminLoadState, AdminNotice } from '../components/admin/AdminSection'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { LeagueStatusSwitch } from '../components/admin/LeagueStatusSwitch'
import { LeagueAdminNav, type LeagueAdminTool } from '../components/admin/LeagueAdminNav'
import { loadGrRxRallyAdmin, mutateGrRxRallyAdmin } from '../services/grrxRally'
import type {
  GrRxAdminState,
  GrRxAdvancementRule,
  GrRxEvent,
  GrRxFormatSession,
  GrRxRaceFormat,
  GrRxRaceType,
  GrRxRosterEntry,
  GrRxScoringConfig,
  GrRxScoringTable,
  GrRxSessionResult,
} from '../types/grrxRally'

const newId = () => crypto.randomUUID()
const formatTools: LeagueAdminTool[] = [
  { path: 'rules', eyebrow: 'Competition rules', title: 'Sporting Code', description: 'Publish the official Rally rules and procedures.' },
  { path: 'seasons', eyebrow: 'Season control', title: 'Seasons', description: 'Create seasons, preserve history, and select a current season.' },
  { path: 'roster', eyebrow: 'Driver list', title: 'Roster', description: 'Maintain the independent GRRx Rally roster and shared driver IDs.' },
  { path: 'formats', eyebrow: 'Race structure', title: 'Race Formats', description: 'Build and reuse session structures and advancement rules.' },
  { path: 'scoring', eyebrow: 'Points', title: 'Scoring', description: 'Edit championship tables, bonuses, and event calculation strategy.' },
  { path: 'schedule', eyebrow: 'Calendar', title: 'Schedule', description: 'Create events and apply format and scoring snapshots.' },
  { path: 'results', eyebrow: 'Race control', title: 'Results', description: 'Assign grids, enter session results, calculate advancement, and review points.' },
]

type Save = (body: Record<string, unknown>, message: string) => Promise<boolean>

function emptyStandardFormat(raceType: GrRxRaceType = 'standard'): GrRxRaceFormat {
  return {
    raceType,
    sessions: raceType === 'standard'
      ? [{ key: 'race', name: 'Race', role: 'feature', order: 1, maxGridSize: 40, scoringMode: 'championship', primaryEvent: true }]
      : [],
    advancementRules: [],
  }
}

function SeasonEditor({ state, save, busy }: { state: GrRxAdminState; save: Save; busy: boolean }) {
  const current = state.season
  const [name, setName] = useState(current?.name ?? '')
  const [year, setYear] = useState(current?.year ?? String(new Date().getFullYear()))
  const [startDate, setStartDate] = useState(current?.startDate ?? '')
  const [endDate, setEndDate] = useState(current?.endDate ?? '')
  const [status, setStatus] = useState<'draft' | 'active' | 'archived'>(current?.status ?? 'draft')
  const [isComplete, setIsComplete] = useState(Boolean(current?.isComplete))
  const [defaultFormatTemplateId, setDefaultFormatTemplateId] = useState(current?.defaultFormatTemplateId ?? '')
  const [defaultScoringTemplateId, setDefaultScoringTemplateId] = useState(current?.defaultScoringTemplateId ?? '')
  const [copyRosterFrom, setCopyRosterFrom] = useState('')
  const [newSeason, setNewSeason] = useState(!current)
  const [editingSeasonId, setEditingSeasonId] = useState(current?.id ?? '')
  const reversedDates = Boolean(startDate && endDate && startDate > endDate)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (reversedDates) return
    const id = editingSeasonId || newId()
    if (!editingSeasonId) setEditingSeasonId(id)
    const otherActive = state.seasons.find(row => row.status === 'active' && row.id !== id)
    if (status === 'active' && otherActive && !window.confirm('Making this season active will archive ' + otherActive.name + '. Continue?')) return
    const saved = await save({ action: 'saveSeason', season: { id, name, year, startDate, endDate, status, isComplete, defaultFormatTemplateId, defaultScoringTemplateId }, copyRosterFrom: newSeason ? copyRosterFrom : undefined }, newSeason ? 'Season created.' : 'Season saved.')
    if (saved) { setEditingSeasonId(id); setNewSeason(false) }
  }
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>Season configuration</small><h2>{newSeason ? 'Create a season' : state.seasons.find(row => row.id === editingSeasonId)?.name ?? name}</h2></header>
    <div className="admin-card__content">
      {!newSeason && <button className="button button--secondary" type="button" onClick={() => { setEditingSeasonId(''); setCopyRosterFrom(''); setName(''); setYear(String(new Date().getFullYear())); setStartDate(''); setEndDate(''); setStatus('draft'); setIsComplete(false); setDefaultFormatTemplateId(''); setDefaultScoringTemplateId(''); setNewSeason(true) }}>New season</button>}
      <form className="grrx-form-grid" onSubmit={submit}>
        <label>Season name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="GRRx Rally Season 1" /></label>
        <label>Year or identifier<input maxLength={30} value={year} onChange={(event) => setYear(event.target.value)} placeholder="2027" /></label>
        <label>Start date<input type="date" pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" placeholder="YYYY-MM-DD" max={endDate || undefined} value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
        <label>End date<input type="date" pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" placeholder="YYYY-MM-DD" min={startDate || undefined} aria-invalid={reversedDates} aria-describedby={reversedDates ? 'rally-date-error' : undefined} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
        {reversedDates && <p role="alert" className="admin-notice admin-notice--error grrx-form-wide" id="rally-date-error">End date must be on or after the start date.</p>}
        <label>Season status<select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
        <label>Default race format<select value={defaultFormatTemplateId} onChange={(event) => setDefaultFormatTemplateId(event.target.value)}><option value="">No season default</option>{state.formatTemplates.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Default scoring configuration<select value={defaultScoringTemplateId} onChange={(event) => setDefaultScoringTemplateId(event.target.value)}><option value="">No season default</option>{state.scoringTemplates.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {newSeason && state.seasons.length > 0 && <label>Carry over roster<select value={copyRosterFrom} onChange={(event) => setCopyRosterFrom(event.target.value)}><option value="">Start with an empty roster</option>{state.seasons.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}</select></label>}
        <label className="grrx-check-label"><input type="checkbox" checked={isComplete} onChange={(event) => setIsComplete(event.target.checked)} /> Season complete</label>
        <div className="grrx-form-actions"><button className="button" type="submit" disabled={busy || reversedDates || !name.trim()}>{busy ? 'Saving…' : newSeason ? 'Create season' : 'Save season'}</button></div>
      </form>
      <div className="grrx-list-heading"><h3>Season history</h3><span>{state.seasons.length} seasons</span></div>
        <div className="grrx-record-list">{state.seasons.map((season) => <div key={season.id}><strong>{season.name}</strong><span>{season.year || 'Year not set'} · {season.status}{Number(season.isComplete) ? ' · Complete' : ''}</span><button type="button" className="button button--compact button--secondary" aria-label={'Edit ' + season.name} onClick={() => { setEditingSeasonId(season.id); setName(season.name); setYear(season.year ?? ''); setStartDate(season.startDate ?? ''); setEndDate(season.endDate ?? ''); setStatus(season.status); setIsComplete(Boolean(season.isComplete)); setDefaultFormatTemplateId(season.defaultFormatTemplateId ?? ''); setDefaultScoringTemplateId(season.defaultScoringTemplateId ?? ''); setNewSeason(false) }}>Edit</button></div>)}</div>
    </div>
  </section>
}

function RosterEditor({ state, save, busy }: { state: GrRxAdminState; save: Save; busy: boolean }) {
  const [driverName, setDriverName] = useState('')
  const [customerId, setCustomerId] = useState('')
  if (!state.season) return <p className="admin-notice">Create a season before adding GRRx Rally roster entries.</p>
  const season = state.season
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const saved = await save({ action: 'saveRosterEntry', entry: { seasonId: season.id, driverName, customerId: customerId || null } }, 'Driver added to the Rally roster.')
    if (saved) { setDriverName(''); setCustomerId('') }
  }
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>{season.name}</small><h2>GRRx Rally Roster</h2></header>
    <div className="admin-card__content">
      <p>Rally roster entries stay separate from other league rosters. Add an iRacing customer ID to connect this record to existing GRR driver history and account claims.</p>
      <form className="grrx-form-grid" onSubmit={submit}>
        <label>Driver name<input required maxLength={100} value={driverName} onChange={(event) => setDriverName(event.target.value)} /></label>
        <label>iRacing customer ID <small>(optional)</small><input inputMode="numeric" pattern="[0-9]*" value={customerId} onChange={(event) => setCustomerId(event.target.value)} /></label>
        <div className="grrx-form-actions"><button className="button" type="submit" disabled={busy || !driverName.trim()}>{busy ? 'Saving…' : 'Add driver'}</button></div>
      </form>
      {!state.roster.length ? <p className="grrx-empty-inline">No drivers are on this season roster yet.</p> : <div className="grrx-record-list">{state.roster.map((driver) => <RosterRow key={driver.id} driver={driver} save={save} busy={busy} />)}</div>}
    </div>
  </section>
}

function RosterRow({ driver, save, busy }: { driver: GrRxRosterEntry; save: Save; busy: boolean }) {
  return <div><strong>{driver.driverName}</strong><span>{driver.customerId ? `iRacing ID ${driver.customerId}` : 'No shared iRacing ID'} · {driver.active ? 'Active' : 'Inactive'}</span>
    <button type="button" className="button button--compact button--secondary" disabled={busy} onClick={() => void save({ action: 'saveRosterEntry', entry: { ...driver, active: !driver.active } }, `Roster entry ${driver.active ? 'deactivated' : 'reactivated'}.`)}>{driver.active ? 'Deactivate' : 'Reactivate'}</button>
  </div>
}

function SportingCodeEditor({ state, save, busy }: { state: GrRxAdminState; save: Save; busy: boolean }) {
  const [content, setContent] = useState(state.sportingCode)
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>Official league content</small><h2>GRRx Rally Sporting Code</h2></header>
    <div className="admin-card__content"><p>Enter only rules approved for GRRx Rally. Use a blank line to separate paragraphs. Publishing replaces the current public text.</p>
      <form className="grrx-form-grid" onSubmit={(event) => { event.preventDefault(); if (window.confirm('Publish this Sporting Code to the public Rally page?')) void save({ action: 'saveSportingCode', content }, 'Sporting Code saved.') }}>
        <label className="grrx-form-wide">Sporting Code<textarea rows={18} maxLength={50000} value={content} onChange={(event) => setContent(event.target.value)} placeholder="Add approved GRRx Rally rules and procedures." /></label>
        <div className="grrx-form-actions"><button className="button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Publish Sporting Code'}</button></div>
      </form>
    </div>
  </section>
}

function defaultSession(role: GrRxFormatSession['role'], order: number): GrRxFormatSession {
  const stem = role === 'lcq' ? 'lcq' : role
  return { key: `${stem}-${newId().slice(0, 6)}`, name: role === 'custom' ? 'Custom Session' : role === 'lcq' ? 'LCQ' : `${role[0].toUpperCase()}${role.slice(1)} ${order}`,
    role, order, maxGridSize: 20, scoringMode: role === 'practice' ? 'none' : role === 'qualifying' ? 'none' : role === 'heat' ? 'progression' : 'championship' }
}

function SessionBuilder({ template, save, busy, selectTemplate }: { template?: GrRxAdminState['formatTemplates'][number]; selectTemplate: (value: string) => void; save: Save; busy: boolean }) {
  const [templateId, setTemplateId] = useState(() => template?.id ?? newId())
  const [name, setName] = useState(template?.name ?? '')
  const [raceType, setRaceType] = useState<GrRxRaceType>(template?.raceType ?? 'heat')
  const [archived, setArchived] = useState(Boolean(template?.archived))
  const [format, setFormat] = useState<GrRxRaceFormat>(template?.config ?? emptyStandardFormat('heat'))
  const [newTemplate, setNewTemplate] = useState(!template)
  const updateSession = (key: string, changes: Partial<GrRxFormatSession>) => setFormat((current) => ({ ...current, sessions: current.sessions.map((session) => session.key === key ? { ...session, ...changes } : session) }))
  const addSession = (role: GrRxFormatSession['role']) => setFormat((current) => ({ ...current, sessions: [...current.sessions, { ...defaultSession(role, current.sessions.filter((session) => session.role === role).length + 1), order: current.sessions.length + 1 }] }))
  const moveSession = (index: number, amount: number) => setFormat((current) => {
    const next = [...current.sessions]
    const destination = index + amount
    if (destination < 0 || destination >= next.length) return current
    ;[next[index], next[destination]] = [next[destination], next[index]]
    return { ...current, sessions: next.map((session, order) => ({ ...session, order: order + 1 })) }
  })
  const addRule = () => {
    const source = format.sessions[0]
    const destination = format.sessions[1]
    if (!source || !destination) return
    const rule: GrRxAdvancementRule = { id: `advance-${newId().slice(0, 8)}`, sourceSessionKeys: [source.key], destinationSessionKey: destination.key,
      criteria: 'finish-position', maxAdvancing: 4, perSourceLimit: undefined, priority: format.advancementRules.length + 1, gridMethod: 'source-finish' }
    setFormat((current) => ({ ...current, advancementRules: [...current.advancementRules, rule] }))
  }
  const updateRule = (id: string, changes: Partial<GrRxAdvancementRule>) => setFormat((current) => ({ ...current, advancementRules: current.advancementRules.map((rule) => rule.id === id ? { ...rule, ...changes } : rule) }))
  const removeRule = (id: string) => setFormat((current) => ({ ...current, advancementRules: current.advancementRules.filter((rule) => rule.id !== id) }))
  const saveTemplate = async (event: React.FormEvent) => {
    event.preventDefault()
    const id = templateId
    const saved = await save({ action: 'saveFormatTemplate', template: { id, name, raceType, archived, config: { ...format, raceType } } }, 'Race format template saved. Events keep their own format snapshots.')
    if (saved) { selectTemplate(id); setNewTemplate(false) }
  }
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>Reusable event structure</small><h2>{newTemplate ? 'Race Format Builder' : name || 'Race Format Builder'}</h2></header>
    <div className="admin-card__content">
      {template && !newTemplate && <div className="grrx-builder-toolbar"><button type="button" className="button button--secondary" onClick={() => { setNewTemplate(true); setTemplateId(newId()); setRaceType(template.raceType ?? template.config.raceType); setName(`${template.name} Copy`); setFormat(structuredClone(template.config)); setArchived(false) }}>Duplicate template</button><button type="button" className="button button--secondary" onClick={() => { setNewTemplate(true); setTemplateId(newId()); setRaceType('heat'); setName(''); setFormat(emptyStandardFormat('heat')); setArchived(false) }}>New template</button></div>}
      <form onSubmit={saveTemplate}>
        <div className="grrx-form-grid">
          <label>Template name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Race type<select value={raceType} onChange={(event) => { const next = event.target.value as GrRxRaceType; setRaceType(next); setFormat((current) => ({ ...current, raceType: next })) }}><option value="standard">Standard Race</option><option value="heat">Heat Racing</option></select></label>
          <label className="grrx-check-label"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} /> Archive this template</label>
        </div>
        <div className="grrx-flow-preview" aria-label="Race format preview"><span>Session order</span><strong>{format.sessions.map((session) => session.name).join(' → ') || 'Add sessions to preview the event structure'}</strong><small>{format.sessions.length} {format.sessions.length === 1 ? 'session' : 'sessions'} · {format.advancementRules.length} {format.advancementRules.length === 1 ? 'advancement rule' : 'advancement rules'}</small>{format.advancementRules.map((rule) => <small key={rule.id}>{format.sessions.filter((session) => rule.sourceSessionKeys.includes(session.key)).map((session) => session.name).join(', ') || 'Manual selection'} → {format.sessions.find((session) => session.key === rule.destinationSessionKey)?.name ?? 'Unknown session'} · {rule.criteria.replaceAll('-', ' ')}{rule.maxAdvancing ? ` · up to ${rule.maxAdvancing}` : ''}</small>)}</div>
        <div className="grrx-session-builder">
          <div className="grrx-list-heading"><div><h3>Sessions</h3><p>Custom names and roles let each event use its own structure.</p></div>
            <label>Add session<select value="" onChange={(event) => { if (event.target.value) addSession(event.target.value as GrRxFormatSession['role']) }}><option value="">Choose role…</option>{['practice','qualifying','heat','semifinal','lcq','consolation','feature','custom'].map((role) => <option key={role} value={role}>{role === 'lcq' ? 'LCQ' : role[0].toUpperCase() + role.slice(1)}</option>)}</select></label>
          </div>
          {format.sessions.map((session, index) => <article className="grrx-session-editor" key={session.key}>
            <div className="grrx-session-editor__top"><span>Session {index + 1}</span><div><button type="button" aria-label={`Move ${session.name} up`} disabled={index === 0} onClick={() => moveSession(index, -1)}>↑</button><button type="button" aria-label={`Move ${session.name} down`} disabled={index === format.sessions.length - 1} onClick={() => moveSession(index, 1)}>↓</button><button type="button" aria-label={`Duplicate ${session.name}`} onClick={() => setFormat((current) => ({ ...current, sessions: [...current.sessions, { ...session, key: `${session.key}-copy-${newId().slice(0, 5)}`, name: `${session.name} Copy`, order: current.sessions.length + 1 }] }))}>Duplicate</button><button type="button" aria-label={`Remove ${session.name}`} disabled={format.sessions.length < 2} onClick={() => window.confirm('Remove this session and its related advancement rules from the draft?') && setFormat((current) => ({ ...current, sessions: current.sessions.filter((row) => row.key !== session.key).map((row, i) => ({ ...row, order: i + 1 })), advancementRules: current.advancementRules.filter((rule) => rule.destinationSessionKey !== session.key && !rule.sourceSessionKeys.includes(session.key)) }))}>Remove</button></div></div>
            <div className="grrx-session-editor__fields"><label>Display name<input required value={session.name} onChange={(event) => updateSession(session.key, { name: event.target.value })} maxLength={80} /></label>
              <label>Role<select value={session.role} onChange={(event) => updateSession(session.key, { role: event.target.value as GrRxFormatSession['role'] })}>{['practice','qualifying','heat','semifinal','lcq','consolation','feature','custom'].map((role) => <option value={role} key={role}>{role === 'lcq' ? 'LCQ' : role[0].toUpperCase() + role.slice(1)}</option>)}</select></label>
              <label>Maximum grid<input type="number" min="1" max="128" value={session.maxGridSize} onChange={(event) => updateSession(session.key, { maxGridSize: Number(event.target.value) })} /></label>
              <label>Laps <small>(optional)</small><input type="number" min="0" value={session.laps ?? ''} onChange={(event) => updateSession(session.key, { laps: event.target.value ? Number(event.target.value) : null })} /></label>
              <label>Duration in minutes <small>(optional)</small><input type="number" min="0" step="0.5" value={session.durationMinutes ?? ''} onChange={(event) => updateSession(session.key, { durationMinutes: event.target.value ? Number(event.target.value) : null })} /></label>
              <label>Points role<select value={session.scoringMode} onChange={(event) => updateSession(session.key, { scoringMode: event.target.value as GrRxFormatSession['scoringMode'] })}><option value="none">No points</option><option value="progression">Progression only</option><option value="championship">Championship only</option><option value="both">Progression and championship</option></select></label>
              <label className="grrx-check-label"><input type="checkbox" checked={Boolean(session.primaryEvent)} onChange={(event) => updateSession(session.key, { primaryEvent: event.target.checked })} /> Primary event result</label>
              <label className="grrx-check-label"><input type="checkbox" checked={Boolean(session.scoringOverride?.table)} onChange={(event) => updateSession(session.key, { scoringOverride: event.target.checked ? { table: session.scoringOverride?.table ?? { positions: Array.from({ length: 5 }, (_, position) => ({ position: position + 1, points: 0 })), defaultPoints: 0, statuses: {} } } : undefined })} /> Use a session scoring override</label>
            </div>
            {session.scoringOverride?.table && <div className="grrx-session-override"><div className="grrx-list-heading"><div><h4>{session.name} scoring override</h4><p>This table replaces the role table for this session.</p></div><button className="button button--compact button--secondary" type="button" onClick={() => updateSession(session.key, { scoringOverride: { table: { ...session.scoringOverride!.table!, positions: [...session.scoringOverride!.table!.positions, { position: Math.max(0, ...session.scoringOverride!.table!.positions.map((row) => row.position)) + 1, points: 0 }] } } })}>Add position</button></div>
              <div className="grrx-session-override__rows">{session.scoringOverride!.table!.positions.map((row, rowIndex) => <div key={rowIndex}><label>Position<input type="number" min="1" value={row.position} onChange={(event) => updateSession(session.key, { scoringOverride: { table: { ...session.scoringOverride!.table!, positions: session.scoringOverride!.table!.positions.map((item, index) => index === rowIndex ? { ...item, position: Number(event.target.value) } : item) } } })} /></label><label>Points<input type="number" step="0.5" value={row.points} onChange={(event) => updateSession(session.key, { scoringOverride: { table: { ...session.scoringOverride!.table!, positions: session.scoringOverride!.table!.positions.map((item, index) => index === rowIndex ? { ...item, points: Number(event.target.value) } : item) } } })} /></label><button className="button button--compact button--secondary" type="button" disabled={session.scoringOverride!.table!.positions.length < 2} onClick={() => updateSession(session.key, { scoringOverride: { table: { ...session.scoringOverride!.table!, positions: session.scoringOverride!.table!.positions.filter((_, index) => index !== rowIndex) } } })}>Remove</button></div>)}</div>
              <label>Default points<input type="number" step="0.5" value={session.scoringOverride!.table!.defaultPoints} onChange={(event) => updateSession(session.key, { scoringOverride: { table: { ...session.scoringOverride!.table!, defaultPoints: Number(event.target.value) } } })} /></label>
            </div>}
          </article>)}
          {!format.sessions.length && <p className="grrx-empty-inline">Add the sessions that make up this format.</p>}
        </div>
        {raceType === 'heat' && <section className="grrx-advancement-builder"><div className="grrx-list-heading"><div><h3>Advancement rules</h3><p>Rules are evaluated in priority order. Duplicate transfers are reported and kept once.</p></div><button className="button button--secondary" type="button" disabled={format.sessions.length < 2} onClick={addRule}>Add rule</button></div>
          {format.advancementRules.map((rule) => <article className="grrx-rule-editor" key={rule.id}>
            <label>Source sessions<select required multiple value={rule.sourceSessionKeys} onChange={(event) => updateRule(rule.id, { sourceSessionKeys: [...event.target.selectedOptions].map((option) => option.value) })}>{format.sessions.filter((session) => session.key !== rule.destinationSessionKey).map((session) => <option key={session.key} value={session.key}>{session.name}</option>)}</select><small>Use Ctrl or Command to select more than one session.</small></label>
            <label>Destination<select value={rule.destinationSessionKey} onChange={(event) => updateRule(rule.id, { destinationSessionKey: event.target.value })}>{format.sessions.filter((session) => !rule.sourceSessionKeys.includes(session.key)).map((session) => <option value={session.key} key={session.key}>{session.name}</option>)}</select></label>
            <label>Advancement criteria<select value={rule.criteria} onChange={(event) => updateRule(rule.id, { criteria: event.target.value as GrRxAdvancementRule['criteria'] })}><option value="finish-position">Finishing positions</option><option value="cumulative-points">Cumulative progression points</option><option value="qualifying-position">Qualifying position</option><option value="combined-results">Combined session results</option><option value="manual">Manual selections</option></select></label>
            <label>Tiebreaker<select value={rule.tiebreaker ?? 'finish-position'} onChange={(event) => updateRule(rule.id, { tiebreaker: event.target.value as GrRxAdvancementRule['tiebreaker'] })}><option value="finish-position">Finish position</option><option value="progression-points">Progression points</option><option value="qualifying-position">Qualifying position</option><option value="driver-name">Driver name</option></select></label>
            <label>Maximum drivers<input type="number" min="1" value={rule.maxAdvancing ?? ''} onChange={(event) => updateRule(rule.id, { maxAdvancing: event.target.value ? Number(event.target.value) : undefined })} /></label>
            <label>Per source session<input type="number" min="1" value={rule.perSourceLimit ?? ''} onChange={(event) => updateRule(rule.id, { perSourceLimit: event.target.value ? Number(event.target.value) : undefined })} /></label>
            <label>Eligible finish positions <small>(comma separated, optional)</small><input pattern="[1-9][0-9]*(, *[1-9][0-9]*)*" defaultValue={rule.eligiblePositions?.join(', ') ?? ''} onChange={(event) => updateRule(rule.id, { eligiblePositions: event.target.value.trim() ? event.target.value.split(',').map((value) => Number(value.trim())).filter((value) => Number.isInteger(value) && value > 0) : undefined })} placeholder="1, 2" /></label>
            <label>Grid order<select value={rule.gridMethod ?? 'source-finish'} onChange={(event) => updateRule(rule.id, { gridMethod: event.target.value as GrRxAdvancementRule['gridMethod'] })}>{['source-finish','cumulative-points','qualifying','reverse','alternating','random','manual'].map((method) => <option value={method} key={method}>{method.replaceAll('-', ' ')}</option>)}</select></label>
            <label>Priority<input type="number" min="0" value={rule.priority ?? 0} onChange={(event) => updateRule(rule.id, { priority: Number(event.target.value) })} /></label>
            <button className="button button--compact button--secondary" type="button" onClick={() => removeRule(rule.id)}>Remove rule</button>
          </article>)}
        </section>}
        <div className="grrx-form-actions"><button className="button" type="submit" disabled={busy || !name.trim() || !format.sessions.length}>{busy ? 'Saving…' : 'Save race format template'}</button></div>
      </form>
    </div>
  </section>
}

function FormatTemplatesPage({ state, save, busy }: { state: GrRxAdminState; save: Save; busy: boolean }) {
  const [selectedId, setSelectedId] = useState(state.formatTemplates.find((item) => !item.archived)?.id ?? '')
  const selected = state.formatTemplates.find((item) => item.id === selectedId)
  return <><div className="grrx-template-picker"><label>Choose a race format<select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}><option value="">New template</option>{state.formatTemplates.map((item) => <option key={item.id} value={item.id}>{item.name}{item.archived ? ' · Archived' : ''}</option>)}</select></label></div><SessionBuilder key={selected?.id ?? 'new'} template={selected} selectTemplate={setSelectedId} save={save} busy={busy} /></>
}

const emptyTable = (): GrRxScoringTable => ({ positions: [{ position: 1, points: 0 }], defaultPoints: 0, statuses: { dns: { mode: 'none', points: 0 }, dnf: { mode: 'none', points: 0 }, dq: { mode: 'none', points: 0 }, dnq: { mode: 'none', points: 0 }, withdrawn: { mode: 'none', points: 0 }, eliminated: { mode: 'none', points: 0 } } })

function ScoringEditor({ state, save, busy }: { state: GrRxAdminState; save: Save; busy: boolean }) {
  const [selectedId, setSelectedId] = useState(state.scoringTemplates.find((item) => !item.archived)?.id ?? '')
  const selected = state.scoringTemplates.find((item) => item.id === selectedId)
  const [name, setName] = useState(selected?.name ?? '')
  const [config, setConfig] = useState<GrRxScoringConfig>(selected?.config ?? { eventStrategy: 'cumulative', tables: { default: emptyTable() }, bonuses: [] })
  const [role, setRole] = useState('feature')
  const [archived, setArchived] = useState(Boolean(selected?.archived))
  const [newTemplate, setNewTemplate] = useState(!selected)
  const [draftId, setDraftId] = useState(newId)
  const table = config.tables[role] ?? emptyTable()
  const updateTable = (next: GrRxScoringTable) => setConfig((current) => ({ ...current, tables: { ...current.tables, [role]: next } }))
  const addPosition = () => updateTable({ ...table, positions: [...table.positions, { position: Math.max(0, ...table.positions.map((row) => row.position)) + 1, points: 0 }] })
  const updatePosition = (index: number, changes: Partial<GrRxScoringTable['positions'][number]>) => updateTable({ ...table, positions: table.positions.map((row, rowIndex) => rowIndex === index ? { ...row, ...changes } : row) })
  const saveTemplate = async (event: React.FormEvent) => {
    event.preventDefault()
    const id = newTemplate ? draftId : selectedId
    const saved = await save({ action: 'saveScoringTemplate', template: { id, name, config, archived } }, 'Scoring template saved. Existing events retain their scoring snapshots.')
    if (saved) { setSelectedId(id); setNewTemplate(false); setDraftId(newId()) }
  }
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>Reusable points configuration</small><h2>Scoring Table Editor</h2></header>
    <div className="admin-card__content">
      <div className="grrx-template-picker"><label>Saved scoring template<select value={selectedId} onChange={(event) => { const next = state.scoringTemplates.find((item) => item.id === event.target.value); setSelectedId(next?.id ?? ''); setName(next?.name ?? ''); setConfig(next?.config ?? { eventStrategy: 'cumulative', tables: { default: emptyTable() }, bonuses: [] }); setArchived(Boolean(next?.archived)); setNewTemplate(!next) }}><option value="">New scoring template</option>{state.scoringTemplates.map((item) => <option key={item.id} value={item.id}>{item.name}{item.archived ? ' · Archived' : ''}</option>)}</select></label><div className="grrx-builder-toolbar"><button type="button" className="button button--secondary" onClick={() => { setSelectedId(''); setName(''); setConfig({ eventStrategy: 'cumulative', tables: { default: emptyTable() }, bonuses: [] }); setArchived(false); setNewTemplate(true) }}>New scoring template</button>{selected && <button type="button" className="button button--secondary" onClick={() => { setSelectedId(''); setName(`${selected.name} Copy`); setConfig(structuredClone(selected.config)); setArchived(false); setNewTemplate(true) }}>Duplicate scoring template</button>}</div></div>
      <form onSubmit={saveTemplate}>
        <div className="grrx-form-grid">
          <label>Scoring configuration name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Event points strategy<select value={config.eventStrategy} onChange={(event) => setConfig((current) => ({ ...current, eventStrategy: event.target.value as GrRxScoringConfig['eventStrategy'] }))}><option value="cumulative">Cumulative scoring sessions</option><option value="feature-only">Primary feature sessions only</option><option value="best-session">Best eligible session</option><option value="selected-sessions">Selected sessions</option></select></label>
          <label className="grrx-form-wide">Championship tiebreakers<select multiple value={config.tiebreakers ?? ['featureWins','podiums','heatWins','poles','fastestLaps']} onChange={(event) => setConfig((current) => ({ ...current, tiebreakers: [...event.target.selectedOptions].map((option) => option.value) }))}><option value="featureWins">Feature wins</option><option value="podiums">Feature podiums</option><option value="heatWins">Heat wins</option><option value="poles">Poles</option><option value="fastestLaps">Fastest laps</option><option value="eventsEntered">Events entered</option></select><small>Higher totals break equal championship points in the listed order.</small></label>
          <label className="grrx-check-label"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} /> Archive this template</label>
        </div>
        <section className="grrx-scoring-table-editor"><div className="grrx-list-heading"><div><h3>Position table</h3><p>Points outside the listed positions use the default value.</p></div><label>Session role<select value={role} onChange={(event) => setRole(event.target.value)}>{['default','qualifying','heat','semifinal','lcq','consolation','feature','custom'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label></div>
          <div className="grrx-points-list"><div className="grrx-points-list__head"><span>Finishing position</span><span>Championship or progression points</span><span /></div>{table.positions.map((row, index) => <div className="grrx-points-row" key={`${role}-${index}`}><label><span className="sr-only">Position</span><input type="number" min="1" value={row.position} onChange={(event) => updatePosition(index, { position: Number(event.target.value) })} /></label><label><span className="sr-only">Points</span><input type="number" step="0.5" value={row.points} onChange={(event) => updatePosition(index, { points: Number(event.target.value) })} /></label><button className="button button--compact button--secondary" type="button" disabled={table.positions.length < 2} onClick={() => updateTable({ ...table, positions: table.positions.filter((_, rowIndex) => rowIndex !== index) })}>Remove</button></div>)}
            <div className="grrx-points-row"><strong>Outside table</strong><label><span className="sr-only">Default points</span><input type="number" step="0.5" value={table.defaultPoints} onChange={(event) => updateTable({ ...table, defaultPoints: Number(event.target.value) })} /></label><span>Default points</span></div>
          </div><button type="button" className="button button--secondary" onClick={addPosition}>Add position</button>
          <div className="grrx-status-points"><h4>Non-finish results</h4>{['dns','dnf','dq','dnq','withdrawn','eliminated'].map((status) => <label key={status}>{status.toUpperCase()}<select value={table.statuses?.[status]?.mode ?? 'none'} onChange={(event) => updateTable({ ...table, statuses: { ...table.statuses, [status]: { mode: event.target.value as 'none' | 'fixed' | 'position', points: table.statuses?.[status]?.points ?? 0 } } })}><option value="none">No points</option><option value="position">Use finishing-position points</option><option value="fixed">Fixed points</option></select>{table.statuses?.[status]?.mode === 'fixed' && <input aria-label={`${status} points`} type="number" step="0.5" value={table.statuses[status].points ?? 0} onChange={(event) => updateTable({ ...table, statuses: { ...table.statuses, [status]: { mode: 'fixed', points: Number(event.target.value) } } })} />}</label>)}</div>
        </section>
        <section className="grrx-scoring-table-editor"><div className="grrx-list-heading"><div><h3>Bonus points</h3><p>Bonus rules add to the session’s championship award when enabled.</p></div><button type="button" className="button button--secondary" onClick={() => setConfig((current) => ({ ...current, bonuses: [...(current.bonuses ?? []), { id: `bonus-${newId().slice(0, 8)}`, name: 'New bonus', condition: 'manual', points: 0, enabled: true }] }))}>Add bonus</button></div>
          {(config.bonuses ?? []).map((bonus, index) => <div className="grrx-bonus-row" key={bonus.id}><label>Name<input value={bonus.name} onChange={(event) => setConfig((current) => ({ ...current, bonuses: current.bonuses?.map((item, rowIndex) => rowIndex === index ? { ...item, name: event.target.value } : item) }))} /></label><label>Condition<select value={bonus.condition} onChange={(event) => setConfig((current) => ({ ...current, bonuses: current.bonuses?.map((item, rowIndex) => rowIndex === index ? { ...item, condition: event.target.value as typeof bonus.condition } : item) }))}>{['pole','fastest-lap','session-win','participation','manual'].map((value) => <option value={value} key={value}>{value.replaceAll('-', ' ')}</option>)}</select></label><label>Session role <small>(optional)</small><select value={bonus.role ?? ''} onChange={(event) => setConfig((current) => ({ ...current, bonuses: current.bonuses?.map((item, rowIndex) => rowIndex === index ? { ...item, role: event.target.value ? event.target.value as GrRxFormatSession['role'] : undefined } : item) }))}><option value="">Any role</option>{['qualifying','heat','semifinal','lcq','consolation','feature','custom'].map((value) => <option value={value} key={value}>{value}</option>)}</select></label><label>Points<input type="number" step="0.5" value={bonus.points} onChange={(event) => setConfig((current) => ({ ...current, bonuses: current.bonuses?.map((item, rowIndex) => rowIndex === index ? { ...item, points: Number(event.target.value) } : item) }))} /></label><label className="grrx-check-label"><input type="checkbox" checked={bonus.enabled !== false} onChange={(event) => setConfig((current) => ({ ...current, bonuses: current.bonuses?.map((item, rowIndex) => rowIndex === index ? { ...item, enabled: event.target.checked } : item) }))} /> Enabled</label><button className="button button--compact button--secondary" type="button" onClick={() => setConfig((current) => ({ ...current, bonuses: current.bonuses?.filter((_, rowIndex) => rowIndex !== index) }))}>Remove</button></div>)}
        </section>
        <div className="grrx-form-actions"><button className="button" type="submit" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save scoring configuration'}</button></div>
      </form>
    </div>
  </section>
}

function EventEditor({ state, save, selectEvent, busy }: { state: GrRxAdminState; save: Save; selectEvent: (eventId?: string) => void; busy: boolean }) {
  const event = state.selectedEvent
  const [name, setName] = useState(event?.name ?? '')
  const [track, setTrack] = useState(event?.track ?? '')
  const [trackConfig, setTrackConfig] = useState(event?.trackConfig ?? '')
  const [date, setDate] = useState(event?.date ?? '')
  const [time, setTime] = useState(event?.time ?? '')
  const [timezone, setTimezone] = useState(event?.timezone ?? 'America/New_York')
  const [description, setDescription] = useState(event?.description ?? '')
  const [round, setRound] = useState(String(event?.round ?? Math.max(0, ...state.events.map((row) => row.round)) + 1))
  const defaultFormat = state.formatTemplates.find(item => item.id === state.season?.defaultFormatTemplateId && !item.archived)
  const [raceType, setRaceType] = useState<GrRxRaceType>(event?.raceType ?? defaultFormat?.raceType ?? 'standard')
  const [formatTemplateId, setFormatTemplateId] = useState(event ? event.formatTemplateId ?? '' : defaultFormat?.id ?? '')
  const [scoringTemplateId, setScoringTemplateId] = useState(event ? event.scoringTemplateId ?? '' : state.season?.defaultScoringTemplateId ?? '')
  const [scoringConfig, setScoringConfig] = useState<GrRxScoringConfig>(() => event?.scoring ?? state.scoringTemplates.find((item) => item.id === (event?.scoringTemplateId ?? state.season?.defaultScoringTemplateId))?.config ?? { eventStrategy: 'cumulative', tables: {}, bonuses: [] })
  const preview = event?.formatTemplateId === formatTemplateId ? event.format : state.formatTemplates.find((item) => item.id === formatTemplateId)?.config ?? (raceType === 'standard' ? emptyStandardFormat() : emptyStandardFormat('heat'))
  const [draftId] = useState(newId)
  const submit = async (formEvent: React.FormEvent) => {
    formEvent.preventDefault()
    if (!state.season) return
    const scoringChanged = Boolean(event && JSON.stringify(event.scoring) !== JSON.stringify(scoringConfig))
    const confirmScoringRecalculation = scoringChanged && event?.results.length ? window.confirm('This applies the selected scoring template to this event and recalculates its results. Continue?') : false
    if (scoringChanged && event?.results.length && !confirmScoringRecalculation) return
    const saved = await save({ action: 'saveEvent', event: { id: event?.id ?? draftId, seasonId: state.season.id, round: Number(round), name, track, trackConfig, date, time, timezone, raceType, description, formatTemplateId, scoringTemplateId, scoring: scoringConfig }, confirmScoringRecalculation }, event ? 'Event saved.' : 'Event created with independent format and scoring snapshots.')
    if (saved && !event) selectEvent(draftId)
  }
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>{state.season?.name ?? 'No season selected'}</small><h2>{event ? 'Edit Event' : 'Create Event'}</h2></header>
    <div className="admin-card__content">
      {!state.season ? <p className="admin-notice">Create a season before scheduling an event.</p> : <>
        {state.events.length > 0 && <label className="grrx-template-picker">Edit a scheduled event<select value={event?.id ?? ''} onChange={(change) => selectEvent(change.target.value || undefined)}><option value="">New event</option>{state.events.map((row) => <option value={row.id} key={row.id}>{row.name} · {row.date} · {row.status}</option>)}</select></label>}
        <form className="grrx-form-grid" onSubmit={submit}>
          <label>Event name<input required maxLength={120} value={name} onChange={(change) => setName(change.target.value)} placeholder="Event name" /></label>
          <label>Track<input required maxLength={120} value={track} onChange={(change) => setTrack(change.target.value)} /></label>
          <label>Track configuration <small>(optional)</small><input maxLength={120} value={trackConfig} onChange={(change) => setTrackConfig(change.target.value)} /></label>
          <label>Round<input required type="number" min="1" value={round} onChange={(change) => setRound(change.target.value)} /></label>
          <label>Event date<input required type="date" value={date} onChange={(change) => setDate(change.target.value)} /></label>
          <label>Event time <small>(optional)</small><input type="time" value={time} onChange={(change) => setTime(change.target.value)} /></label>
          <label>Timezone<input value={timezone} onChange={(change) => setTimezone(change.target.value)} placeholder="America/New_York" /></label>
          <label>Race type<select value={raceType} onChange={(change) => { setRaceType(change.target.value as GrRxRaceType); setFormatTemplateId('') }}><option value="standard">Standard Race</option><option value="heat">Heat Racing</option></select></label>
          <label>Race format template<select value={formatTemplateId} onChange={(change) => setFormatTemplateId(change.target.value)}><option value="">{raceType === 'standard' ? 'Standard race format' : 'Choose a heat format'}</option>{state.formatTemplates.filter((template) => template.raceType === raceType && !template.archived).map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</select></label>
          <label>Scoring configuration<select value={scoringTemplateId} onChange={(change) => { const selectedId = change.target.value; setScoringTemplateId(selectedId); setScoringConfig(state.scoringTemplates.find((template) => template.id === selectedId)?.config ?? { eventStrategy: 'cumulative', tables: {}, bonuses: [] }) }}><option value="">Blank configuration</option>{state.scoringTemplates.filter((template) => !template.archived).map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</select></label>
          <label>Event scoring strategy<select value={scoringConfig.eventStrategy} onChange={(change) => setScoringConfig((current) => ({ ...current, eventStrategy: change.target.value as GrRxScoringConfig['eventStrategy'] }))}><option value="cumulative">Cumulative scoring sessions</option><option value="feature-only">Primary feature sessions only</option><option value="best-session">Best eligible session</option><option value="selected-sessions">Selected sessions</option></select></label>
          {scoringConfig.eventStrategy === 'selected-sessions' && <label className="grrx-form-wide">Sessions included in event scoring<select multiple value={scoringConfig.selectedSessionKeys ?? []} onChange={(change) => setScoringConfig((current) => ({ ...current, selectedSessionKeys: [...change.target.selectedOptions].map((option) => option.value) }))}>{preview.sessions.map((session) => <option value={session.key} key={session.key}>{session.name}</option>)}</select><small>Use Ctrl or Command to select multiple sessions.</small></label>}
          <label className="grrx-form-wide">Event description<textarea rows={3} maxLength={1000} value={description} onChange={(change) => setDescription(change.target.value)} /></label>
          <div className="grrx-form-wide grrx-flow-preview"><span>{raceType === 'heat' ? 'Heat event preview' : 'Standard event preview'}</span><strong>{preview.sessions.map((session) => session.name).join(' → ') || 'Choose a saved heat racing format'}</strong><small>{preview.sessions.length} {preview.sessions.length === 1 ? 'session' : 'sessions'} · {preview.sessions.reduce((max, session) => Math.max(max, session.maxGridSize), 0)} maximum grid size</small></div>
          <div className="grrx-form-actions"><button className="button" type="submit" disabled={busy || !date || !name.trim() || !track.trim() || (raceType === 'heat' && !formatTemplateId)}>{busy ? 'Saving…' : event ? 'Save event snapshot' : 'Create event'}</button></div>
        </form>
        <div className="grrx-list-heading"><h3>Season schedule</h3><span>{state.events.length} events</span></div>
        <div className="grrx-record-list">{state.events.map((row) => <div key={row.id}><strong>{row.name}</strong><span>{row.date} · {row.track} · {row.raceType === 'heat' ? 'Heat Racing' : 'Standard Race'} · {row.status}</span><button type="button" className="button button--compact button--secondary" aria-label={'Edit ' + row.name} onClick={() => selectEvent(row.id)}>Edit</button></div>)}</div>
      </>}
    </div>
  </section>
}

function ResultsEditor({ state, save, selectEvent, busy }: { state: GrRxAdminState; save: Save; selectEvent: (eventId?: string) => void; busy: boolean }) {
  const event = state.selectedEvent
  const [sessionKey, setSessionKey] = useState(event?.sessions[0]?.key ?? '')
  const session = event?.sessions.find((row) => row.key === sessionKey) ?? event?.sessions[0]
  const entries = event?.entries.filter((row) => row.sessionKey === session?.key) ?? []
  const currentResults = event?.results.filter((row) => row.sessionKey === session?.key) ?? []
  const defaultDrivers = entries.length ? entries : state.roster.filter((driver) => driver.active).slice(0, session?.maxGridSize ?? 0).map((driver, index) => ({ sessionKey: session?.key ?? '', driverKey: driver.driverKey, driverName: driver.driverName, customerId: driver.customerId, startingPosition: index + 1, assignmentSource: 'manual' }))
  const initialKeys = defaultDrivers.map((row) => row.driverKey)
  const [assignedKeys, setAssignedKeys] = useState<string[]>(initialKeys)
  const [dirty, setDirty] = useState(false)
  const canLeave = () => !dirty || window.confirm('Discard unsaved changes to these session results?')
  const [drafts, setDrafts] = useState<GrRxSessionResult[]>(() => makeResultDrafts(session?.key ?? '', defaultDrivers, currentResults))
  if (!event) return <section className="admin-card admin-card--standalone grrx-admin-card"><header className="admin-card__standalone-heading"><small>Session control</small><h2>Race Results</h2></header><div className="admin-card__content">{state.events.length ? <label>Select event<select value="" onChange={(change) => selectEvent(change.target.value)}><option value="">Choose event…</option>{state.events.map((row) => <option value={row.id} key={row.id}>{row.name} · {row.date}</option>)}</select></label> : <p className="admin-notice">Schedule an event before entering results.</p>}</div></section>
  if (!session) return <p className="admin-notice">This event has no sessions. Check its saved format template.</p>
  const toggleDriver = (driverKey: string) => {
    setDirty(true)
    const removing = assignedKeys.includes(driverKey)
    setAssignedKeys((current) => removing ? current.filter((key) => key !== driverKey) : [...current, driverKey])
    if (removing) setDrafts((current) => current.filter((row) => row.driverKey !== driverKey))
    else {
      const driver = state.roster.find((row) => row.driverKey === driverKey)
      if (driver) setDrafts((current) => [...current, { sessionKey: session.key, driverKey, driverName: driver.driverName, customerId: driver.customerId, startPosition: current.length + 1, finishPosition: current.length + 1, lapsCompleted: 0, fastestLap: false, status: 'finished', manualAdjustment: 0 }])
    }
  }
  const chooseSession = (nextKey: string) => {
    const nextSession = event.sessions.find((row) => row.key === nextKey)
    if (!nextSession || !canLeave()) return
    setDirty(false)
    const nextEntries = event.entries.filter((row) => row.sessionKey === nextKey)
    const nextDrivers = nextEntries.length ? nextEntries : state.roster.filter((driver) => driver.active).slice(0, nextSession.maxGridSize).map((driver, index) => ({ sessionKey: nextKey, driverKey: driver.driverKey, driverName: driver.driverName, customerId: driver.customerId, startingPosition: index + 1, assignmentSource: 'manual' }))
    const nextResults = event.results.filter((row) => row.sessionKey === nextKey)
    setSessionKey(nextKey)
    setAssignedKeys((nextResults.length ? nextResults : nextDrivers).map((row) => row.driverKey))
    setDrafts(makeResultDrafts(nextKey, nextDrivers, nextResults))
  }
  const updateResult = (driverKey: string, changes: Partial<GrRxSessionResult>) => {
    setDirty(true)
    setDrafts((current) => current.map((row) => row.driverKey === driverKey ? { ...row, ...changes } : row))
  }
  const saveGrid = async () => {
    const activeRoster = state.roster.filter((driver) => driver.active && assignedKeys.includes(driver.driverKey))
    if (activeRoster.length > session.maxGridSize) { window.alert(`This session can hold ${session.maxGridSize} drivers.`); return }
    if (currentResults.length && !window.confirm('Changing this grid clears the existing session results. Continue?')) return
    await save({ action: 'saveSessionEntries', eventId: event.id, sessionKey: session.key, entries: activeRoster.map((driver, index) => ({ driverKey: driver.driverKey, customerId: driver.customerId, driverName: driver.driverName, startingPosition: index + 1, assignmentSource: 'manual' })), confirmReplaceResults: currentResults.length > 0 }, 'Session grid saved.')
  }
  const saveResults = async () => {
    if (currentResults.length && !window.confirm('Replace this session classification with the edited results?')) return
    const saved = await save({ action: 'saveSessionResults', eventId: event.id, sessionKey: session.key, results: drafts, confirmReplaceResults: currentResults.length > 0 }, 'Session results saved and event points recalculated.')
    if (saved) setDirty(false)
  }
  const mutateStatus = (status: string) => {
    if (status === 'cancelled' && !window.confirm('Cancel ' + session.name + '?')) return
    void save({ action: 'setSessionStatus', eventId: event.id, sessionKey: session.key, status }, `Session marked ${status}.`)
  }
  const calculateAdvancement = () => {
    const hasDownstreamResults = (event.format.advancementRules ?? []).some((rule) => event.results.some((result) => result.sessionKey === rule.destinationSessionKey))
    if (hasDownstreamResults && !window.confirm('Some destination sessions already have results. Replacing their grids will clear those results. Continue?')) return
    void save({ action: 'applyAdvancement', eventId: event.id, confirmReplaceResults: hasDownstreamResults }, 'Advancement was calculated and saved.')
  }
  return <section className="admin-card admin-card--standalone grrx-admin-card">
    <header className="admin-card__standalone-heading"><small>{event.name} · {event.status}</small><h2>Session Results</h2></header>
    <div className="admin-card__content">
      <label className="grrx-template-picker">Event<select value={event.id} onChange={(change) => { if (canLeave()) selectEvent(change.target.value) }}>{state.events.map((row) => <option value={row.id} key={row.id}>{row.name} · {row.date}</option>)}</select></label>
      <div className="grrx-results-toolbar"><label>Session<select value={session.key} onChange={(change) => chooseSession(change.target.value)}>{event.sessions.map((item) => <option key={item.key} value={item.key}>{item.name} · {item.status}</option>)}</select></label><div><button className="button button--secondary" type="button" disabled={busy || session.status === 'complete'} onClick={() => mutateStatus('complete')}>Mark session complete</button><button className="button button--secondary" type="button" disabled={busy || session.status === 'cancelled'} onClick={() => mutateStatus('cancelled')}>Cancel session</button></div></div>
      <section className="grrx-grid-assignment"><div className="grrx-list-heading"><div><h3>Assigned drivers</h3><p>Selected {assignedKeys.length} of {session.maxGridSize} grid places.</p></div><button type="button" className="button button--secondary" disabled={busy} onClick={() => void saveGrid()}>Save grid</button></div>
        {!state.roster.some((driver) => driver.active) ? <p className="admin-notice">Add active drivers to the season roster before entering results.</p> : <div className="grrx-driver-check-list">{state.roster.filter((driver) => driver.active).map((driver) => <label key={driver.id}><input type="checkbox" checked={assignedKeys.includes(driver.driverKey)} onChange={() => toggleDriver(driver.driverKey)} /><span>{driver.driverName}</span></label>)}</div>}
      </section>
      <div className="grrx-list-heading"><div><h3>Manual session result entry</h3><p>Finishing position, statuses, laps, fastest lap, and session adjustments are saved server side.</p></div><span>{drafts.length} drivers</span></div>
      {event.format.advancementRules.filter((rule) => rule.criteria === 'manual').map((rule) => <label className="grrx-manual-advancement" key={rule.id}>Manual advancement to {event.sessions.find((row) => row.key === rule.destinationSessionKey)?.name ?? rule.destinationSessionKey}<select multiple value={rule.manualDriverKeys ?? []} onChange={(change) => void save({ action: 'saveManualAdvancement', eventId: event.id, ruleId: rule.id, driverKeys: [...change.target.selectedOptions].map((option) => option.value) }, 'Manual advancement selections saved.')}><option disabled value="">Choose active roster drivers…</option>{state.roster.filter((driver) => driver.active).map((driver) => <option key={driver.driverKey} value={driver.driverKey}>{driver.driverName}</option>)}</select><small>Choose drivers who will advance under this rule.</small></label>)}
      {!drafts.length ? <p className="grrx-empty-inline">Assign drivers to this session grid, then enter their classification.</p> : <div className="grrx-results-editor">{drafts.map((row) => <article key={row.driverKey}>
        <strong>{row.driverName}</strong><label>Start<input type="number" min="1" max="128" value={row.startPosition ?? ''} onChange={(change) => updateResult(row.driverKey, { startPosition: change.target.value ? Number(change.target.value) : null })} /></label>
        <label>Finish<input type="number" min="1" max="128" value={row.finishPosition ?? ''} onChange={(change) => updateResult(row.driverKey, { finishPosition: change.target.value ? Number(change.target.value) : null })} /></label>
        <label>Laps<input type="number" min="0" value={row.lapsCompleted} onChange={(change) => updateResult(row.driverKey, { lapsCompleted: Number(change.target.value) })} /></label>
        <label>Status<select value={row.status} onChange={(change) => updateResult(row.driverKey, { status: change.target.value as GrRxSessionResult['status'] })}>{['finished','dns','dnf','dq','dnq','withdrawn','eliminated'].map((status) => <option key={status} value={status}>{status.toUpperCase()}</option>)}</select></label>
        <label>Manual adjustment<input type="number" step="0.5" value={row.manualAdjustment ?? 0} onChange={(change) => updateResult(row.driverKey, { manualAdjustment: Number(change.target.value) })} /></label>
        <label className="grrx-check-label"><input type="checkbox" checked={row.fastestLap} onChange={(change) => updateResult(row.driverKey, { fastestLap: change.target.checked })} /> Fastest lap</label>
        {(event.scoring.bonuses ?? []).filter((bonus) => bonus.condition === 'manual' && bonus.enabled !== false && (!bonus.role || bonus.role === session.role) && (!bonus.sessionKey || bonus.sessionKey === session.key)).map((bonus) => <label className="grrx-check-label" key={bonus.id}><input type="checkbox" checked={row.bonusFlags?.includes(bonus.id) ?? false} onChange={(change) => updateResult(row.driverKey, { bonusFlags: change.target.checked ? [...(row.bonusFlags ?? []), bonus.id] : (row.bonusFlags ?? []).filter((id) => id !== bonus.id) })} /> {bonus.name} ({bonus.points} pts)</label>)}
      </article>)}</div>}
      <div className="grrx-form-actions"><button className="button" type="button" disabled={busy || !drafts.length} onClick={saveResults}>Save session results</button><button className="button button--secondary" type="button" disabled={busy || !event.format.advancementRules.length} onClick={calculateAdvancement}>Calculate advancement</button><button className="button button--secondary" type="button" disabled={busy} onClick={() => { if (event.status === 'official' && !window.confirm('Recalculating will reopen this official event as provisional. Continue?')) return; void save({ action: 'recalculateEvent', eventId: event.id, confirmOfficialRecalculation: event.status === 'official' }, 'Event points recalculated from saved session results.') }}>Recalculate event points</button></div>
      {state.advancementWarnings?.length ? <ul className="admin-notice grrx-advancement-warnings">{state.advancementWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul> : null}
      {event.eventPoints.length > 0 && <div className="grrx-list-heading"><h3>{event.status === 'official' ? 'Official' : 'Provisional'} event points</h3><span>Totals follow this event’s scoring snapshot.</span></div>}
      {event.eventPoints.map((row) => <div className="grrx-point-summary" key={row.driverKey}><strong>{row.driverName}</strong><span>{row.totalPoints} points</span><label>Event adjustment<input type="number" step="0.5" defaultValue={row.eventAdjustment ?? 0} onBlur={(change) => { const value = Number(change.target.value); if (value !== Number(row.eventAdjustment ?? 0)) { const reason = window.prompt('Reason for this event points adjustment?'); if (!reason?.trim()) { change.target.value = String(row.eventAdjustment ?? 0); return } void save({ action: 'saveManualAdjustment', eventId: event.id, driverKey: row.driverKey, points: value, reason }, 'Manual event points adjustment saved.') } }} /></label></div>)}
      <div className="grrx-event-status-control"><label>Event status<select value={event.status} onChange={(change) => { const next = change.target.value; if (next === 'official' && !window.confirm('Mark these reviewed results official?')) return; if ((event.status === 'official' || next === 'cancelled') && !window.confirm('Change the event status from ' + event.status + ' to ' + next + '?')) return; void save({ action: 'setEventStatus', eventId: event.id, status: next }, `Event status saved as ${next}.`) }}><option value="scheduled">Scheduled</option><option value="in-progress">In progress</option><option value="awaiting-results">Awaiting results</option><option value="provisional">Provisional</option><option value="official">Official</option><option value="cancelled">Cancelled</option></select></label><span>Official results can be reopened for correction without deleting saved data.</span></div>
    </div>
  </section>
}

function makeResultDrafts(sessionKey: string, drivers: GrRxEvent['entries'], currentResults: GrRxSessionResult[]): GrRxSessionResult[] {
  return currentResults.length ? currentResults.map((row) => ({ ...row })) : drivers.map((row, index) => ({
    sessionKey, driverKey: row.driverKey, driverName: row.driverName, customerId: row.customerId,
    startPosition: row.startingPosition ?? index + 1, finishPosition: index + 1, lapsCompleted: 0, fastestLap: false, status: 'finished', manualAdjustment: 0,
  }))
}

export function GrRxRallyAdminPage() {
  const [params] = useSearchParams()
  // Discard stale controls immediately when the URL selects another season or event.
  return <RallyWorkspace key={JSON.stringify([params.get('season'), params.get('event')])} />
}

function RallyWorkspace() {
  const { tool } = useParams<{ tool?: string }>()
  const [params, setParams] = useSearchParams()
  const [state, setState] = useState<GrRxAdminState | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const pending = useRef(false)
  const notice = useRef<HTMLDivElement>(null)
  const seasonId = params.get('season') ?? undefined
  const eventId = params.get('event') ?? undefined
  useEffect(() => {
    let active = true
    loadGrRxRallyAdmin(seasonId, eventId).then((next) => {
      if (!active) return
      if (!Array.isArray(next.seasons) || !Array.isArray(next.events)) throw new Error()
      if (eventId && (!next.selectedEvent || next.selectedEvent.seasonId !== next.season?.id)) {
        setError('That event is unavailable in this season. Choose another event.')
        setState({ ...next, selectedEvent: null })
      } else {
        if (seasonId && next.season?.id !== seasonId) setError('The requested season is unavailable. Check the selected season before editing.')
        setState(next)
      }
    }).catch(() => { if (active) setError('Could not load GRRx Rally administration. Check your connection and retry.') })
    return () => { active = false }
  }, [seasonId, eventId, retry])
  useEffect(() => {
    if (error) notice.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  const chooseEvent = (nextEventId?: string) => {
    const next = new URLSearchParams(params)
    if (nextEventId) next.set('event', nextEventId)
    else next.delete('event')
    setParams(next)
  }
  const save = async (body: Record<string, unknown>, message: string) => {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    setError('')
    setSaved('')
    try {
      const next = await mutateGrRxRallyAdmin(body, state?.season?.id, state?.selectedEvent?.id)
      if (!Array.isArray(next.seasons) || !Array.isArray(next.events)) throw new TypeError()
      setState(next)
      setSaved(message)
      return true
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError || reason instanceof SyntaxError)
        ? reason.message : 'Could not confirm the save. Check your connection and try again.')
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  if (tool && !formatTools.some((item) => item.path === tool)) return <Navigate to="/admin/grrx-rally" replace />
  if (!state) return <AdminLoadState league="GRRx Rally" error={error} retry={() => { setError(''); setRetry(n => n + 1) }} />
  const selectSeason = (value: string) => { const next = new URLSearchParams(params); if (value) next.set('season', value); else next.delete('season'); next.delete('event'); setParams(next) }
  return <section className="admin-dashboard grrx-admin-page"><div className="container">
    <div className="admin-page-heading"><div><p className="eyebrow">Grassroots Racing Administration</p><h1>Manage GRRx Rally</h1></div><Link className="button button--secondary" to="/admin">Dashboard</Link></div>
    <LeagueStatusSwitch league="grrx-rally" />
    <div className="grrx-admin-season-bar"><div><span>GRRx Rally season</span><strong>{state.season?.name ?? 'No season created'}</strong>{state.season && <em>{state.season.status}</em>}</div><label>Season<select disabled={busy || !state.seasons.length} value={state.season?.id ?? ''} onChange={(event) => selectSeason(event.target.value)}>{!state.seasons.length && <option value="">No season</option>}{state.seasons.map((season) => <option key={season.id} value={season.id}>{season.name} · {season.status}</option>)}</select></label></div>
    {!tool && <p className="admin-dashboard__intro">Build an event from saved race and scoring templates, then enter each session’s results and review the calculated advancement and points.</p>}
    <LeagueAdminNav basePath="/admin/grrx-rally" leagueName="GRRx Rally" tools={formatTools} activeTool={tool} />
    <div ref={notice}><AdminNotice error={error} saved={saved} /></div>
    <div inert={busy} aria-busy={busy}>
    {!tool && <section className="admin-card admin-card--standalone grrx-admin-card"><header className="admin-card__standalone-heading"><small>League overview</small><h2>{state.season?.name ?? 'GRRx Rally is ready for its first season'}</h2></header><div className="admin-season-metrics"><div><strong>{state.roster.filter((row) => row.active).length}</strong><span>Active roster entries</span></div><div><strong>{state.events.length}</strong><span>Scheduled events</span></div><div><strong>{state.events.filter((row) => row.status === 'official').length}</strong><span>Official events</span></div><div><strong>{state.formatTemplates.filter((row) => !row.archived).length}</strong><span>Race formats</span></div></div></section>}
    {!tool || tool === 'seasons' ? <SeasonEditor key={`${state.season?.id ?? 'none'}-${tool}`} state={state} save={save} busy={busy} /> : null}
    {tool === 'roster' ? <RosterEditor state={state} save={save} busy={busy} /> : null}
    {tool === 'rules' ? <SportingCodeEditor key={state.sportingCode} state={state} save={save} busy={busy} /> : null}
    {tool === 'formats' ? <FormatTemplatesPage state={state} save={save} busy={busy} /> : null}
    {tool === 'scoring' ? <ScoringEditor state={state} save={save} busy={busy} /> : null}
    {tool === 'schedule' ? <EventEditor key={state.selectedEvent?.id ?? `new-${state.season?.id}`} state={state} save={save} selectEvent={chooseEvent} busy={busy} /> : null}
    {tool === 'results' ? <ResultsEditor key={state.selectedEvent?.id ?? `no-event-${state.season?.id}`} state={state} save={save} selectEvent={chooseEvent} busy={busy} /> : null}
    </div>
  </div></section>
}
