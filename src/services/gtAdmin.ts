import type {
  GtAdminState,
  GtClassKey,
  GtDriverAssignment,
  GtImportPreview,
  GtImportSource,
  GtManagedResult,
  GtPointsConfig,
  GtRaceFormat,
  GtPublicData,
  GtScheduledEvent,
  GtSeason,
  GtSeasonClass,
  GtTeam,
} from '../types/gtAdmin'
import { changeLocalGtClasses, visibleGtClasses } from './gtClassChanges'
import type { GtSchedulePayload } from '../types/gtSchedule'
import { canonicalGtTrackName } from './gtTrackNames'
import { gtRoster, gtTeamRoster, normalizeGtDriverName } from '../config/gtRoster'
import { canonicalGtCarName } from '../config/gtCars'
import { adminFetch } from './adminSession'

const endpoint = '/admin/api/gt'
const storageKey = 'grr-gt-admin-preview-v1'
export const gtClasses: Omit<GtSeasonClass, 'sortOrder'>[] = [
  { key: 'gt3-am', label: 'GT3 AM', vehicleCategory: 'GT3' },
  { key: 'gt3-pro', label: 'GT3 Pro', vehicleCategory: 'GT3' },
  { key: 'gtp', label: 'GTP', vehicleCategory: 'GTP' },
]
export const defaultGtPoints: GtPointsConfig = {
  positions: Array.from({ length: 40 }, (_, index) => ({ position: index + 1, points: 0 })),
  poleBonus: 0,
  fastestLapBonus: 0,
  lapLedBonus: 0,
  mostLapsLedBonus: 0,
}
export const emptyGtState: GtAdminState = {
  seasons: [],
  classes: {},
  points: {},
  schedule: [],
  assignments: [],
  teams: [],
  results: {},
  imports: [],
}
const record = (value: unknown) =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
const localState = (): GtAdminState => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '') as Partial<GtAdminState>
    return {
      ...emptyGtState,
      ...saved,
      seasons: (saved.seasons ?? []).map((season) => ({ ...season, isComplete: season.isComplete === true })),
      classes: saved.classes ?? {},
      points: saved.points ?? {},
      results: saved.results ?? {},
    }
  } catch {
    return structuredClone(emptyGtState)
  }
}
const saveLocal = (state: GtAdminState) => {
  localStorage.setItem(storageKey, JSON.stringify(state))
  return state
}

function withRaceFormats(state: GtAdminState): GtAdminState {
  const legacy = state.points as unknown as Record<string, Record<string, GtPointsConfig>>
  const points = Object.fromEntries(
    Object.entries(legacy).map(([seasonId, configs]) => {
      const fallback = configs.standard ?? configs['gt3-am'] ?? configs['gt3-pro'] ?? configs.gtp
      return [
        seasonId,
        {
          standard: configs.standard ?? structuredClone(fallback ?? defaultGtPoints),
          endurance: configs.endurance ?? structuredClone(fallback ?? defaultGtPoints),
        },
      ]
    }),
  ) as GtAdminState['points']
  return {
    ...state,
    points,
    schedule: state.schedule.map((event) => ({ ...event, format: event.format ?? 'standard' })),
  }
}

function withStandardCars(state: GtAdminState): GtAdminState {
  return {
    ...state,
    assignments: state.assignments.map((item) => ({ ...item, car: canonicalGtCarName(item.car) })),
    teams: state.teams.map((item) => ({ ...item, car: canonicalGtCarName(item.car) })),
    results: Object.fromEntries(Object.entries(state.results).map(([eventId, rows]) => [
      eventId,
      rows.map((item) => ({ ...item, car: canonicalGtCarName(item.car) })),
    ])),
  }
}

function withRoster(state: GtAdminState): GtAdminState {
  const assignments = [...state.assignments]
  state.seasons
    .filter((season) => season.status !== 'archived' && season.legacyRosterFallback !== 0)
    .forEach((season) =>
      gtRoster.forEach((entry, index) => {
        if (!gtClassesForSeason(state, season.id).some(item => item.key === entry.classKey)) return
        if (
          !assignments.some(
            (item) =>
              item.seasonId === season.id &&
              normalizeGtDriverName(item.driver) === normalizeGtDriverName(entry.driver),
          )
        )
          assignments.push({
            seasonId: season.id,
            customerId: -(index + 1),
            driver: entry.driver,
            classKey: entry.classKey,
            team: '',
            car: entry.car,
          })
      }),
    )
  const chosen = new Map<string, GtDriverAssignment>()
  assignments.forEach((item) => {
    const key = `${item.seasonId}:${normalizeGtDriverName(item.driver)}:${item.classKey}`
    const current = chosen.get(key)
    if (!current || (item.customerId > 0 && current.customerId < 0)) chosen.set(key, item)
  })
  const merged = [...chosen.values()]
  const teams = [...state.teams]
  state.seasons
    .filter((season) => season.status !== 'archived' && season.legacyRosterFallback !== 0)
    .forEach((season) =>
      gtTeamRoster.forEach((entry) => {
        if (!gtClassesForSeason(state, season.id).some(item => item.key === entry.classKey)) return
        if (
          teams.some(
            (team) =>
              team.seasonId === season.id &&
              team.classKey === entry.classKey &&
              normalizeGtDriverName(team.name) === normalizeGtDriverName(entry.name),
          )
        )
          return
        const memberAssignments = entry.members.map(({ driver }) =>
          merged.find(
            (assignment) =>
              assignment.seasonId === season.id &&
              normalizeGtDriverName(assignment.driver) === normalizeGtDriverName(driver),
          ),
        )
        teams.push({
          id: `roster-${season.id}-${normalizeGtDriverName(entry.name).replace(/\s+/g, '-')}`,
          seasonId: season.id,
          name: entry.name,
          classKey: entry.classKey,
          car: entry.car,
          memberIds: memberAssignments.map((assignment) => assignment?.customerId ?? 0),
          memberNames: entry.members.map(({ driver }) => driver),
        })
      }),
    )
  teams.forEach((team) =>
    team.memberNames.forEach((name) => {
      const member = merged.find(
        (item) =>
          item.seasonId === team.seasonId &&
          !state.assignments.includes(item) &&
          item.active !== false &&
          normalizeGtDriverName(item.driver) === normalizeGtDriverName(name),
      )
      if (member) {
        member.team = team.name
        member.classKey = team.classKey
        member.car = team.car || member.car
      }
    }),
  )
  return { ...state, storedRoster: { assignments: state.assignments, teams: state.teams }, assignments: merged, teams }
}

function score(drivers: GtManagedResult[], config: GtPointsConfig) {
  return [...new Set(drivers.map(row => row.classKey))].flatMap(key => {
    const rows = drivers
      .filter((driver) => driver.classKey === key)
      .sort((a, b) => a.overallPosition - b.overallPosition)
    const poleStart = Math.min(...rows.map((row) => row.start || 9999))
    const fastest = Math.min(...rows.map((row) => row.bestLapTime || Infinity))
    const mostLed = Math.max(0, ...rows.map((row) => row.lapsLed))
    return rows.map((driver, index) => {
      const classPosition = index + 1
      const pole = driver.start === poleStart
      const fastestLap = driver.bestLapTime > 0 && driver.bestLapTime === fastest
      const racePoints =
        config.positions.find((rule) => rule.position === classPosition)?.points ?? 0
      const bonus =
        (pole ? config.poleBonus : 0) +
        (fastestLap ? config.fastestLapBonus : 0) +
        (driver.lapsLed > 0 ? config.lapLedBonus : 0) +
        (mostLed > 0 && driver.lapsLed === mostLed ? config.mostLapsLedBonus : 0)
      const penalty = Math.max(0, driver.penalty || 0)
      return {
        ...driver,
        classPosition,
        pole,
        fastestLap,
        racePoints,
        bonus,
        penalty,
        total: racePoints + bonus - penalty,
      }
    })
  })
}

const intervalNumber = (value: string) => {
  const parsed = Number(value.replace(/^\+/, ''))
  return Number.isFinite(parsed) ? parsed : null
}
const classInterval = (row: GtManagedResult, leader: GtManagedResult | undefined) => {
  if (row.classPosition === 1) return '-'
  const down = Math.max(0, Number(leader?.laps) - row.laps)
  if (down) return `${down} Lap${down === 1 ? '' : 's'}`
  const value = intervalNumber(row.interval)
  const base = intervalNumber(leader?.interval ?? '')
  if (value === null || base === null || value <= base) return '-'
  return `+${((value - base) / 10000).toFixed(3)}`
}

async function request<T>(method: string, body?: unknown): Promise<T> {
  if (import.meta.env.DEV) {
    const state = structuredClone(localState())
    const data = record(body)
    const action = data.action
    if (method === 'GET') return state as T
    const requireClass = (seasonId: string, key: string) => {
      if (!gtClassesForSeason(state, seasonId).some(entry => entry.key === key)) throw new Error('Choose a current class in this season.')
    }
    if (action === 'createClass' || action === 'removeClass') {
      const seasonId = String(data.seasonId)
      state.classes[seasonId] ??= gtClassesForSeason(state, seasonId)
      changeLocalGtClasses(state, data)
    } else if (action === 'saveClassPresentation') {
      const seasonId = String(data.seasonId)
      const season = state.seasons.find((entry) => entry.id === seasonId)
      if (!season || season.status === 'archived' || season.isComplete)
        throw new Error('Class settings are locked for this season.')
      const existing = gtClassesForSeason(state, seasonId)
      const entries = (data.classes as GtSeasonClass[]).map((entry) => ({ ...entry, label: entry.label.trim() }))
      if (entries.some(({ label, color }) => !label || label.length > 100 || (color !== null && !/^#[0-9a-f]{6}$/i.test(color ?? ''))) ||
        new Set(entries.map(({ label }) => label.toLowerCase())).size !== entries.length)
        throw new Error('Enter unique class names and valid colors.')
      const byKey = new Map(existing.map((entry) => [entry.key, entry]))
      if (entries.length !== byKey.size || new Set(entries.map(({ key }) => key)).size !== byKey.size ||
        entries.some(({ key }) => !byKey.has(key)))
        throw new Error('The season class list changed. Reload the page and try again.')
      const retired = (state.classes[seasonId] ?? []).filter(entry => entry.retired)
      state.classes[seasonId] = entries.map<GtSeasonClass>(({ key, label, color }, index) => ({
        ...byKey.get(key)!, label, color, sortOrder: index + 1,
      })).concat(retired)
    } else if (action === 'saveSeason') {
      const item = data.season as GtSeason
      const isNew = !state.seasons.some((season) => season.id === item.id)
      const current = state.seasons.find((season) => season.id === item.id)
      if (current?.status === 'active' && item.status !== 'active') throw new Error('Set another GT season active before archiving the current public season.')
      if (item.status === 'active')
        state.seasons.forEach((season) => {
          if (season.id !== item.id) season.status = 'archived'
        })
      const index = state.seasons.findIndex((season) => season.id === item.id)
      if (index >= 0) state.seasons[index] = item
      else state.seasons.push(item)
      state.points[item.id] ??= {
        standard: structuredClone(defaultGtPoints),
        endurance: structuredClone(defaultGtPoints),
      }
      const sourceId = String(data.copyFrom ?? '')
      if (isNew)
        state.classes[item.id] = sourceId
          ? structuredClone(gtClassesForSeason(state, sourceId))
          : gtClasses.map((entry, classIndex) => ({ ...entry, sortOrder: classIndex + 1 }))
      const copy = record(data.copy)
      if (isNew && sourceId) {
        if (copy.settings) {
          if (state.points[sourceId]) state.points[item.id] = structuredClone(state.points[sourceId])
          const sourceSeason = state.seasons.find((season) => season.id === sourceId)
          if (sourceSeason) {
            item.dropWeeks = sourceSeason.dropWeeks ?? 0
            item.dropStartRound = sourceSeason.dropStartRound ?? 2
          }
        }
        if (copy.drivers || copy.teams) state.assignments.push(...state.assignments.filter((entry) => entry.seasonId === sourceId && entry.active !== false).map((entry) => ({ ...entry, id: undefined, seasonId: item.id, team: copy.teams ? entry.team : '' })))
        if (copy.teams) state.teams.push(...state.teams.filter((team) => team.seasonId === sourceId).map((team) => ({ ...team, id: crypto.randomUUID(), seasonId: item.id })))
        if (copy.schedule) state.schedule.push(...state.schedule.filter((event) => event.seasonId === sourceId).map((event) => ({
          ...event, id: crypto.randomUUID(), seasonId: item.id, status: 'scheduled' as const,
          subsessionId: undefined, logoId: undefined, logoDataUrl: undefined,
        })))
      }
    }
    if (action === 'savePoints') {
      const seasonId = String(data.seasonId)
      const format = String(data.format) as GtRaceFormat
      state.points[seasonId] ??= {} as Record<GtRaceFormat, GtPointsConfig>
      state.points[seasonId][format] = data.points as GtPointsConfig
      state.schedule
        .filter((event) => event.seasonId === seasonId && event.format === format)
        .forEach((event) => {
          const rows = state.results[event.id]
          if (rows?.length) state.results[event.id] = score(rows, state.points[seasonId][format])
        })
    }
    if (action === 'saveTeam') {
      const team = data.team as GtTeam
      requireClass(team.seasonId, team.classKey)
      team.car = canonicalGtCarName(team.car)
      const index = state.teams.findIndex((item) => item.id === team.id)
      if (index >= 0) state.teams[index] = team
      else state.teams.push(team)
      state.assignments.forEach((assignment) => {
        if (
          assignment.seasonId === team.seasonId &&
          assignment.active !== false &&
          (team.memberIds.includes(assignment.customerId) ||
            team.memberNames.some(
              (name) => normalizeGtDriverName(name) === normalizeGtDriverName(assignment.driver),
            ))
        ) {
          assignment.team = team.name
          if (team.car) assignment.car = team.car
        }
      })
      Object.values(state.results)
        .flat()
        .forEach((result) => {
          if (team.memberIds.includes(result.customerId ?? 0)) {
            result.team = team.name
            if (team.car) result.car = team.car
          }
        })
    }
    if (action === 'deleteTeam') {
      const team = state.teams.find((item) => item.id === data.teamId)
      state.teams = state.teams.filter((item) => item.id !== data.teamId)
      if (team)
        state.assignments.forEach((item) => {
          if (item.seasonId === team.seasonId && item.team === team.name) item.team = ''
        })
    }
    if (action === 'saveEvent') {
      const item = { ...(data.event as GtScheduledEvent), track: canonicalGtTrackName((data.event as GtScheduledEvent).track) }
      const index = state.schedule.findIndex((event) => event.id === item.id)
      if (index >= 0) {
        const { logoId, logoDataUrl } = state.schedule[index]
        state.schedule[index] = { ...item, logoId, logoDataUrl }
      }
      else state.schedule.push(item)
    }
    if (action === 'deleteEvent')
      state.schedule = state.schedule.filter((event) => event.id !== data.eventId)
    if (action === 'saveAssignment') {
      const item = data.assignment as GtDriverAssignment
      requireClass(item.seasonId, item.classKey)
      item.car = canonicalGtCarName(item.car)
      const index = state.assignments.findIndex(
        (assignment) =>
          assignment.seasonId === item.seasonId && assignment.customerId === item.customerId && assignment.classKey === item.classKey,
      )
      const activeAssignment = state.assignments.find(
        (assignment) =>
          assignment.seasonId === item.seasonId && assignment.customerId === item.customerId && assignment.active !== false,
      )
      if (activeAssignment && activeAssignment.classKey !== item.classKey)
        throw new Error('Use Change class to move this driver.')
      if (index >= 0) state.assignments[index] = { ...item, active: state.assignments[index].active }
      else state.assignments.push(item)
    }
    if (action === 'moveAssignmentClass') {
      const item = { ...(data.assignment as GtDriverAssignment), active: true }
      item.car = canonicalGtCarName(item.car)
      requireClass(item.seasonId, item.classKey)
      state.assignments.forEach((assignment) => {
        if (assignment.seasonId === item.seasonId && assignment.customerId === item.customerId)
          assignment.active = false
      })
      const index = state.assignments.findIndex(
        (assignment) =>
          assignment.seasonId === item.seasonId &&
          assignment.customerId === item.customerId &&
          assignment.classKey === item.classKey,
      )
      if (index >= 0) state.assignments[index] = item
      else state.assignments.push(item)
    }
    if (action === 'saveAssignments')
      (data.assignments as GtDriverAssignment[]).forEach((item) => {
        requireClass(item.seasonId, item.classKey)
        const exists = state.assignments.some(
          (assignment) => assignment.seasonId === item.seasonId && assignment.customerId === item.customerId,
        )
        if (!exists) state.assignments.push({ ...item, car: canonicalGtCarName(item.car), active: true })
      })
    if (action === 'deleteAssignment')
      state.assignments = state.assignments.filter(
        (item) => !(item.seasonId === data.seasonId && item.customerId === data.customerId && item.classKey === data.classKey),
      )
    if (action === 'deleteResults') {
      const eventId = String(data.eventId)
      delete state.results[eventId]
      state.imports = state.imports.filter((item) => item.eventId !== eventId)
      const event = state.schedule.find((item) => item.id === eventId)
      if (event) {
        event.status = 'scheduled'
        event.subsessionId = undefined
      }
    }
    if (action === 'publishResults') {
      const eventId = String(data.eventId)
      const seasonId = String(data.seasonId)
      const preview = data.preview as GtImportPreview
      const event = state.schedule.find((item) => item.id === eventId)
      if (event?.seasonId !== seasonId) throw new Error('Choose an event in this season.')
      const imported = data.drivers as GtManagedResult[]
      imported.forEach(row => requireClass(seasonId, row.classKey))
      const results = score(
        imported,
        state.points[seasonId]?.[event?.format ?? 'standard'] ?? defaultGtPoints,
      )
      state.results[eventId] = results
      if (event) {
        event.status = 'completed'
        event.subsessionId = preview.subsessionId
      }
      state.imports = state.imports.filter((item) => item.eventId !== eventId)
      const importId = crypto.randomUUID()
      state.imports.push({
        id: importId,
        seasonId,
        eventId,
        subsessionId: preview.subsessionId,
        filename: String(data.filename),
        importedAt: new Date().toISOString(),
      })
      localStorage.setItem(`${storageKey}:import:${importId}`, JSON.stringify(data.rawJson ?? preview))
    }
    if (action === 'saveResults')
      state.results[String(data.eventId)] = (() => {
        const event = state.schedule.find((item) => item.id === data.eventId)
        const edited = data.results as GtManagedResult[]
        const existing = state.results[String(data.eventId)] ?? []
        edited.forEach(row => {
          if (!existing.some(old => old.customerId === row.customerId && old.driver === row.driver && old.classKey === row.classKey)) requireClass(event?.seasonId ?? '', row.classKey)
        })
        return score(
          edited,
          state.points[event?.seasonId ?? '']?.[event?.format ?? 'standard'] ?? defaultGtPoints,
        )
      })()
    return saveLocal(state) as T
  }
  const response = await adminFetch(endpoint, {
    method,
    credentials: 'include',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw new Error(
      String(record(payload).error || `GT admin request failed (${response.status}).`),
    )
  }
  return (await response.json()) as T
}

export const prepareGtAdminState = (state: GtAdminState) =>
  withRoster(withStandardCars(withRaceFormats(state)))
export const loadGtAdmin = async () => prepareGtAdminState(await request<GtAdminState>('GET'))
export const mutateGtAdmin = (body: unknown) => request<GtAdminState>('POST', body)
export const loadGtImportSource = async (item: GtAdminState['imports'][number], state: GtAdminState) => {
  if (import.meta.env.DEV) {
    const event = state.schedule.find((entry) => entry.id === item.eventId)
    const season = state.seasons.find((entry) => entry.id === item.seasonId)
    return { ...item, seasonName: season?.name ?? '', round: event?.round ?? 0, track: event?.track ?? '', rawJson: JSON.parse(localStorage.getItem(`${storageKey}:import:${item.id}`) ?? 'null') } as GtImportSource
  }
  const response = await adminFetch(`${endpoint}?import=${encodeURIComponent(item.id)}`, { credentials: 'include', headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Could not load the original GT import (${response.status}).`)
  return (await response.json()) as GtImportSource
}
export const gtClassesForSeason = (state: Pick<GtAdminState, 'classes'>, seasonId: string) =>
  state.classes[seasonId]
    ? state.classes[seasonId].filter(entry => !entry.retired)
    : gtClasses.map((item, index) => ({ ...item, sortOrder: index + 1 }) as GtSeasonClass)

export const gtAdminLogoUrl = (event: GtScheduledEvent) => event.logoDataUrl ??
  endpoint + '/schedule-logo?' + new URLSearchParams({ event: event.id, logo: event.logoId ?? '' })

export async function saveGtEventLogo(event: GtScheduledEvent, logo: Blob | null) {
  if (import.meta.env.DEV) {
    const logoDataUrl = logo ? await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('Could not read the race logo.'))
      reader.readAsDataURL(logo)
    }) : undefined
    const state = localState()
    const current = state.schedule.find((item) => item.id === event.id)
    if (!current || (current.logoId ?? null) !== (event.logoId ?? null)) throw new Error('This race or logo changed. Reload the schedule and try again.')
    current.logoId = logo ? crypto.randomUUID() : null
    current.logoDataUrl = logoDataUrl
    saveLocal(state)
    return
  }
  const form = new FormData()
  form.set('previousLogo', event.logoId ?? '')
  if (logo) form.set('logo', logo, 'logo.webp')
  else form.set('removeLogo', 'true')
  const response = await adminFetch(gtAdminLogoUrl(event), { method: 'POST', body: form })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error ?? 'Could not update the race logo.')
  }
}

export function loadLocalGtSchedule(requestedSeason: string | null): GtSchedulePayload | null {
  if (!import.meta.env.DEV) return null
  const state = localState()
  const season = requestedSeason
    ? state.seasons.find((item) => item.id === requestedSeason && item.status !== 'draft')
    : state.seasons.find((item) => item.status === 'active')
  if (!season) return null
  const events = state.schedule.filter(event => event.seasonId === season.id)
  const resultKeys = new Set(events.flatMap(event => (state.results[event.id] ?? []).map(row => row.classKey)))
  const classes = visibleGtClasses(state.classes[season.id] ?? gtClassesForSeason(state, season.id), resultKeys)
  const schedule = state.schedule.filter((event) => event.seasonId === season.id).map((event) => {
    const rows = event.status === 'completed' ? state.results[event.id] ?? [] : []
    const honors = Object.fromEntries(classes.map(({ key }) => {
      const classRows = rows.filter((row) => row.classKey === key)
      const winner = classRows.find((row) => row.classPosition === 1)
      const pole = classRows.find((row) => row.pole)
      return [key, { winner: winner && { name: winner.driver }, pole: pole && { name: pole.driver } }]
    }))
    const { id, round, date, track, trackConfig, laps, format, status, logoId, logoDataUrl } = event
    return { eventId: id, round, date, track, trackConfig, laps, format, status, logoId, logoDataUrl, honors }
  })
  return { season, classes, schedule }
}

export function loadLocalGtPublic(): GtPublicData | null {
  if (!import.meta.env.DEV) return null
  const state = localState()
  const requestedSeason = new URLSearchParams(window.location.search).get('season')
  const season = requestedSeason
    ? state.seasons.find((item) => item.id === requestedSeason && item.status !== 'draft')
    : state.seasons.find((item) => item.status === 'active')
  if (!season) return null
  const seasonEvents = state.schedule
    .filter((item) => item.seasonId === season.id)
    .sort((a, b) => a.round - b.round)
  const rows = seasonEvents.flatMap((event) =>
    (state.results[event.id] ?? []).map((row) => ({ ...row, event })),
  )
  const completedEvents = seasonEvents.filter((event) => event.status === 'completed')
  const standings = {} as GtPublicData['standings']
  const teamStandings = {} as GtPublicData['teamStandings']
  const classes = visibleGtClasses(state.classes[season.id] ?? gtClassesForSeason(state, season.id), new Set(rows.map(row => row.classKey)))
  classes.forEach(({ key }) => {
    const drivers = new Map<string, Record<string, string | number>>()
    const teams = new Map<string, Record<string, string | number>>()
    rows
      .filter((row) => row.classKey === key)
      .forEach((row) => {
        const driverKey = row.customerId ? `id:${row.customerId}` : row.driver
        const item = drivers.get(driverKey) ?? {
          driver: row.driver,
          car: row.car,
          team: row.team || '—',
          points: 0,
          starts: 0,
          wins: 0,
          podiums: 0,
        }
        item.car = row.car
        item.team = row.team || '—'
        item.points = Number(item.points) + row.total
        item.starts = Number(item.starts) + 1
        item.wins = Number(item.wins) + (row.classPosition === 1 ? 1 : 0)
        item.podiums = Number(item.podiums) + (row.classPosition <= 3 ? 1 : 0)
        drivers.set(driverKey, item)
        if (row.team) {
          const team = teams.get(row.team) ?? {
            driver: row.team,
            car: row.car,
            points: 0,
            starts: 0,
            wins: 0,
            podiums: 0,
            drivers: '',
          }
          team.points = Number(team.points) + row.total
          team.starts = Number(team.starts) + 1
          team.wins = Number(team.wins) + (row.classPosition === 1 ? 1 : 0)
          team.podiums = Number(team.podiums) + (row.classPosition <= 3 ? 1 : 0)
          const teamDrivers = String(team.drivers || '').split(', ').filter(Boolean)
          if (!teamDrivers.includes(row.driver)) team.drivers = [...teamDrivers, row.driver].sort().join(', ')
          teams.set(row.team, team)
        }
      })
    const dropsEnabled = Number(season.dropWeeks) > 0 && completedEvents.some((event) => event.round >= Number(season.dropStartRound))
    drivers.forEach((item, driverKey) => {
      item.rawPoints = item.points
      item.drops = '—'
      if (!dropsEnabled) return
      const driverRows = rows.filter((row) => row.classKey === key && (row.customerId ? `id:${row.customerId}` : row.driver) === driverKey)
      const pointsByEvent = new Map(driverRows.map((row) => [row.event.id, row.total]))
      const selected = completedEvents
        .map((event) => ({ round: event.round, points: pointsByEvent.get(event.id) ?? 0 }))
        .sort((a, b) => a.points - b.points || a.round - b.round)
        .slice(0, Math.min(Number(season.dropWeeks), completedEvents.length))
      const droppedPoints = selected.reduce((total, event) => total + event.points, 0)
      item.points = Number(item.points) - droppedPoints
      item.droppedPoints = droppedPoints
      item.drops = selected.map((event) => `R${event.round} (${event.points})`).join(', ')
    })
    const rank = (values: Map<string, Record<string, string | number>>) =>
      [...values.values()]
        .sort((a, b) => Number(b.points) - Number(a.points))
        .map((item, index) => ({ rank: index + 1, ...item }))
    standings[key] = rank(drivers)
    teamStandings[key] = rank(teams)
  })
  const schedule = seasonEvents.map((event) => {
    const results = rows.filter((row) => row.event.id === event.id)
    const winner = (key: GtClassKey) =>
      results.find((row) => row.classKey === key && row.classPosition === 1)?.driver ?? '—'
    return {
      eventId: event.id,
      round: event.round,
      date: event.date,
      track: event.track,
      format: event.format,
      winners: classes.flatMap(({ key, label }) => {
        const driver = winner(key)
        return driver === '—' ? [] : [{ classKey: key, label, driver }]
      }),
      am: winner('gt3-am'),
      pro: winner('gt3-pro'),
      gtp: winner('gtp'),
      state: event.status === 'completed' ? 'done' : 'upcoming',
    }
  })
  const next = schedule.find((event) => event.state === 'upcoming')
  if (next) next.state = 'next'
  const events = seasonEvents
    .filter((event) => event.status === 'completed')
    .map((event) => ({
      id: event.subsessionId ?? event.round,
      sourceEventId: event.id,
      label: `${event.track} — ${event.date}`,
      sessions: [
        {
          id: (event.subsessionId ?? event.round) * 10,
          label: 'Overall',
          rows: rows
            .filter((row) => row.event.id === event.id)
            .sort((a, b) => a.overallPosition - b.overallPosition)
            .map((row) => ({
              position: row.overallPosition,
              podiumPosition: row.classPosition,
              driver: row.driver,
              class: classes.find(({ key }) => key === row.classKey)?.label ?? row.classKey,
              car: row.car,
              start: row.start,
              interval: row.interval || '-',
              laps: row.laps,
              led: row.lapsLed,
              racePoints: row.racePoints,
              bonus: row.bonus,
              penalty: row.penalty,
              total: row.total,
              incidents: row.incidents,
              status: row.status,
              pole: row.pole ? 1 : 0,
              fastestLap: row.fastestLap ? 1 : 0,
            })),
        },
        ...classes.map(({ key, label }, index) => {
        const classRows = rows.filter((row) => row.event.id === event.id && row.classKey === key)
        const leader = classRows.find((row) => row.classPosition === 1)
        const fastest = Math.min(
          ...classRows.filter((row) => row.bestLapTime > 0).map((row) => row.bestLapTime),
        )
        return {
          id: (event.subsessionId ?? event.round) * 10 + index + 1,
          label,
          rows: classRows.map((row) => ({
            position: row.classPosition,
            driver: row.driver,
            car: row.car,
            start: row.start,
            interval: classInterval(row, leader),
            laps: row.laps,
            led: row.lapsLed,
            racePoints: row.racePoints,
            bonus: row.bonus,
            penalty: row.penalty,
            total: row.total,
            incidents: row.incidents,
            status: row.status,
            pole: row.pole ? 1 : 0,
            fastestLap: row.bestLapTime > 0 && row.bestLapTime === fastest ? 1 : 0,
          })),
        }
        }),
      ],
    }))
  return { season, classes, schedule, standings, teamStandings, events, source: 'in-house' }
}
