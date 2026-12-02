import type { DriverRecord } from '../services/memberAccount'
import type { ComparisonDataset } from '../types/driverComparison'

export function DriverAchievementBadges({ data, record, wins }: { data: ComparisonDataset; record: DriverRecord; wins: number }) {
  const titles = data.seasons.filter((season) => season.series === record.league).flatMap((season) =>
    season.champions?.filter((title) => title.driverId === record.driver_key).map((title) => ({
      key: `${season.key}:${title.classKey ?? ''}`,
      label: [season.name, title.classLabel, 'Champion'].filter(Boolean).join(' · '),
    })) ?? [],
  )
  return <>
    {wins > 0 && <span className="public-driver-wins" role="img" aria-label={`${wins} race ${wins === 1 ? 'win' : 'wins'}`}>
      <span className="public-driver-win-sticker" aria-hidden="true">W</span>
      <span aria-hidden="true">×{wins}</span>
    </span>}
    {titles.map(({ key, label }) => <details className="public-driver-title" key={key}>
      <summary aria-label={label}>
        <span aria-hidden="true">🏆</span>
        <span className="public-driver-title-label" aria-hidden="true">{label}</span>
      </summary>
    </details>)}
  </>
}
