import type { DataLoader, TableRow } from '../types/league'

export type StandingsSource = { label?: string; loader: DataLoader }
export type StandingsGroup = { label?: string; rows: TableRow[]; emptyMessage?: string }

export function loadStandingsGroups(sources: StandingsSource[], signal: AbortSignal): Promise<StandingsGroup[]> {
  return Promise.all(sources.map(async ({ label, loader }) => {
    try {
      const { rows, emptyMessage } = await loader(signal)
      return { label, rows, emptyMessage: emptyMessage || 'No standings published yet.' }
    } catch {
      return { label, rows: [], emptyMessage: 'Standings temporarily unavailable.' }
    }
  }))
}
