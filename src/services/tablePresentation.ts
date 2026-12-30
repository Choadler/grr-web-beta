// Sort display values without interpreting stored scoring or timing units.
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const missing = /^(?:[-–—]|n\/a)?$/i
const numeric = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%?$/
const duration = /^([+-]?)(?:(\d+):)?(\d+):([0-5]\d(?:\.\d+)?)$/

function comparable(value: string, key: string) {
  if (numeric.test(value)) return Number(value.replace(/[,%]/g, ''))
  const match = duration.exec(value)
  if (match) return (match[1] === '-' ? -1 : 1) *
    (Number(match[2] ?? 0) * 3600 + Number(match[3]) * 60 + Number(match[4]))
  if (key === 'date') {
    const date = Date.parse(value)
    if (Number.isFinite(date)) return date
  }
}

export function compareTableCells(a: unknown, b: unknown, key: string, direction: 1 | -1) {
  const left = String(a ?? '').trim()
  const right = String(b ?? '').trim()
  if (missing.test(left) || missing.test(right)) return Number(missing.test(left)) - Number(missing.test(right))
  const x = comparable(left, key)
  const y = comparable(right, key)
  if (x !== undefined && y !== undefined) return (x - y) * direction
  if (x !== undefined || y !== undefined) return x === undefined ? 1 : -1
  return collator.compare(left, right) * direction
}

const quantities = new Set([
  'rank', 'position', 'podiumPosition', 'overallPosition', 'start', 'starts', 'round', 'laps', 'led', 'lapsLed', 'points', 'racePoints',
  'stagePoints', 'stageWins', 'total', 'bonus', 'penalty', 'incidents', 'interval', 'averageFinish',
  'wins', 'poles', 'behindLeader', 'podiums', 'top5', 'top10', 'passes', 'fastestLaps', 'seasons',
])
export const columnAlignment = (key?: string) => key && quantities.has(key) ? 'number' : undefined

export const headerDescriptions: Record<string, string> = {
  Pos: 'Position', Pts: 'Points', 'Stg Pts': 'Stage points', Int: 'Interval', Pen: 'Penalty',
  Inc: 'Incidents', 'Race Pts': 'Race points', Led: 'Laps led', Rd: 'Round', W: 'Wins', 'Stg W': 'Stage wins',
  T5: 'Top five finishes', T10: 'Top ten finishes', 'Avg Finish': 'Average finish',
}
