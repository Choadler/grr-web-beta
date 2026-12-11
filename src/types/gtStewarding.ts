export const decisionLabels = {
  time: 'Time penalty',
  dsq: 'Disqualification',
  points: 'Championship points deduction',
  reprimand: 'Reprimand',
  warning: 'Warning',
  no_action: 'No further action',
  served: 'Penalty served during session',
  other: 'Other',
}
export type DecisionKind = keyof typeof decisionLabels
export type Steward = { name: string; column: number; active: boolean }
export type DecisionFields = {
  ticket: string
  driverKey: string
  kind: DecisionKind
  amount: number
  from: string
  to: string
  issuedAt: string
  incidentTime: string
  session: string
  fact: string
  infringement: string
  rule: string
  reason: string
  details: string
  stewards: string[]
}
export type DecisionDocument = Omit<DecisionFields, 'stewards'> & {
  stewards: Pick<Steward, 'name' | 'column'>[]
  eventId: string
  seasonId: string
  season: string
  round: number
  track: string
  configuration: string
  raceDate: string
  sponsor: string
  driver: string
  team: string
  classKey: string
  classLabel: string
  carNumber: string
  decision: string
}
export type PrivateInfo = { notes: string; replay: string; video: string; appeal: string }
export type Decision = {
  id: string
  status: string
  revision: number
  document: DecisionDocument
  privateInfo?: PrivateInfo
  updatedAt?: string
  publishedAt?: string
}
export type ClassificationRow = {
  id: number
  key: string
  driver: string
  team: string
  classKey: string
  classLabel?: string
  carNumber: string
  classPosition: number | null
  overallPosition: number | null
  timeSeconds?: number
  deduction?: number
  racePoints: number
  bonus: number
  total: number
  status: string
}
export type StandingChange = {
  type: string
  group: string
  name: string
  from?: { points: number; rank: number; drops?: string; wins: number; podiums: number }
  to: { points: number; rank: number; drops?: string; wins: number; podiums: number }
}
export type Impact = {
  current: ClassificationRow[]
  proposed: ClassificationRow[]
  changes: StandingChange[]
  championshipChange: boolean
}
export type StewardSettings = {
  roster: Steward[]
  sponsor: string
  announcements: Record<string, boolean>
  version: number
}
export type StewardEvent = {
  id: string
  seasonId: string
  seasonName: string
  track: string
  configuration: string
  raceDate: string
  round: number
  official: number
  version: number
}
export type RaceReview = {
  event: StewardEvent
  imported: ClassificationRow[]
  original: ClassificationRow[]
  current: ClassificationRow[]
  decisions: Decision[]
  settings: StewardSettings
  audit: {
    id: number
    created_at: string
    action: string
    actor: string
    reason: string
    details: string
  }[]
  deliveries: { id: string; status: string; error: string }[]
  appeals: { id: string; decision_id: string; statement: string; status: string; outcome: string }[]
  evidence: { id: string; decision_id: string; filename: string; public: number }[]
}
export type RaceSummary = {
  id: string
  round: number
  track: string
  official: number
  decisions: number
  penalized: number
  drafts: number
  pendingAppeals: number
  reopened: string | null
}
export type DecisionVersion = {
  revision: number
  status: string
  reason: string
  document: DecisionDocument
  createdAt: string
}
