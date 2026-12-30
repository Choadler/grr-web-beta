const SESSION_ROLES = new Set(['practice', 'qualifying', 'heat', 'semifinal', 'lcq', 'consolation', 'feature', 'custom'])
const SCORING_MODES = new Set(['championship', 'progression', 'both', 'none'])
const ADVANCEMENT_CRITERIA = new Set(['finish-position', 'cumulative-points', 'qualifying-position', 'combined-results', 'manual'])
const GRID_METHODS = new Set(['source-finish', 'cumulative-points', 'qualifying', 'reverse', 'alternating', 'random', 'manual'])
const NON_FINISH_STATUSES = new Set(['dns', 'dnf', 'dq', 'dnq', 'withdrawn', 'eliminated'])

const cleanText = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`)
  return value.trim()
}

export function validateRaceFormat(format) {
  if (!format || !Array.isArray(format.sessions) || !format.sessions.length) {
    throw new Error('A race format needs at least one session.')
  }
  if (format.sessions.length > 64) throw new Error('A race format can contain at most 64 sessions.')
  const keys = new Set()
  for (const session of format.sessions) {
    const key = cleanText(session.key, 'Session key')
    if (keys.has(key)) throw new Error(`Session key “${key}” is duplicated.`)
    keys.add(key)
    cleanText(session.name, `Name for session ${key}`)
    if (!SESSION_ROLES.has(session.role)) throw new Error(`Session “${key}” has an unsupported role.`)
    if (session.scoringMode && !SCORING_MODES.has(session.scoringMode)) throw new Error(`Session “${key}” has an unsupported scoring mode.`)
    const grid = Number(session.maxGridSize)
    if (!Number.isInteger(grid) || grid < 1 || grid > 128) throw new Error(`Session “${key}” needs a grid size from 1 to 128.`)
    for (const [field, label] of [['laps', 'lap count'], ['durationMinutes', 'duration']]) {
      if (session[field] != null && (!Number.isFinite(Number(session[field])) || Number(session[field]) < 0)) {
        throw new Error(`Session “${key}” has an invalid ${label}.`)
      }
    }
  }
  validateAdvancementRules(format.sessions, format.advancementRules ?? [])
  return format
}

export function validateAdvancementRules(sessions, rules) {
  if (!Array.isArray(rules)) throw new Error('Advancement rules must be a list.')
  const keys = new Set(sessions.map((session) => session.key))
  const edges = new Map([...keys].map((key) => [key, new Set()]))
  const ids = new Set()
  for (const rule of rules) {
    const id = cleanText(rule.id, 'Advancement rule ID')
    if (ids.has(id)) throw new Error(`Advancement rule “${id}” is duplicated.`)
    ids.add(id)
    const destination = cleanText(rule.destinationSessionKey, `Destination for rule ${id}`)
    const sources = Array.isArray(rule.sourceSessionKeys) ? rule.sourceSessionKeys : []
    if (!keys.has(destination)) throw new Error(`Advancement rule “${id}” points to an unknown destination session.`)
    if (!sources.length || sources.some((source) => !keys.has(source))) throw new Error(`Advancement rule “${id}” needs valid source sessions.`)
    if (sources.includes(destination)) throw new Error(`Advancement rule “${id}” cannot advance a session into itself.`)
    if (!ADVANCEMENT_CRITERIA.has(rule.criteria)) throw new Error(`Advancement rule “${id}” has an unsupported criteria.`)
    if (rule.tiebreaker && !['progression-points', 'finish-position', 'qualifying-position', 'driver-name'].includes(rule.tiebreaker)) throw new Error(`Advancement rule “${id}” has an unsupported tiebreaker.`)
    if (rule.criteria === 'qualifying-position' && sources.some((source) => sessions.find((session) => session.key === source)?.role !== 'qualifying')) {
      throw new Error(`Advancement rule “${id}” must use qualifying sessions as its sources.`)
    }
    if (!GRID_METHODS.has(rule.gridMethod ?? 'source-finish')) throw new Error(`Advancement rule “${id}” has an unsupported grid method.`)
    if (rule.maxAdvancing != null && (!Number.isInteger(Number(rule.maxAdvancing)) || Number(rule.maxAdvancing) < 1)) {
      throw new Error(`Advancement rule “${id}” needs a positive advancement limit.`)
    }
    if (rule.perSourceLimit != null && (!Number.isInteger(Number(rule.perSourceLimit)) || Number(rule.perSourceLimit) < 1)) {
      throw new Error(`Advancement rule “${id}” needs a positive per-session limit.`)
    }
    if (rule.eligiblePositions != null && (!Array.isArray(rule.eligiblePositions) || rule.eligiblePositions.some((position) => !Number.isInteger(Number(position)) || Number(position) < 1))) {
      throw new Error(`Advancement rule “${id}” needs valid eligible positions.`)
    }
    for (const source of sources) edges.get(source).add(destination)
  }
  const visiting = new Set()
  const visited = new Set()
  const walk = (key) => {
    if (visiting.has(key)) throw new Error('Advancement rules contain a circular session path.')
    if (visited.has(key)) return
    visiting.add(key)
    for (const next of edges.get(key) ?? []) walk(next)
    visiting.delete(key)
    visited.add(key)
  }
  for (const key of keys) walk(key)
  return rules
}

function pointsAt(table, position, status) {
  const state = String(status ?? 'finished').toLowerCase()
  if (NON_FINISH_STATUSES.has(state)) {
    const policy = table.statuses?.[state] ?? { mode: 'none', points: 0 }
    if (policy.mode === 'fixed') return finite(policy.points)
    if (policy.mode === 'position') return pointsAt({ ...table, statuses: {} }, position, 'finished')
    return 0
  }
  const row = (table.positions ?? []).find((item) => Number(item.position) === Number(position))
  return row ? finite(row.points) : finite(table.defaultPoints)
}

const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : 0

function sessionTable(session, scoring) {
  const override = session.scoringOverride
  if (override?.table) return override.table
  return scoring.tables?.[session.role] ?? scoring.tables?.default ?? { positions: [], defaultPoints: 0, statuses: {} }
}

function bonusForResult(result, session, scoring) {
  return (scoring.bonuses ?? []).reduce((total, bonus) => {
    if (bonus.enabled === false) return total
    if (bonus.sessionKey && bonus.sessionKey !== session.key) return total
    if (bonus.role && bonus.role !== session.role) return total
    const condition = bonus.condition
    const matched = condition === 'pole' ? Number(result.startPosition) === 1
      : condition === 'fastest-lap' ? result.fastestLap === true || Number(result.fastestLap) === 1
        : condition === 'session-win' ? Number(result.finishPosition) === 1
          : condition === 'participation' ? true
            : condition === 'manual' ? (Array.isArray(result.bonusFlags) && result.bonusFlags.includes(bonus.id))
              : false
    return total + (matched ? finite(bonus.points) : 0)
  }, 0)
}

export function calculateSessionPoints(session, rows, scoring) {
  const mode = session.scoringMode ?? 'championship'
  const table = sessionTable(session, scoring)
  const championshipAllowed = mode === 'championship' || mode === 'both'
  const progressionAllowed = mode === 'progression' || mode === 'both'
  return rows.map((result) => {
    const base = pointsAt(table, result.finishPosition, result.status)
    const bonus = bonusForResult(result, session, scoring)
    const adjustment = finite(result.manualAdjustment)
    return {
      ...result,
      progressionPoints: progressionAllowed ? base : 0,
      championshipPoints: championshipAllowed ? base + bonus + adjustment : 0,
      bonusPoints: championshipAllowed ? bonus : 0,
      manualAdjustment: adjustment,
    }
  })
}

export function calculateEventPoints(sessions, results, scoring) {
  const bySession = new Map()
  for (const session of sessions) {
    const rows = results.filter((row) => row.sessionKey === session.key)
    bySession.set(session.key, calculateSessionPoints(session, rows, scoring))
  }
  const drivers = new Map()
  for (const session of sessions) {
    for (const result of bySession.get(session.key) ?? []) {
      const current = drivers.get(result.driverKey) ?? { driverKey: result.driverKey, driverName: result.driverName, sessions: {}, totalPoints: 0 }
      current.driverName = result.driverName || current.driverName
      current.sessions[session.key] = {
        progressionPoints: result.progressionPoints,
        championshipPoints: result.championshipPoints,
        bonusPoints: result.bonusPoints,
        manualAdjustment: result.manualAdjustment,
      }
      drivers.set(result.driverKey, current)
    }
  }
  const strategy = scoring.eventStrategy ?? 'cumulative'
  for (const driver of drivers.values()) {
    const sessionScores = sessions.map((session) => ({ session, score: finite(driver.sessions[session.key]?.championshipPoints) }))
    if (strategy === 'feature-only') {
      driver.totalPoints = sessionScores.filter(({ session }) => session.primaryEvent === true || session.role === 'feature').reduce((sum, item) => sum + item.score, 0)
    } else if (strategy === 'best-session') {
      driver.totalPoints = Math.max(0, ...sessionScores.map((item) => item.score))
    } else if (strategy === 'selected-sessions') {
      const selected = new Set(scoring.selectedSessionKeys ?? [])
      driver.totalPoints = sessionScores.filter(({ session }) => selected.has(session.key)).reduce((sum, item) => sum + item.score, 0)
    } else {
      driver.totalPoints = sessionScores.reduce((sum, item) => sum + item.score, 0)
    }
    driver.eventStrategy = strategy
  }
  return [...drivers.values()].sort((a, b) => b.totalPoints - a.totalPoints || a.driverName.localeCompare(b.driverName))
}

function statusEligible(row) {
  return !['dns', 'dnq', 'dq', 'withdrawn'].includes(String(row.status ?? '').toLowerCase()) && Number(row.finishPosition) > 0
}

function seededShuffle(values, seed) {
  let state = [...String(seed)].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 0x2f6e2b1)
  const random = () => {
    state = (Math.imul(state ^ (state >>> 15), 1 | state) + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 7), 61 | state) ^ state
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  const output = [...values]
  for (let index = output.length - 1; index > 0; index--) {
    const target = Math.floor(random() * (index + 1))
    ;[output[index], output[target]] = [output[target], output[index]]
  }
  return output
}

function candidatesForRule(rule, results, manualDrivers = []) {
  const sourceKeys = new Set(rule.sourceSessionKeys)
  const availableRows = results.filter((row) => sourceKeys.has(row.sessionKey))
  let sourceRows = rule.criteria === 'manual' ? availableRows : availableRows.filter(statusEligible)
  if (Array.isArray(rule.eligiblePositions) && rule.eligiblePositions.length && !['manual', 'qualifying-position'].includes(rule.criteria)) {
    sourceRows = sourceRows.filter((row) => rule.eligiblePositions.includes(Number(row.finishPosition)))
  }
  let candidates
  if (rule.criteria === 'manual') {
    const selected = new Set(rule.manualDriverKeys ?? [])
    candidates = sourceRows.filter((row) => selected.has(row.driverKey))
    const present = new Set(candidates.map((row) => row.driverKey))
    for (const driver of manualDrivers) if (selected.has(driver.driverKey) && !present.has(driver.driverKey)) {
      candidates.push({ ...driver, sessionKey: rule.sourceSessionKeys[0], finishPosition: null, startPosition: null, status: 'finished' })
      present.add(driver.driverKey)
    }
  } else if (rule.criteria === 'cumulative-points') {
    const totals = new Map()
    for (const row of sourceRows) {
      const item = totals.get(row.driverKey) ?? { ...row, progressionPoints: 0, bestFinish: Infinity }
      item.progressionPoints += finite(row.progressionPoints)
      item.bestFinish = Math.min(item.bestFinish, Number(row.finishPosition))
      totals.set(row.driverKey, item)
    }
    candidates = [...totals.values()].sort((a, b) => b.progressionPoints - a.progressionPoints || a.bestFinish - b.bestFinish || a.driverName.localeCompare(b.driverName))
  } else if (rule.criteria === 'combined-results') {
    const totals = new Map()
    for (const row of sourceRows) {
      const item = totals.get(row.driverKey) ?? { ...row, combinedPosition: 0, resultsCount: 0 }
      item.combinedPosition += Number(row.finishPosition)
      item.resultsCount += 1
      totals.set(row.driverKey, item)
    }
    candidates = [...totals.values()].sort((a, b) => a.combinedPosition - b.combinedPosition || b.resultsCount - a.resultsCount || a.driverName.localeCompare(b.driverName))
  } else if (rule.criteria === 'qualifying-position') {
    candidates = sourceRows.sort((a, b) => Number(a.startPosition ?? a.finishPosition ?? 999) - Number(b.startPosition ?? b.finishPosition ?? 999) || a.driverName.localeCompare(b.driverName))
    if (Array.isArray(rule.eligiblePositions) && rule.eligiblePositions.length) candidates = candidates.filter((row) => rule.eligiblePositions.includes(Number(row.startPosition ?? row.finishPosition)))
  } else {
    candidates = sourceRows.sort((a, b) => Number(a.finishPosition) - Number(b.finishPosition) || Number(a.startPosition || 999) - Number(b.startPosition || 999) || a.driverName.localeCompare(b.driverName))
    const eligible = rule.eligiblePositions
    if (Array.isArray(eligible) && eligible.length) candidates = candidates.filter((row) => eligible.includes(Number(row.finishPosition)))
  }
  if (Number.isInteger(Number(rule.perSourceLimit)) && Number(rule.perSourceLimit) > 0 && ['cumulative-points', 'combined-results'].includes(rule.criteria)) {
    const bySource = new Map()
    for (const row of sourceRows) bySource.set(row.sessionKey, [...(bySource.get(row.sessionKey) ?? []), row])
    const eligible = new Set()
    for (const rows of bySource.values()) {
      const ordered = [...rows].sort((a, b) => rule.criteria === 'cumulative-points'
        ? finite(b.progressionPoints) - finite(a.progressionPoints) || Number(a.finishPosition) - Number(b.finishPosition)
        : Number(a.finishPosition) - Number(b.finishPosition))
      for (const row of ordered.slice(0, Number(rule.perSourceLimit))) eligible.add(row.driverKey)
    }
    candidates = candidates.filter((row) => eligible.has(row.driverKey))
  } else if (Number.isInteger(Number(rule.perSourceLimit)) && Number(rule.perSourceLimit) > 0) {
    const seen = new Map()
    candidates = candidates.filter((row) => {
      const count = seen.get(row.sessionKey) ?? 0
      seen.set(row.sessionKey, count + 1)
      return count < Number(rule.perSourceLimit)
    })
  }
  const primary = (row) => rule.criteria === 'cumulative-points' ? -finite(row.progressionPoints)
    : rule.criteria === 'combined-results' ? finite(row.combinedPosition)
      : rule.criteria === 'manual' ? (rule.manualDriverKeys ?? []).indexOf(row.driverKey)
        : rule.criteria === 'qualifying-position' ? Number(row.startPosition ?? row.finishPosition ?? 999)
          : Number(row.finishPosition ?? 999)
  const tie = (row) => rule.tiebreaker === 'progression-points' ? -finite(row.progressionPoints)
    : rule.tiebreaker === 'finish-position' ? Number(row.finishPosition ?? row.bestFinish ?? 999)
      : rule.tiebreaker === 'qualifying-position' ? Number(row.startPosition ?? 999)
        : String(row.driverName ?? '').toLocaleLowerCase('en-US')
  candidates = [...candidates].sort((a, b) => primary(a) - primary(b) || (rule.tiebreaker ? (typeof tie(a) === 'string' ? tie(a).localeCompare(tie(b)) : tie(a) - tie(b)) : Number(a.bestFinish ?? a.finishPosition ?? 999) - Number(b.bestFinish ?? b.finishPosition ?? 999)) || Number(a.startPosition ?? 999) - Number(b.startPosition ?? 999) || String(a.driverName ?? '').localeCompare(String(b.driverName ?? '')))
  const unique = new Map()
  for (const row of candidates) if (!unique.has(row.driverKey)) unique.set(row.driverKey, row)
  candidates = [...unique.values()]
  if (Number.isInteger(Number(rule.maxAdvancing)) && Number(rule.maxAdvancing) > 0) candidates = candidates.slice(0, Number(rule.maxAdvancing))
  return candidates
}

export function calculateAdvancement(sessions, rules, results, options = {}) {
  validateAdvancementRules(sessions, rules)
  const sessionByKey = new Map(sessions.map((session) => [session.key, session]))
  const destinations = new Map()
  const warnings = []
  const sortedRules = [...rules].sort((a, b) => Number(a.priority ?? 0) - Number(b.priority ?? 0) || a.id.localeCompare(b.id))
  for (const rule of sortedRules) {
    const destination = sessionByKey.get(rule.destinationSessionKey)
    if (destination.maxGridSize == null) throw new Error(`Destination session “${destination.name}” has no grid capacity.`)
    const missingSources = rule.criteria === 'manual' ? [] : rule.sourceSessionKeys.filter((key) => !results.some((row) => row.sessionKey === key))
    if (missingSources.length) {
      warnings.push(`Rule “${rule.id}” is waiting for results from: ${missingSources.map((key) => sessionByKey.get(key)?.name ?? key).join(', ')}.`)
      continue
    }
    let candidates = candidatesForRule(rule, results, options.manualDrivers ?? [])
    if (!candidates.length) warnings.push(`Rule “${rule.id}” selected no drivers for “${destination.name}”.`)
    const method = rule.gridMethod ?? 'source-finish'
    if (method === 'qualifying') candidates = [...candidates].sort((a, b) => Number(a.startPosition ?? a.finishPosition ?? 999) - Number(b.startPosition ?? b.finishPosition ?? 999) || a.driverName.localeCompare(b.driverName))
    else if (method === 'cumulative-points') {
      const totals = new Map()
      for (const row of results.filter((item) => rule.sourceSessionKeys.includes(item.sessionKey) && statusEligible(item))) {
        totals.set(row.driverKey, (totals.get(row.driverKey) ?? 0) + finite(row.progressionPoints))
      }
      candidates = [...candidates].sort((a, b) => (totals.get(b.driverKey) ?? 0) - (totals.get(a.driverKey) ?? 0) || a.driverName.localeCompare(b.driverName))
    } else if (method === 'reverse') candidates = [...candidates].reverse()
    else if (method === 'random') {
      const seed = options.randomSeeds?.[rule.id] ?? rule.randomSeed
      if (!seed) throw new Error(`Random grid rule “${rule.id}” needs a saved random seed.`)
      candidates = seededShuffle(candidates, seed)
    } else if (method === 'manual') {
      const order = new Map((rule.manualGridDriverKeys ?? []).map((key, index) => [key, index]))
      candidates.sort((a, b) => (order.get(a.driverKey) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.driverKey) ?? Number.MAX_SAFE_INTEGER))
    }
    const assigned = destinations.get(destination.key) ?? []
    for (const candidate of candidates) {
      const existing = assigned.find((item) => item.driverKey === candidate.driverKey)
      if (existing) {
        warnings.push(`${candidate.driverName} qualified for “${destination.name}” more than once; the higher priority rule was kept.`)
        continue
      }
      if (assigned.length >= Number(destination.maxGridSize)) throw new Error(`Advancement rules exceed the ${destination.maxGridSize}-driver grid for “${destination.name}”.`)
      assigned.push({
        driverKey: candidate.driverKey,
        driverName: candidate.driverName,
        sourceSessionKey: candidate.sessionKey,
        sourcePosition: Number(candidate.finishPosition) || null,
        ruleId: rule.id,
        randomSeed: method === 'random' ? (options.randomSeeds?.[rule.id] ?? rule.randomSeed) : null,
      })
    }
    destinations.set(destination.key, assigned)
  }
  for (const [sessionKey, drivers] of destinations) {
    const rulesForDestination = sortedRules.filter((rule) => rule.destinationSessionKey === sessionKey)
    const method = rulesForDestination[0]?.gridMethod ?? 'source-finish'
    if (method === 'alternating') {
      const groups = new Map()
      for (const driver of drivers) {
        const source = driver.sourceSessionKey ?? ''
        groups.set(source, [...(groups.get(source) ?? []), driver])
      }
      const interleaved = []
      while ([...groups.values()].some((group) => group.length)) {
        for (const group of groups.values()) if (group.length) interleaved.push(group.shift())
      }
      destinations.set(sessionKey, interleaved)
    }
  }
  return { assignments: Object.fromEntries([...destinations.entries()].map(([key, values]) => [key, values.map((item, index) => ({ ...item, startingPosition: index + 1 }))])), warnings }
}

export function calculateStandings(eventPoints, tiebreakers = ['wins', 'featureWins', 'podiums', 'poles']) {
  const totals = new Map()
  for (const event of eventPoints) {
    for (const row of event.points ?? []) {
      const item = totals.get(row.driverKey) ?? { driverKey: row.driverKey, driverName: row.driverName, points: 0, eventsEntered: 0, featureStarts: 0, featureWins: 0, heatWins: 0, podiums: 0, poles: 0, fastestLaps: 0, wins: 0 }
      item.driverName = row.driverName || item.driverName
      item.points += finite(row.totalPoints)
      item.eventsEntered += 1
      totals.set(row.driverKey, item)
    }
  }
  const ordered = [...totals.values()].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points
    for (const key of tiebreakers) if (finite(a[key]) !== finite(b[key])) return finite(b[key]) - finite(a[key])
    return a.driverName.localeCompare(b.driverName)
  })
  return ordered.map((item, index) => ({ rank: index + 1, ...item }))
}
