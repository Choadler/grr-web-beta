import { fetchJson } from './http.ts'
import { easternRaceTime } from '../utils/raceTime.ts'

export const cupTimezone = 'America/New_York'
export type CupEventStatus = 'scheduled' | 'postponed' | 'cancelled'
export type CupOverrideKey = 'eventName' | 'track' | 'date' | 'time' | 'distance' | 'description' | 'status'
export type CupOverrides = Partial<Record<CupOverrideKey, string>>

export type CupScheduleEvent = {
  eventId: string
  round: number
  eventName: string
  track: string
  date: string | null
  time: string
  distance: string | null
  description: string | null
  eventStatus: CupEventStatus
  status: CupEventStatus | 'completed'
  winner: string | null
  winnerId: number | null
  pole?: string | null
  poleProfilePhoto?: string | null
  carNumber?: string | null
  profilePhoto?: string | null
  logoId: string | null
  chase: number
}

export const cupStart = (event: Pick<CupScheduleEvent, 'date' | 'time'>) =>
  event.date ? easternRaceTime(event.date, event.time) : NaN

export function cupScheduleState(event: CupScheduleEvent, now: number) {
  if (event.status === 'completed') return 'Completed'
  if (event.eventStatus === 'cancelled') return 'Cancelled'
  if (event.eventStatus === 'postponed') return 'Postponed'
  if (!event.date) return 'Date TBD'
  return cupStart(event) <= now ? 'Awaiting results' : 'Upcoming'
}

export function groupCupEvents(events: CupScheduleEvent[]) {
  const sorted = [...events].sort((a, b) => (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99') ||
    a.time.localeCompare(b.time) || a.round - b.round)
  const months = new Map<string, CupScheduleEvent[]>()
  for (const event of sorted) {
    const month = event.date?.slice(0, 7) ?? 'TBD'
    const group = months.get(month) ?? []
    group.push(event)
    months.set(month, group)
  }
  return months
}

export const nextCupEvent = (events: CupScheduleEvent[], now: number) =>
  [...events].filter((event) => event.status !== 'completed' && event.eventStatus !== 'cancelled' && cupStart(event) > now)
    .sort((a, b) => cupStart(a) - cupStart(b) || a.round - b.round)[0]

export function loadCupSchedule(season: string | null, signal: AbortSignal) {
  const params = new URLSearchParams({ view: 'schedule' })
  if (season) params.set('season', season)
  return fetchJson('/api/cup?' + params, signal) as Promise<{
    season: { id: string; name: string; status: string }
    schedule: CupScheduleEvent[]
  }>
}

export const cupLogoUrl = (id: string) => '/api/cup-logo/' + encodeURIComponent(id)
export const cupResultsUrl = (season: string, eventId: string) =>
  '/pages/cup-latest-race-results?' + new URLSearchParams({ season, event: eventId })
