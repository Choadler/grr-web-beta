import { selectGtDropWeeks } from './gtDropWeeks.js'
export const driverIdentity = (row) =>
  row.customer_id ? `id:${row.customer_id}` : `name:${row.driver_name.toLowerCase()}`
export const applyDriverDrops = (items, driverRows, completedEvents, season) => {
  for (const [key, item] of items) {
    item.rawPoints = item.points
    item.drops = '—'
    const pointsByEvent = new Map(
      driverRows
        .filter((row) => driverIdentity(row) === key)
        .map((row) => [
          row.event_id,
          Number(row.total_points) + Number(row.championship_deduction || 0),
        ]),
    )
    const selected = selectGtDropWeeks(
      completedEvents,
      pointsByEvent,
      season.dropWeeks,
      season.dropStartRound,
    )
    if (!selected.length) continue
    const droppedPoints = selected.reduce((total, event) => total + event.points, 0)
    item.points -= droppedPoints
    item.droppedPoints = droppedPoints
    item.drops = selected.map((event) => `R${event.round} (${event.points})`).join(', ')
  }
}

export function seasonTables(season, classes, events, rows) {
  const standings = {}
  const teamStandings = {}
  const eventRounds = new Map(events.map((event) => [event.id, Number(event.round)]))
  for (const classKey of classes) {
    const aggregate = new Map()
    const teams = new Map()
    rows
      .filter((row) => row.class_key === classKey)
      .forEach((row) => {
        const key = row.customer_id
          ? `id:${row.customer_id}`
          : `name:${row.driver_name.toLowerCase()}`
        const item = aggregate.get(key) ?? {
          driver: row.driver_name,
          car: row.car_name,
          team: row.team_name || '—',
          latestRound: 0,
          points: 0,
          starts: 0,
          wins: 0,
          podiums: 0,
        }
        const rowRound = eventRounds.get(row.event_id) ?? 0
        if (rowRound >= item.latestRound) {
          item.car = row.car_name
          item.team = row.team_name || '—'
          item.latestRound = rowRound
        }
        item.points += row.total_points
        item.starts += 1
        item.wins += row.class_position === 1 ? 1 : 0
        item.podiums += row.class_position > 0 && row.class_position <= 3 ? 1 : 0
        aggregate.set(key, item)
        if (row.team_name) {
          const team = teams.get(row.team_name) ?? {
            driver: row.team_name,
            car: row.car_name,
            points: 0,
            starts: 0,
            wins: 0,
            podiums: 0,
            drivers: '',
          }
          team.points += row.total_points
          team.starts += 1
          team.wins += row.class_position === 1 ? 1 : 0
          team.podiums += row.class_position > 0 && row.class_position <= 3 ? 1 : 0
          const teamDrivers = team.drivers ? team.drivers.split(', ') : []
          if (!teamDrivers.includes(row.driver_name))
            team.drivers = [...teamDrivers, row.driver_name].sort().join(', ')
          teams.set(row.team_name, team)
        }
      })
    const rank = (items) =>
      [...items.values()]
        .sort((a, b) => b.points - a.points || b.wins - a.wins)
        .map(({ latestRound: _latestRound, ...item }, index) => ({ rank: index + 1, ...item }))
    applyDriverDrops(
      aggregate,
      rows.filter((row) => row.class_key === classKey),
      events.filter((event) => event.status === 'completed'),
      season,
    )
    standings[classKey] = rank(aggregate)
    teamStandings[classKey] = rank(teams)
  }
  return { standings, teamStandings }
}
