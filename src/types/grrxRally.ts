export type GrRxRaceType = 'standard' | 'heat'
export type GrRxSessionRole = 'practice' | 'qualifying' | 'heat' | 'semifinal' | 'lcq' | 'consolation' | 'feature' | 'custom'
export type GrRxSessionStatus = 'scheduled' | 'in-progress' | 'complete' | 'cancelled'
export type GrRxEventStatus = 'scheduled' | 'in-progress' | 'awaiting-results' | 'provisional' | 'official' | 'cancelled'
export type GrRxScoringMode = 'championship' | 'progression' | 'both' | 'none'

export type GrRxAdvancementRule = {
  id: string
  sourceSessionKeys: string[]
  destinationSessionKey: string
  criteria: 'finish-position' | 'cumulative-points' | 'qualifying-position' | 'combined-results' | 'manual'
  maxAdvancing?: number
  perSourceLimit?: number
  eligiblePositions?: number[]
  priority?: number
  tiebreaker?: 'progression-points' | 'finish-position' | 'qualifying-position' | 'driver-name'
  gridMethod?: 'source-finish' | 'cumulative-points' | 'qualifying' | 'reverse' | 'alternating' | 'random' | 'manual'
  randomSeed?: string
  manualDriverKeys?: string[]
  manualGridDriverKeys?: string[]
}

export type GrRxFormatSession = {
  key: string
  name: string
  role: GrRxSessionRole
  order: number
  maxGridSize: number
  laps?: number | null
  durationMinutes?: number | null
  scoringMode: GrRxScoringMode
  scoringOverride?: { table?: GrRxScoringTable }
  primaryEvent?: boolean
}

export type GrRxRaceFormat = {
  raceType: GrRxRaceType
  sessions: GrRxFormatSession[]
  advancementRules: GrRxAdvancementRule[]
}

export type GrRxScoringTable = {
  positions: { position: number; points: number }[]
  defaultPoints: number
  statuses: Record<string, { mode: 'none' | 'fixed' | 'position'; points?: number }>
}

export type GrRxScoringConfig = {
  eventStrategy: 'cumulative' | 'feature-only' | 'best-session' | 'selected-sessions'
  selectedSessionKeys?: string[]
  tiebreakers?: string[]
  tables: Record<string, GrRxScoringTable>
  bonuses?: { id: string; name: string; condition: 'pole' | 'fastest-lap' | 'session-win' | 'participation' | 'manual'; points: number; role?: GrRxSessionRole; sessionKey?: string; enabled?: boolean }[]
}

export type GrRxSeason = {
  id: string
  name: string
  year?: string
  startDate?: string
  endDate?: string
  status: 'draft' | 'active' | 'archived'
  isComplete: boolean | number
  defaultFormatTemplateId?: string | null
  defaultScoringTemplateId?: string | null
}

export type GrRxRosterEntry = { id: string; seasonId: string; driverKey: string; customerId?: number | null; driverName: string; active: boolean }
export type GrRxTemplate<T> = { id: string; name: string; config: T; archived: boolean; raceType?: GrRxRaceType }

export type GrRxSessionResult = {
  id?: string
  sessionKey: string
  driverKey: string
  driverName: string
  customerId?: number | null
  startPosition?: number | null
  finishPosition?: number | null
  lapsCompleted: number
  fastestLap: boolean
  status: 'finished' | 'dns' | 'dnf' | 'dq' | 'dnq' | 'withdrawn' | 'eliminated'
  progressionPoints?: number
  championshipPoints?: number
  bonusPoints?: number
  manualAdjustment?: number
  bonusFlags?: string[]
  note?: string
}

export type GrRxEventPoints = {
  driverKey: string
  driverName: string
  totalPoints: number
  eventStrategy?: string
  eventAdjustment?: number
  adjustmentReason?: string
  sessions: Record<string, { progressionPoints: number; championshipPoints: number; bonusPoints: number; manualAdjustment: number }>
}

export type GrRxEvent = {
  id: string
  seasonId: string
  round: number
  name: string
  track: string
  trackConfig?: string | null
  date: string
  time?: string | null
  timezone: string
  raceType: GrRxRaceType
  status: GrRxEventStatus
  description?: string | null
  formatTemplateId?: string | null
  scoringTemplateId?: string | null
  format: GrRxRaceFormat
  scoring: GrRxScoringConfig
  sessions: (GrRxFormatSession & { status: GrRxSessionStatus })[]
  entries: { sessionKey: string; driverKey: string; driverName: string; customerId?: number | null; startingPosition?: number; assignmentSource: string }[]
  results: GrRxSessionResult[]
  eventPoints: GrRxEventPoints[]
}

export type GrRxAdminState = {
  seasons: GrRxSeason[]
  season: GrRxSeason | null
  roster: GrRxRosterEntry[]
  events: Omit<GrRxEvent, 'format' | 'scoring' | 'sessions' | 'entries' | 'results' | 'eventPoints'>[]
  formatTemplates: GrRxTemplate<GrRxRaceFormat>[]
  scoringTemplates: GrRxTemplate<GrRxScoringConfig>[]
  selectedEvent: GrRxEvent | null
  sportingCode: string
  advancementWarnings?: string[]
}

export type GrRxPublicState = {
  season: GrRxSeason
  seasons: GrRxSeason[]
  sportingCode: string
  schedule: {
    id: string; eventId: string; seasonId: string; round: number; name: string; track: string; trackConfig?: string | null; date: string; time?: string | null;
    timezone: string; raceType: GrRxRaceType; status: GrRxEventStatus; description?: string | null; format: GrRxRaceFormat;
    winner: string; winners: { session: string; driver: string }[]; resultsUrl: string
  }[]
  standings: { rank: number; driverKey: string; driverName: string; points: number; eventsEntered: number; featureStarts: number; featureWins: number; heatWins: number; podiums: number; poles: number; fastestLaps: number }[]
  events: {
    id: string; sourceEventId: string; eventId: string; seasonId: string; round: number; name: string; track: string; trackConfig?: string | null;
    date: string; time?: string | null; timezone: string; raceType: GrRxRaceType; status: GrRxEventStatus; description?: string | null;
    format: GrRxRaceFormat; scoringStrategy: string; winners: { session: string; driver: string }[]; winner: string;
    sessions: { id: string; key: string; label: string; role: GrRxSessionRole; order: number; status: GrRxSessionStatus; maxGridSize: number; laps?: number | null;
      durationMinutes?: number | null; primaryEvent: boolean; rows: { position: number | null; driver: string; driverKey: string; start: number | null;
        laps: number; fastestLap: boolean; status: string; progressionPoints: number; championshipPoints: number; bonusPoints: number; adjustment: number; total: number;
        advancementStatus?: 'advancing' | 'eliminated' | null; advancesTo?: string[] }[] }[];
    eventPoints: (GrRxEventPoints & { driver: string })[]
  }[]
}
