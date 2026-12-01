type NamedSeason = { name: string; status: string }

const seasonNumber = (name: string) => {
  const match = name.match(/\bseason\s+(\d+(?:\.\d+)?)(?![\d.])/i)
  return match ? Number(match[1]) : null
}

export function orderSeasons<T extends NamedSeason>(seasons: T[]): T[] {
  return [...seasons].sort((a, b) => {
    const activeOrder = Number(b.status === 'active') - Number(a.status === 'active')
    if (activeOrder) return activeOrder
    const aNumber = seasonNumber(a.name)
    const bNumber = seasonNumber(b.name)
    if (aNumber === null && bNumber === null) return 0
    if (aNumber === null) return 1
    if (bNumber === null) return -1
    return bNumber - aNumber
  })
}
