type RallySession = { key: string; role?: string; maxGridSize?: number; [key: string]: unknown }
type RallyResult = { sessionKey?: string; driverKey?: string; driverName?: string; [key: string]: unknown }
type RallyAdvancementRule = {
  id: string
  sourceSessionKeys: string[]
  destinationSessionKey: string
  criteria: 'finish-position' | 'cumulative-points' | 'qualifying-position' | 'combined-results' | 'manual'
  tiebreaker?: 'progression-points' | 'finish-position' | 'qualifying-position' | 'driver-name'
  eligiblePositions?: number[]
  manualDriverKeys?: string[]
  [key: string]: unknown
}

export function validateRaceFormat<T>(format: T): T
export function validateAdvancementRules(sessions: RallySession[], rules: RallyAdvancementRule[]): RallyAdvancementRule[]
export function calculateSessionPoints<T extends RallyResult>(session: RallySession, rows: T[], scoring: object): (T & {
  progressionPoints: number
  championshipPoints: number
  bonusPoints: number
  manualAdjustment: number
})[]
export function calculateEventPoints(sessions: RallySession[], results: RallyResult[], scoring: object): {
  driverKey: string
  driverName: string
  sessions: Record<string, { progressionPoints: number; championshipPoints: number; bonusPoints: number; manualAdjustment: number }>
  totalPoints: number
  eventStrategy: string
}[]
export function calculateAdvancement(sessions: RallySession[], rules: RallyAdvancementRule[], results: RallyResult[], options?: {
  randomSeeds?: Record<string, string>
  manualDrivers?: (RallyResult & { driverKey: string; driverName: string })[]
}): {
  assignments: Record<string, (RallyResult & { startingPosition: number; sourceSessionKey: string; sourcePosition: number | null; ruleId: string; randomSeed: string | null })[]>
  warnings: string[]
}
export function calculateStandings(eventPoints: { points: RallyResult[] }[], tiebreakers?: string[]): (RallyResult & { rank: number; points: number; eventsEntered: number })[]
