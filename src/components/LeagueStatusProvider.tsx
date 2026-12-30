import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { adminFetch } from '../services/adminSession'
import { LeagueStatusContext, type LeagueKey, type LeagueStatuses } from '../services/leagueStatus'

const initialStatuses: LeagueStatuses = { indycar: false, 'grrx-rally': true }
const storageKey = 'grr-league-status'
const adminEndpoint = '/admin/api/league-status'

function localStatuses(): LeagueStatuses {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? initialStatuses
  } catch {
    return initialStatuses
  }
}

export function LeagueStatusProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const admin = pathname === '/admin' || pathname.startsWith('/admin/')
  const [statuses, setStatuses] = useState(() => import.meta.env.DEV ? localStatuses() : initialStatuses)
  const [ready, setReady] = useState(import.meta.env.DEV)
  const [loadError, setLoadError] = useState(false)
  const revision = useRef(0)

  useEffect(() => {
    if (import.meta.env.DEV) return
    const controller = new AbortController()
    const refresh = async () => {
      const currentRevision = ++revision.current
      try {
        const request = admin ? adminFetch : fetch
        const response = await request(admin ? adminEndpoint : '/api/league-status', {
          signal: controller.signal, cache: 'no-store', headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error('Could not load league status.')
        const data = await response.json() as LeagueStatuses
        if (!data || typeof data !== 'object' || Array.isArray(data) || Object.values(data).some((active) => typeof active !== 'boolean')) {
          throw new Error('Invalid league status.')
        }
        if (controller.signal.aborted || currentRevision !== revision.current) return
        setStatuses(data)
        setReady(true)
        setLoadError(false)
      } catch {
        if (controller.signal.aborted || currentRevision !== revision.current) return
        setLoadError(true)
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('focus', refresh)
    }
  }, [admin])

  async function saveStatus(league: LeagueKey, active: boolean) {
    if (import.meta.env.DEV) {
      localStorage.setItem(storageKey, JSON.stringify({ ...localStatuses(), [league]: active }))
    } else {
      const response = await adminFetch(adminEndpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ league, active }),
      })
      if (!response.ok) throw new Error('Could not save league status.')
      const saved = await response.json()
      if (saved?.active !== active) throw new Error('Could not verify the saved league status.')
    }
    revision.current++
    setStatuses((current) => ({ ...current, [league]: active }))
  }

  return <LeagueStatusContext.Provider value={{
    isActive: (league) => statuses[league] ?? true, ready, loadError, saveStatus,
  }}>{children}</LeagueStatusContext.Provider>
}
