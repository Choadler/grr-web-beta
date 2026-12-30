export type GtClassKey = string
export type GtRaceFormat = 'standard' | 'endurance'
export type GtSeasonStatus = 'draft' | 'active' | 'archived'
export type GtSeasonClass = {
  key: GtClassKey
  label: string
  sortOrder: number
  retired?: boolean
  vehicleCategory?: 'GT3' | 'GTP' | null
  color?: string | null
}

export type GtSeason = {
  id: string
  name: string
  status: GtSeasonStatus
  isComplete: boolean
  raceTime: string
  timezone: string
  dropWeeks: number
  dropStartRound: number
  legacyRosterFallback?: number
}
export type GtPointsRule = { position: number; points: number }
export type GtPointsConfig = {
  positions: GtPointsRule[]
  poleBonus: number
  fastestLapBonus: number
  lapLedBonus: number
  mostLapsLedBonus: number
}
export type GtScheduledEvent = {
  id: string
  seasonId: string
  round: number
  date: string
  track: string
  trackConfig?: string
  laps: number
  format: GtRaceFormat
  status: 'scheduled' | 'completed'
  official?: number
  hasStewardingAdjustments?: number | boolean
  subsessionId?: number
  logoId?: string | null
  logoDataUrl?: string
}
export type GtDriverAssignment = {
  id?: number
  seasonId: string
  customerId: number
  driver: string
  classKey: GtClassKey
  team: string
  car: string
  active?: boolean
}
export type GtTeam = {
  id: string
  seasonId: string
  name: string
  classKey: GtClassKey
  car: string
  memberIds: number[]
  memberNames: string[]
}
export type GtImportedDriver = {
  customerId?: number
  driver: string
  overallPosition: number
  start: number
  interval: string
  laps: number
  lapsLed: number
  incidents: number
  status: string
  bestLapTime: number
  car: string
}
export type GtImportPreview = {
  subsessionId?: number
  track: string
  raceDate: string
  drivers: GtImportedDriver[]
  warnings: string[]
}
export type GtManagedResult = GtImportedDriver & {
  id?: number
  classKey: GtClassKey
  classPosition: number
  team: string
  pole: boolean
  fastestLap: boolean
  racePoints: number
  bonus: number
  penalty: number
  total: number
}
export type GtImportRecord = {
  id: string
  seasonId: string
  eventId: string
  subsessionId?: number
  filename: string
  importedAt: string
}
export type GtImportSource = GtImportRecord & {
  seasonName: string
  round: number
  track: string
  rawJson: unknown
}
export type GtAdminState = {
  storedRoster?: { assignments: GtDriverAssignment[]; teams: GtTeam[] }
  seasons: GtSeason[]
  classes: Record<string, GtSeasonClass[]>
  points: Record<string, Record<GtRaceFormat, GtPointsConfig>>
  schedule: GtScheduledEvent[]
  assignments: GtDriverAssignment[]
  teams: GtTeam[]
  results: Record<string, GtManagedResult[]>
  imports: GtImportRecord[]
}
export type GtPublicData = {
  season: GtSeason
  classes: GtSeasonClass[]
  schedule: Record<string, string | number | { classKey: string; label: string; driver: string }[]>[]
  standings: Record<GtClassKey, Record<string, string | number>[]>
  teamStandings: Record<GtClassKey, Record<string, string | number>[]>
  events: {
    id: number
    label: string
    sessions: { id: number; label: string; rows: Record<string, string | number>[] }[]
  }[]
  source: 'in-house'
}
