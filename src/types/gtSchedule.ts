import type { GtScheduledEvent, GtSeason } from './gtAdmin'

export type ScheduleDriver = { name: string; photo?: string | null }
export type GtClassHonors = { winner?: ScheduleDriver; pole?: ScheduleDriver }
export type GtScheduleEvent = Pick<GtScheduledEvent, 'round' | 'date' | 'track' | 'trackConfig' | 'laps' | 'format' | 'status' | 'logoId' | 'logoDataUrl'> & {
  official?: number | boolean
  eventId: string
  honors: Record<string, GtClassHonors>
}

export type GtSchedulePayload = {
  season: Pick<GtSeason, 'id' | 'name' | 'status' | 'raceTime' | 'timezone'>
  classes: { key: string; label: string }[]
  schedule: GtScheduleEvent[]
}
