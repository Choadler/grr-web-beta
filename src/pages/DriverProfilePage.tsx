import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MemberDriverStats } from '../components/MemberDriverStats'
import { fetchJson } from '../services/http'
import type { DriverRecord } from '../services/memberAccount'

type PublicProfile = { name: string; claimed: boolean | null; records: DriverRecord[] }

export function DriverProfilePage() {
  const [params] = useSearchParams()
  const name = params.get('name')?.trim() ?? ''
  const series = params.get('series') ?? 'all'
  const query = new URLSearchParams({ name, series }).toString()
  const [result, setResult] = useState<{ query: string; profile?: PublicProfile }>()
  const current = result?.query === query ? result : undefined
  const profile = current?.profile

  useEffect(() => {
    if (!name) return
    const controller = new AbortController()
    void fetchJson('/api/driver-profile?' + query, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ query, profile: data as PublicProfile })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ query })
    })
    return () => controller.abort()
  }, [name, query])

  return <section className="admin-dashboard member-page my-grr" aria-labelledby="public-driver-title">
    <div className="container">
      <p className="eyebrow">Driver Profile</p>
      <h1 id="public-driver-title">{profile?.name || name || 'Find a Driver'}</h1>
      {profile ? <>
        <div className="driver-profile-status">
          <p>{profile.claimed === null ? 'Multiple driver records match this name' : profile.claimed ? 'Claimed profile' : 'Unclaimed profile'}</p>
        </div>
        {profile.records.length > 0 && <MemberDriverStats links={profile.records} publicProfile />}
      </> : name && !current ? <p role="status">Loading driver profile…</p> : <p>Driver profile unavailable.</p>}
      <Link to="/driver-history">Browse Driver History</Link>
    </div>
  </section>
}
