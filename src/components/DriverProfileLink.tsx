import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchJson } from '../services/http'
import { driverKey } from '../services/driverComparisonStats'
import type { ComparisonSeries } from '../types/driverComparison'

export function DriverProfileLink({ name, series }: { name: string; series?: ComparisonSeries }) {
  if (!/[\p{L}]/u.test(name) || /^(?:tbd|n\/a|pending|not determined)$/i.test(name.trim())) return name
  const params = new URLSearchParams({ driver1: driverKey(name), profile: name })
  if (series) params.set('series', series)
  return <Link className="driver-profile-link" to={'/driver-history?' + params}>{name}</Link>
}

export function DriverProfileClaimStatus({ name, series, hasHistory }: {
  name: string; series: ComparisonSeries | 'all'; hasHistory: boolean
}) {
  const params = new URLSearchParams({ name, series }).toString()
  const [result, setResult] = useState<{ params: string; claimed: boolean | null }>()
  useEffect(() => {
    const controller = new AbortController()
    void fetchJson('/api/driver-profile?' + params, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ params, claimed: (data as { claimed: boolean | null }).claimed })
    }).catch(() => {})
    return () => controller.abort()
  }, [params])

  return <div className="driver-profile-status">
    {!hasHistory && <h2>{name}</h2>}
    {result?.params === params && <p>{result.claimed === null ? 'Multiple driver records match this name' : result.claimed ? 'Claimed driver profile' : 'Unclaimed driver profile'}</p>}
  </div>
}
