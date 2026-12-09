import type { GtAdminState, GtSeasonClass } from '../types/gtAdmin'

export function changeLocalGtClasses(state: GtAdminState, data: Record<string, unknown>) {
  const seasonId = String(data.seasonId)
  const season = state.seasons.find(item => item.id === seasonId)
  if (!season || season.isComplete || season.status === 'archived') throw new Error('Class settings are locked for this season.')
  const definitions = state.classes[seasonId] ??= []
  const current = definitions.filter(item => !item.retired)
  if (data.action === 'createClass') {
    const label = typeof data.label === 'string' ? data.label.trim() : ''
    const vehicleCategory = data.vehicleCategory ?? null
    if (!label || label.length > 100 || (vehicleCategory !== null && vehicleCategory !== 'GT3' && vehicleCategory !== 'GTP'))
      throw new Error('Enter a class name and select a listed vehicle category or leave it unspecified.')
    if (current.some(item => item.label.toLowerCase() === label.toLowerCase())) throw new Error('A current class already uses that name.')
    definitions.push({ key: 'class-' + crypto.randomUUID(), label, vehicleCategory, color: null,
      sortOrder: Math.max(0,...definitions.map(item => item.sortOrder)) + 1 })
    return
  }

  const source = current.find(item => item.key === data.classKey)
  if (!source) throw new Error('This class is no longer current.')
  const remaining = current.filter(item => item !== source)
  const drivers = state.assignments.filter(row => row.seasonId === seasonId && row.classKey === source.key && row.active !== false)
  const teams = state.teams.filter(row => row.seasonId === seasonId && row.classKey === source.key)
  const requested = (value: unknown, ids: (string | number)[]) => {
    const choices = value as Record<string, string> | undefined
    if (!choices || Object.keys(choices).length !== ids.length || ids.some(id => !remaining.some(item => item.key === choices[id])))
      throw new Error('Choose a replacement for every affected driver and team.')
    return choices
  }
  const driverChoices = requested(data.drivers, drivers.map(row => row.customerId))
  const teamChoices = requested(data.teams, teams.map(row => row.id))
  for (const row of teams) {
    const dest = teamChoices[row.id]
    if (state.teams.some(item => item.id !== row.id && item.seasonId === seasonId && item.classKey === dest && item.name === row.name))
      throw new Error('A team with that name already exists in its replacement class.')
    row.classKey = dest
  }
  for (const row of drivers) {
    row.active = false
    const dest = driverChoices[row.customerId]
    const prior = state.assignments.find(item => item.seasonId === seasonId && item.customerId === row.customerId && item.classKey === dest)
    const moved = { ...row, id: prior?.id, classKey: dest, active: true }
    if (prior) Object.assign(prior, moved)
    else state.assignments.push(moved)
  }
  source.retired = true
}

export const visibleGtClasses = (definitions: GtSeasonClass[], resultKeys: Set<string>) =>
  definitions.filter(item => !item.retired || resultKeys.has(item.key))
