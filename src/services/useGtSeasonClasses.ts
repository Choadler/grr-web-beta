import { useEffect, useState } from 'react'
import { loadLocalGtPublic } from './gtAdmin'
import { useSearchParams } from 'react-router-dom'

type SeasonClass = { key: string; label: string; color?: string | null }
const legacyClasses: SeasonClass[] = [
  { key: 'gt3-am', label: 'GT3 AM' }, { key: 'gt3-pro', label: 'GT3 Pro' }, { key: 'gtp', label: 'GTP' },
]

export function useGtSeasonClasses() {
  const [params] = useSearchParams()
  const season = params.get('season') || ''
  const [result, setResult] = useState<{ season: string; classes: SeasonClass[] }>()
  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ list: 'classes' })
    if (season) query.set('season', season)
    const preview = import.meta.env.DEV && loadLocalGtPublic()
    if (preview) {
      void Promise.resolve().then(() => { if (!controller.signal.aborted) setResult({ season, classes: preview.classes }) })
      return () => controller.abort()
    }
    fetch('/api/gt?' + query, { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(async response => {
        if (!response.ok) throw new Error('Class list unavailable')
        const { classes } = await response.json()
        if (!Array.isArray(classes) || !classes.every(item => typeof item?.key === 'string' && typeof item.label === 'string'))
          throw new Error('Invalid class list')
        if (!controller.signal.aborted) setResult({ season, classes })
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ season, classes: legacyClasses }) })
    return () => controller.abort()
  }, [season])
  return result?.season === season ? result.classes : undefined
}
