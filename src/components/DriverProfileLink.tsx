import { Link } from 'react-router-dom'
import type { ComparisonSeries } from '../types/driverComparison'

export function DriverProfileLink({ name, series }: { name: string; series?: ComparisonSeries }) {
  if (!/[\p{L}]/u.test(name) || /^(?:tbd|n\/a|pending|not determined)$/i.test(name.trim())) return name
  const params = new URLSearchParams({ name })
  if (series) params.set('series', series)
  return <Link className="driver-profile-link" to={'/driver-profile?' + params}>{name}</Link>
}
