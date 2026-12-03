import type { GtSchedulePayload } from '../types/gtSchedule'
import { loadLocalGtSchedule } from './gtAdmin'
import { fetchJson } from './http'

export const gtLogoUrl = (id: string) => '/api/gt-logo/' + encodeURIComponent(id)

export function loadGtSchedule(season: string | null, signal: AbortSignal): Promise<GtSchedulePayload> {
  const local = loadLocalGtSchedule(season)
  if (local) return Promise.resolve(local)
  const params = new URLSearchParams({ view: 'schedule', honors: '1' })
  if (season) params.set('season', season)
  return fetchJson('/api/gt?' + params, signal) as Promise<GtSchedulePayload>
}
