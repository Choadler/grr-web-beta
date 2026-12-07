import { DriverProfileLink } from '../DriverProfileLink'
import { useEffect, useState } from 'react'
import { loadStandingsGroups, type StandingsGroup, type StandingsSource } from '../../services/standingsPresentation'

export function ChampionshipLeaders({ sources }: { sources: StandingsSource[] }) {
  const [groups, setGroups] = useState<StandingsGroup[]>()
  useEffect(() => {
    const controller = new AbortController()
    void loadStandingsGroups(sources, controller.signal).then(result => {
      if (!controller.signal.aborted) setGroups(result)
    })
    return () => controller.abort()
  }, [sources])

  return <div className="championship-leaders">
    <span>{sources.length > 1 ? 'Current Championship Leaders' : 'Current Championship Leader'}</span>
    {!groups && <strong role="status">Loading standings…</strong>}
    {groups?.map(({ label, rows, emptyMessage }, index) => {
      const leader = rows.find(row => Number(row.rank) === 1) ?? rows[0]
      return <strong key={index}>{label && <small>{label}</small>}
        {leader?.driver ? <DriverProfileLink name={String(leader.driver)} /> : emptyMessage}
      </strong>
    })}
  </div>
}
