import type { WrappedConfig } from '../services/wrapped'

const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function WrappedPeriod({ config }: { config: WrappedConfig }) {
  const start = new Date(config.start + 'T00:00:00Z')
  const cutoff = new Date(config.cutoff + 'T00:00:00Z')
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(cutoff.getTime())) return null
  return <span className="wrapped-period">
    <time dateTime={config.start}>{dateLabel.format(start)}</time> – <time dateTime={config.cutoff}>{dateLabel.format(cutoff)}</time> ET
  </span>
}
