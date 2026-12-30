import { waitForRequest } from './http'
import { adminFetch } from './adminSession'
import {
  calculateAdvancement as calculateAdvancementEngine,
  calculateEventPoints as calculateEventPointsEngine,
  calculateSessionPoints as calculateSessionPointsEngine,
} from '../../functions/_shared/grrxRally.js'
import type { DataLoader, RaceEventsLoader, TableRow } from '../types/league'
import type {
  GrRxAdminState,
  GrRxEvent,
  GrRxPublicState,
  GrRxRaceFormat,
  GrRxRosterEntry,
  GrRxScoringConfig,
  GrRxSeason,
  GrRxSessionResult,
  GrRxTemplate,
} from '../types/grrxRally'

const localKey = 'grr-grrx-rally-admin-v1'
const emptyScoring: GrRxScoringConfig = { eventStrategy: 'cumulative', tables: {}, bonuses: [] }
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown) => String(value ?? '').trim()

type LocalState = {
  seasons: GrRxSeason[]
  rosters: Record<string, GrRxAdminState['roster']>
  formatTemplates: GrRxTemplate<GrRxRaceFormat>[]
  scoringTemplates: GrRxTemplate<GrRxScoringConfig>[]
  events: GrRxEvent[]
  sportingCode: string
  advancementWarnings?: string[]
}

function readLocal(): LocalState {
  try {
    const saved = localStorage.getItem(localKey)
    if (saved) return { seasons: [], rosters: {}, formatTemplates: [], scoringTemplates: [], events: [], sportingCode: '', ...JSON.parse(saved) as Partial<LocalState> }
  } catch { /* A corrupt local draft starts from an empty local league. */ }
  return { seasons: [], rosters: {}, formatTemplates: [], scoringTemplates: [], events: [], sportingCode: '' }
}

function saveLocal(state: LocalState) {
  localStorage.setItem(localKey, JSON.stringify(state))
}

function selectAdminState(state: LocalState, seasonId?: string, eventId?: string): GrRxAdminState {
  const season = state.seasons.find((item) => item.id === seasonId) ?? state.seasons.find((item) => item.status === 'active') ?? state.seasons[0] ?? null
  const selectedEvent = eventId ? state.events.find((event) => event.id === eventId) ?? null : null
  return {
    seasons: state.seasons,
    season,
    roster: season ? state.rosters[season.id] ?? [] : [],
    events: state.events.filter((event) => !season || event.seasonId === season.id).map((event) => {
      const summary = { ...event } as Record<string, unknown>
      for (const key of ['format', 'scoring', 'sessions', 'entries', 'results', 'eventPoints']) delete summary[key]
      return summary as GrRxAdminState['events'][number]
    }),
    formatTemplates: state.formatTemplates,
    scoringTemplates: state.scoringTemplates,
    selectedEvent,
    sportingCode: state.sportingCode,
    advancementWarnings: state.advancementWarnings,
  }
}

function summarizeEvent(event: GrRxEvent) {
  const primaries = event.sessions.filter((session) => session.primaryEvent)
  const finals = primaries.length ? primaries : event.sessions.filter((session) => session.role === 'feature')
  const winners = finals.flatMap((session) => {
    const winner = event.results.find((row) => row.sessionKey === session.key && Number(row.finishPosition) === 1)
    return winner ? [{ session: session.name, driver: winner.driverName }] : []
  })
  return winners
}

function localPublic(state: LocalState, seasonId?: string): GrRxPublicState | null {
  const season = state.seasons.find((item) => item.id === seasonId) ?? state.seasons.find((item) => item.status === 'active') ?? state.seasons[0]
  if (!season) return null
  const events = state.events.filter((event) => event.seasonId === season.id)
  const schedule = events.map((event) => {
    const winners = summarizeEvent(event)
    return { ...event, eventId: event.id, winner: winners.length === 1 ? winners[0].driver : '—', winners,
      resultsUrl: `/grrx-rally/results?event=${encodeURIComponent(event.id)}&season=${encodeURIComponent(season.id)}` }
  })
  const scoredEvents = events.filter((event) => ['provisional', 'official'].includes(event.status))
  const standings = new Map<string, GrRxPublicState['standings'][number]>()
  for (const event of scoredEvents) {
    for (const point of event.eventPoints) {
      const row = standings.get(point.driverKey) ?? { rank: 0, driverKey: point.driverKey, driverName: point.driverName, points: 0, eventsEntered: 0, featureStarts: 0, featureWins: 0, heatWins: 0, podiums: 0, poles: 0, fastestLaps: 0 }
      row.points += point.totalPoints
      row.eventsEntered += 1
      standings.set(point.driverKey, row)
    }
    for (const session of event.sessions) {
      for (const result of event.results.filter((item) => item.sessionKey === session.key)) {
        const row = standings.get(result.driverKey)
        if (!row) continue
        if (result.fastestLap) row.fastestLaps += 1
        if (session.role === 'heat' && Number(result.finishPosition) === 1) row.heatWins += 1
        if (session.role === 'qualifying' && Number(result.startPosition) === 1) row.poles += 1
        if ((session.primaryEvent || session.role === 'feature') && result.finishPosition) {
          row.featureStarts += 1
          if (result.finishPosition === 1) row.featureWins += 1
          if (result.finishPosition <= 3) row.podiums += 1
        }
      }
    }
  }
  const sortedStandings = [...standings.values()].sort((a, b) => b.points - a.points || b.featureWins - a.featureWins || a.driverName.localeCompare(b.driverName))
    .map((row, index) => ({ ...row, rank: index + 1 }))
  const publicEvents = scoredEvents.map((event) => ({
    id: event.id,
    sourceEventId: event.id,
    eventId: event.id,
    seasonId: event.seasonId,
    round: event.round,
    name: event.name,
    track: event.track,
    trackConfig: event.trackConfig,
    date: event.date,
    time: event.time,
    timezone: event.timezone,
    raceType: event.raceType,
    status: event.status,
    description: event.description,
    format: event.format,
    scoringStrategy: event.scoring.eventStrategy,
    winners: summarizeEvent(event),
    winner: summarizeEvent(event).length === 1 ? summarizeEvent(event)[0].driver : '—',
    sessions: event.sessions.map((session, index) => ({
      id: session.key,
      key: session.key,
      label: session.name,
      role: session.role,
      order: index + 1,
      status: session.status,
      maxGridSize: session.maxGridSize,
      laps: session.laps,
      durationMinutes: session.durationMinutes,
      primaryEvent: Boolean(session.primaryEvent),
      rows: event.results.filter((row) => row.sessionKey === session.key).map((row) => {
        const outgoing = event.format.advancementRules.filter((rule) => rule.sourceSessionKeys.includes(session.key))
        const destinations = [...new Set(outgoing.filter((rule) => event.entries.some((entry) => entry.sessionKey === rule.destinationSessionKey && entry.driverKey === row.driverKey))
          .map((rule) => event.sessions.find((item) => item.key === rule.destinationSessionKey)?.name ?? rule.destinationSessionKey))]
        const outcomesResolved = outgoing.length > 0 && outgoing.every((rule) => {
          const destination = event.sessions.find((item) => item.key === rule.destinationSessionKey)
          return event.entries.some((entry) => entry.sessionKey === rule.destinationSessionKey) || destination?.status === 'complete' || destination?.status === 'cancelled'
        })
        return {
        position: row.finishPosition ?? null,
        driver: row.driverName,
        driverKey: row.driverKey,
        start: row.startPosition ?? null,
        laps: row.lapsCompleted,
        fastestLap: row.fastestLap,
        status: row.status,
        progressionPoints: row.progressionPoints ?? 0,
        championshipPoints: row.championshipPoints ?? 0,
        bonusPoints: row.bonusPoints ?? 0,
        adjustment: row.manualAdjustment ?? 0,
        total: row.championshipPoints ?? 0,
        advancementStatus: destinations.length ? 'advancing' as const : outcomesResolved ? 'eliminated' as const : null,
        advancesTo: destinations,
      }}),
    })),
    eventPoints: event.eventPoints.map((point) => ({ ...point, driver: point.driverName })),
  }))
  return { season, seasons: state.seasons.filter((item) => item.status !== 'draft'), sportingCode: state.sportingCode, schedule, standings: sortedStandings, events: publicEvents }
}

async function localMutation(body: Record<string, unknown>) {
  const state = readLocal()
  const action = String(body.action ?? '')
  if (action !== 'applyAdvancement') state.advancementWarnings = []
  const id = () => crypto.randomUUID()
  if (action === 'saveSportingCode') {
    state.sportingCode = text(body.content).slice(0, 50000)
  } else if (action === 'saveSeason') {
    const item = asRecord(body.season)
    const seasonId = text(item.id) || id()
    if (item.status === 'active') state.seasons = state.seasons.map((season) => season.id !== seasonId && season.status === 'active' ? { ...season, status: 'archived' } : season)
    const season: GrRxSeason = { id: seasonId, name: text(item.name), year: text(item.year), startDate: text(item.startDate), endDate: text(item.endDate),
      status: (item.status as GrRxSeason['status']) ?? 'draft', isComplete: Boolean(item.isComplete),
      defaultFormatTemplateId: text(item.defaultFormatTemplateId) || null, defaultScoringTemplateId: text(item.defaultScoringTemplateId) || null }
    const existing = state.seasons.findIndex((entry) => entry.id === season.id)
    if (existing >= 0) state.seasons[existing] = season
    else {
      state.seasons.unshift(season)
      if (text(body.copyRosterFrom)) state.rosters[season.id] = clone(state.rosters[text(body.copyRosterFrom)] ?? []).map((entry) => ({ ...entry, id: id(), seasonId: season.id }))
    }
  } else if (action === 'saveRosterEntry') {
    const entry = asRecord(body.entry)
    const seasonId = text(entry.seasonId)
    const name = text(entry.driverName)
    const customerId = entry.customerId == null || entry.customerId === '' ? null : Number(entry.customerId)
    const driverKey = customerId != null ? String(customerId) : text(entry.driverKey) || `name:${name.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ')}`
    if (!state.rosters[seasonId]) state.rosters[seasonId] = []
    const list = state.rosters[seasonId]
    const old = list.find((row) => row.driverKey === driverKey)
    const value = { id: old?.id ?? id(), seasonId, driverKey, driverName: name, customerId, active: entry.active !== false }
    if (old) Object.assign(old, value)
    else list.push(value)
  } else if (action === 'saveFormatTemplate') {
    const template = asRecord(body.template) as unknown as GrRxTemplate<GrRxRaceFormat>
    const value = { ...template, id: text(template.id) || id(), config: clone(template.config), archived: Boolean(template.archived) }
    const index = state.formatTemplates.findIndex((row) => row.id === value.id)
    if (index >= 0) state.formatTemplates[index] = value
    else state.formatTemplates.push(value)
  } else if (action === 'saveScoringTemplate') {
    const template = asRecord(body.template) as unknown as GrRxTemplate<GrRxScoringConfig>
    const value = { ...template, id: text(template.id) || id(), config: clone(template.config), archived: Boolean(template.archived) }
    const index = state.scoringTemplates.findIndex((row) => row.id === value.id)
    if (index >= 0) state.scoringTemplates[index] = value
    else state.scoringTemplates.push(value)
  } else if (action === 'saveEvent') {
    const item = asRecord(body.event)
    const eventId = text(item.id) || id()
    const prior = state.events.find((event) => event.id === eventId)
    const formatTemplate = state.formatTemplates.find((template) => template.id === text(item.formatTemplateId))
    const standardFormat: GrRxRaceFormat = {
      raceType: 'standard',
      sessions: [{ key: 'race', name: 'Race', role: 'feature', order: 1, maxGridSize: 40, scoringMode: 'championship', primaryEvent: true }],
      advancementRules: [],
    }
    const format = clone((item.format as GrRxRaceFormat | undefined) ?? formatTemplate?.config ?? standardFormat)
    if (prior && prior.results.length && JSON.stringify(prior.format) !== JSON.stringify(format)) throw new Error('This event has results. Its session format cannot be changed.')
    const scoringTemplate = state.scoringTemplates.find((template) => template.id === text(item.scoringTemplateId))
    const scoring = clone((item.scoring as GrRxScoringConfig | undefined) ?? scoringTemplate?.config ?? emptyScoring)
    const sessions = format.sessions.map((session) => ({ ...session, status: prior?.sessions.find((existing) => existing.key === session.key)?.status ?? 'scheduled' as const }))
    const event: GrRxEvent = { id: eventId, seasonId: text(item.seasonId), round: Number(item.round) || 1, name: text(item.name), track: text(item.track),
      trackConfig: text(item.trackConfig), date: text(item.date), time: text(item.time), timezone: text(item.timezone) || 'America/New_York',
      raceType: (item.raceType as GrRxEvent['raceType']) ?? 'standard', status: prior?.status ?? 'scheduled', description: text(item.description),
      formatTemplateId: text(item.formatTemplateId), scoringTemplateId: text(item.scoringTemplateId), format, scoring, sessions,
      entries: prior?.entries ?? [], results: prior?.results ?? [], eventPoints: prior?.eventPoints ?? [] }
    if (prior) Object.assign(prior, event)
    else state.events.push(event)
  } else if (action === 'saveSessionEntries') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const entries = Array.isArray(body.entries) ? body.entries as GrRxEvent['entries'] : []
    const session = event.sessions.find((row) => row.key === text(body.sessionKey))
    if (!session) throw new Error('That session no longer exists.')
    if (entries.length > session.maxGridSize) throw new Error('The assigned drivers exceed this session’s grid size.')
    if (new Set(entries.map((row) => row.driverKey)).size !== entries.length) throw new Error('A driver can only be assigned once to a session.')
    const positions = entries.map((entry, index) => Number(entry.startingPosition) || index + 1)
    if (positions.some((position) => !Number.isInteger(position) || position < 1 || position > session.maxGridSize) || new Set(positions).size !== positions.length) throw new Error('Session starting positions must be unique and within the configured grid size.')
    const roster = new Set((state.rosters[event.seasonId] ?? []).filter((row) => row.active).map((row) => row.driverKey))
    if (entries.some((row) => !roster.has(row.driverKey))) throw new Error('Session assignments must use drivers on this season’s active roster.')
    event.entries = event.entries.filter((row) => row.sessionKey !== text(body.sessionKey)).concat(entries.map((entry) => ({ ...entry, sessionKey: text(body.sessionKey) })))
    if (body.confirmReplaceResults) event.results = event.results.filter((row) => row.sessionKey !== text(body.sessionKey))
  } else if (action === 'saveSessionResults') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    const sessionKey = text(body.sessionKey)
    const results = Array.isArray(body.results) ? body.results as GrRxSessionResult[] : []
    const session = event.sessions.find((row) => row.key === sessionKey)
    if (!session) throw new Error('That session no longer exists.')
    if (results.length > session.maxGridSize) throw new Error('The result list exceeds this session’s grid size.')
    if (new Set(results.map((row) => row.driverKey)).size !== results.length) throw new Error('A driver can only have one result in a session.')
    if (results.some((row) => !['finished', 'dns', 'dnf', 'dq', 'dnq', 'withdrawn', 'eliminated'].includes(String(row.status ?? 'finished').toLowerCase()))) throw new Error('A result has an unsupported driver status.')
    if (results.some((row) => String(row.status ?? 'finished').toLowerCase() === 'finished' && (row.finishPosition == null || Number(row.finishPosition) < 1))) throw new Error('Enter a finishing position for every classified driver.')
    if (results.some((row) => [row.finishPosition, row.startPosition].some((position) => position != null && (!Number.isInteger(Number(position)) || Number(position) < 1 || Number(position) > session.maxGridSize)))) throw new Error('Session positions must be within the configured grid size.')
    if (results.some((row) => !Number.isInteger(Number(row.lapsCompleted ?? 0)) || Number(row.lapsCompleted ?? 0) < 0)) throw new Error('Enter a valid completed lap count for each driver.')
    const roster = new Map((state.rosters[event.seasonId] ?? []).filter((row) => row.active).map((row) => [row.driverKey, row]))
    if (results.some((row) => !roster.has(row.driverKey))) throw new Error('Results can only be entered for drivers on this season’s active roster.')
    if (event.results.some((row) => row.sessionKey === sessionKey) && body.confirmReplaceResults !== true) throw new Error('Confirm replacing the existing session classification.')
    event.results = event.results.filter((row) => row.sessionKey !== sessionKey)
    for (const result of results) {
      const driver = roster.get(result.driverKey)!
      result.driverName = driver.driverName
      result.sessionKey = sessionKey
    }
    event.results.push(...results)
    event.sessions = event.sessions.map((session) => session.key === sessionKey ? { ...session, status: 'complete' } : session)
    event.status = 'provisional'
    recalculateLocalEvent(event)
  } else if (action === 'setSessionStatus') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    event.sessions = event.sessions.map((session) => session.key === text(body.sessionKey) ? { ...session, status: body.status as GrRxEvent['sessions'][number]['status'] } : session)
  } else if (action === 'saveManualAdvancement') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    const ruleId = text(body.ruleId)
    if (!event) throw new Error('That GRRx Rally event no longer exists.')
    const rule = event.format.advancementRules.find((item) => item.id === ruleId && item.criteria === 'manual')
    const keys = Array.isArray(body.driverKeys) ? [...new Set(body.driverKeys.filter((key): key is string => typeof key === 'string'))] : []
    if (!rule || keys.some((key) => !(state.rosters[event.seasonId] ?? []).some((driver) => driver.active && driver.driverKey === key))) throw new Error('Choose drivers from the active season roster for this manual advancement rule.')
    rule.manualDriverKeys = keys
  } else if (action === 'applyAdvancement') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    event.format.advancementRules = event.format.advancementRules.map((rule) => rule.gridMethod === 'random' && !rule.randomSeed ? { ...rule, randomSeed: id() } : rule)
    const result = calculateAdvancementLocal(event, state.rosters[event.seasonId] ?? [])
    state.advancementWarnings = result.warnings
    for (const [sessionKey, drivers] of Object.entries(result.assignments)) {
      if (event.results.some((row) => row.sessionKey === sessionKey) && body.confirmReplaceResults !== true) throw new Error('The destination session has results. Confirm replacing them first.')
      const additions: GrRxEvent['entries'] = drivers.flatMap((driver) => driver.driverKey && driver.driverName
        ? [{ sessionKey, driverKey: driver.driverKey, driverName: driver.driverName, startingPosition: driver.startingPosition, assignmentSource: 'advancement' }]
        : [])
      event.entries = event.entries.filter((row) => row.sessionKey !== sessionKey).concat(additions)
      if (body.confirmReplaceResults) event.results = event.results.filter((row) => row.sessionKey !== sessionKey)
    }
  } else if (action === 'recalculateEvent') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    if (event.status === 'official' && body.confirmOfficialRecalculation !== true) throw new Error('Confirm reopening the official event for recalculation.')
    recalculateLocalEvent(event)
    if (event.status === 'official') event.status = 'provisional'
  } else if (action === 'saveManualAdjustment') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    const point = event?.eventPoints.find((row) => row.driverKey === text(body.driverKey))
    const reason = text(body.reason)
    const amount = Number(body.points ?? 0)
    if (!event || !point || !reason || !Number.isFinite(amount)) throw new Error('Recalculate the event and enter a valid amount and reason for the event adjustment.')
    point.totalPoints = point.totalPoints - Number(point.eventAdjustment ?? 0) + amount
    point.eventAdjustment = amount
    point.adjustmentReason = reason
  } else if (action === 'setEventStatus') {
    const event = state.events.find((row) => row.id === text(body.eventId))
    if (!event) throw new Error('That event no longer exists.')
    if (body.status === 'official' && event.sessions.some((session) => !['complete', 'cancelled'].includes(session.status))) throw new Error('Complete or cancel every session before making the event official.')
    event.status = body.status as GrRxEvent['status']
  } else throw new Error('Unknown GRRx Rally admin action.')
  saveLocal(state)
  return state
}

function recalculateLocalEvent(event: GrRxEvent) {
  const sessions = event.sessions
  const rows = sessions.flatMap((session) => calculateSessionPointsEngine(session, event.results.filter((row) => row.sessionKey === session.key), event.scoring)) as unknown as GrRxSessionResult[]
  event.results = rows
  const adjusted = calculateEventPointsEngine(sessions, rows, event.scoring) as unknown as GrRxEvent['eventPoints']
  event.eventPoints = adjusted.map((point) => {
    const previous = event.eventPoints.find((row) => row.driverKey === point.driverKey)
    point.eventAdjustment = previous?.eventAdjustment ?? 0
    point.totalPoints += point.eventAdjustment
    return point
  })
}

function calculateAdvancementLocal(event: GrRxEvent, roster: GrRxRosterEntry[] = []) {
  return calculateAdvancementEngine(event.sessions, event.format.advancementRules ?? [], event.results, { manualDrivers: roster.filter((driver) => driver.active).map((driver) => ({ driverKey: driver.driverKey, driverName: driver.driverName })) })
}

async function localAdminState(seasonId?: string, eventId?: string) {
  return selectAdminState(readLocal(), seasonId, eventId)
}

export async function loadGrRxRallyAdmin(seasonId?: string, eventId?: string): Promise<GrRxAdminState> {
  if (import.meta.env.DEV) return localAdminState(seasonId, eventId)
  const params = new URLSearchParams()
  if (seasonId) params.set('season', seasonId)
  if (eventId) params.set('event', eventId)
  const response = await adminFetch(`/admin/api/grrx-rally${params.size ? `?${params}` : ''}`, { headers: { Accept: 'application/json' } })
  const payload = await response.json().catch(() => ({})) as GrRxAdminState & { error?: string }
  if (!response.ok) throw new Error(payload.error || 'Could not load GRRx Rally administration.')
  return payload
}

export async function mutateGrRxRallyAdmin(body: Record<string, unknown>, seasonId?: string, eventId?: string): Promise<GrRxAdminState> {
  if (import.meta.env.DEV) {
    await localMutation(body)
    return localAdminState(seasonId, eventId)
  }
  const params = new URLSearchParams()
  if (seasonId) params.set('season', seasonId)
  if (eventId) params.set('event', eventId)
  const response = await adminFetch(`/admin/api/grrx-rally${params.size ? `?${params}` : ''}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({})) as GrRxAdminState & { error?: string; advancement?: { warnings?: string[] } }
  if (!response.ok) throw new Error(payload.error || 'The GRRx Rally update failed.')
  return { ...payload, advancementWarnings: payload.advancement?.warnings ?? payload.advancementWarnings }
}

export async function loadGrRxRally(signal: AbortSignal, seasonId?: string): Promise<GrRxPublicState> {
  if (import.meta.env.DEV) {
    const payload = localPublic(readLocal(), seasonId)
    if (!payload) throw new Error('GRRx Rally does not have a public season yet.')
    return payload
  }
  const params = seasonId ? `?season=${encodeURIComponent(seasonId)}` : ''
  const response = await fetch(`/api/grrx-rally${params}`, { signal, headers: { Accept: 'application/json' } })
  const payload = await response.json().catch(() => ({})) as GrRxPublicState & { error?: string }
  if (!response.ok) throw new Error(payload.error || 'GRRx Rally data is temporarily unavailable.')
  return payload
}

export async function loadGrRxSportingCode(signal: AbortSignal): Promise<string> {
  if (import.meta.env.DEV) return readLocal().sportingCode
  const response = await fetch('/api/grrx-rally?view=rules', { signal, headers: { Accept: 'application/json' } })
  const payload = await response.json().catch(() => ({})) as { sportingCode?: string; error?: string }
  if (!response.ok) throw new Error(payload.error || 'The GRRx Rally Sporting Code is temporarily unavailable.')
  return typeof payload.sportingCode === 'string' ? payload.sportingCode : ''
}

// The home countdown and leaders read the same public season. Share only
// concurrent loads and allow either panel to unmount without cancelling its peer.
const pendingSummaries = new Map<string, Promise<GrRxPublicState>>()
function loadRallySummary(signal: AbortSignal, seasonId?: string) {
  const key = seasonId ?? ''
  let request = pendingSummaries.get(key)
  if (!request) {
    request = loadGrRxRally(AbortSignal.timeout(15_000), seasonId)
      .finally(() => pendingSummaries.delete(key))
    pendingSummaries.set(key, request)
  }
  return waitForRequest(request, signal)
}

export const grrxStandings: DataLoader = async (signal) => {
  const seasonId = typeof window === 'undefined' ? undefined : new URLSearchParams(window.location.search).get('season') ?? undefined
  let payload: GrRxPublicState
  try { payload = await loadRallySummary(signal, seasonId) }
  catch (error) {
    if (error instanceof Error && error.message === 'GRRx Rally has no public season yet.') return { rows: [], label: 'GRRx Rally', emptyMessage: 'A Rally season has not been published yet.' }
    throw error
  }
  const rows: TableRow[] = payload.standings.map((row) => ({ rank: row.rank, driver: row.driverName, points: row.points,
    starts: row.eventsEntered, featureStarts: row.featureStarts, featureWins: row.featureWins, heatWins: row.heatWins,
    podiums: row.podiums, poles: row.poles, fastestLaps: row.fastestLaps }))
  const completed = payload.season.isComplete === true || Number(payload.season.isComplete) === 1
  const championship = completed && payload.standings[0]
    ? { seasonId: payload.season.id, seasonName: payload.season.name, isComplete: true, champions: [{ driver: payload.standings[0].driverName, label: 'GRRx Rally Champion' }] }
    : undefined
  return { rows, label: payload.season.name, emptyMessage: rows.length ? undefined : 'No championship results have been published for this season.', championship }
}

export const grrxSchedule: DataLoader = async (signal) => {
  const seasonId = typeof window === 'undefined' ? undefined : new URLSearchParams(window.location.search).get('season') ?? undefined
  let payload: GrRxPublicState
  try { payload = await loadRallySummary(signal, seasonId) }
  catch (error) {
    if (error instanceof Error && error.message === 'GRRx Rally has no public season yet.') return { label: 'GRRx Rally', emptyMessage: 'A Rally season has not been published yet.', rows: [] }
    throw error
  }
  return { label: payload.season.name, emptyMessage: payload.schedule.length ? undefined : 'No events have been scheduled for this season.', rows: payload.schedule.map((event) => ({
    round: event.round, name: event.name, eventName: event.name, track: event.track, date: event.date, time: event.time ?? '',
    trackConfig: event.trackConfig ?? '', raceType: event.raceType, formatSummary: event.format.sessions.map((session) => session.name).join(' → '),
    status: event.status, winner: event.winner, resultsUrl: event.resultsUrl,
  })) }
}

export const grrxRaceEvents: RaceEventsLoader = async (signal) => {
  const seasonId = typeof window === 'undefined' ? undefined : new URLSearchParams(window.location.search).get('season') ?? undefined
  const payload = await loadGrRxRally(signal, seasonId)
  const events = payload.events.map((event, eventIndex) => ({
    id: eventIndex + 1, sourceEventId: event.id, label: `${event.name} · ${event.track} · ${event.date}`,
    track: event.track, date: event.date,
    sessions: event.sessions.map((session, sessionIndex) => ({
      id: sessionIndex + 1,
      label: session.label,
      rows: session.rows.map((row) => ({ position: row.position ?? 0, driver: row.driver, start: row.start ?? 0, laps: row.laps ?? 0,
        progressionPoints: row.progressionPoints ?? 0, championshipPoints: row.championshipPoints ?? 0, bonus: row.bonusPoints ?? 0,
        total: row.championshipPoints ?? 0, status: row.status, fastestLap: row.fastestLap ? 1 : 0 })),
    })),
  }))
  return { events, season: payload.season.name, defaultEventIndex: Math.max(0, events.length - 1) }
}
