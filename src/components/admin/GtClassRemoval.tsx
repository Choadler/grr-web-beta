import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { GtAdminState, GtSeason, GtSeasonClass } from '../../types/gtAdmin'

type Choices = Record<string, string>

export function GtClassRemoval({ season, definition, classes, state, busy, close, submit }: {
  season: GtSeason
  definition: GtSeasonClass
  classes: GtSeasonClass[]
  state: GtAdminState
  busy: boolean
  close: () => void
  submit: (drivers: Choices, teams: Choices) => Promise<void>
}) {
  const heading = useRef<HTMLLegendElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const roster = state.storedRoster ?? state
  const [drivers, setDrivers] = useState<Choices>({})
  const [teams, setTeams] = useState<Choices>({})
  const alternatives = classes.filter(item => item.key !== definition.key)
  const affectedDrivers = roster.assignments.filter(item => item.seasonId === season.id && item.classKey === definition.key && item.active !== false)
  const affectedTeams = roster.teams.filter(item => item.seasonId === season.id && item.classKey === definition.key)
  const ready = affectedDrivers.every(row => drivers[row.customerId]) && affectedTeams.every(row => teams[row.id])
  const picker = (id: string, label: string, value: Choices, set: (choices: Choices) => void) =>
    <label key={id}>{label}<select required value={value[id] ?? ''} onChange={e => set({ ...value, [id]: e.target.value })}>
      <option value="">Choose replacement class</option>
      {alternatives.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
    </select></label>
  const remove = (event: FormEvent) => {
    event.preventDefault()
    if (ready && !busy) void submit(drivers, teams)
  }
  return <form className="admin-class-settings" onSubmit={remove}>
    <fieldset disabled={busy}>
      <legend ref={heading} tabIndex={-1}>Remove {definition.label} from {season.name}</legend>
      <p>Future imports will use the replacement classes you choose. Published results keep the class each driver raced in.</p>
      {!ready && !alternatives.length && <p className="admin-notice">Add a replacement class before removing this one.</p>}
      {affectedDrivers.length > 0 && <><h3>Reassign drivers ({affectedDrivers.length})</h3>
        <div className="admin-form-grid">{affectedDrivers.map(row => picker(String(row.customerId), row.driver, drivers, setDrivers))}</div></>}
      {affectedTeams.length > 0 && <><h3>Reassign teams ({affectedTeams.length})</h3>
        <div className="admin-form-grid">{affectedTeams.map(row => picker(row.id, row.name, teams, setTeams))}</div></>}
      <div className="admin-form-actions">
        <button className="button admin-action--danger" disabled={!ready || busy}>{busy ? 'Saving…' : 'Confirm removal'}</button>
        <button type="button" className="button button--secondary" onClick={close}>Cancel</button>
      </div>
    </fieldset>
  </form>
}
