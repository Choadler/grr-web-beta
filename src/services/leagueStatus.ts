import { createContext, useContext } from 'react'
import type { GalleryLeague } from '../types/gallery'

export type LeagueKey = GalleryLeague
export type LeagueStatuses = Partial<Record<LeagueKey, boolean>>

export const LeagueStatusContext = createContext<{
  isActive: (league: LeagueKey) => boolean
  ready: boolean
  loadError: boolean
  saveStatus: (league: LeagueKey, active: boolean) => Promise<void>
} | null>(null)

export function useLeagueStatus() {
  const status = useContext(LeagueStatusContext)
  if (!status) throw new Error('LeagueStatusProvider is required.')
  return status
}
