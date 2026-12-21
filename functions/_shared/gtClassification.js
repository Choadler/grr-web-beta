import { scoreRows } from './gtRaceScoring.js'

export const decisionTypes = [
  'time',
  'dsq',
  'points',
  'reprimand',
  'warning',
  'no_action',
  'served',
  'other',
]
export const participantKey = (row) =>
  row.customerId ? 'id:' + row.customerId : 'name:' + row.driver.trim().toLowerCase()
export const raceRowsSql = `SELECT id,event_id AS eventId,customer_id AS customerId,driver_name AS driver,class_key AS classKey,
 class_position AS classPosition,overall_position AS overallPosition,start_position AS start,finish_interval AS interval,
 laps_completed AS laps,laps_led AS lapsLed,incidents,status,best_lap_time AS bestLapTime,pole,fastest_lap AS fastestLap,
 team_name AS team,car_name AS car,base_points AS racePoints,bonus_points AS bonus,penalty_points AS penalty,total_points AS total
 FROM gt_results WHERE event_id=? ORDER BY overall_position,id`

export function raceSource(raw) {
  const root = raw?.data ?? raw
  const sessions = root?.session_results ?? root?.sessionResults ?? root?.sessions ?? []
  const races = Array.isArray(sessions)
    ? sessions.filter(
        (s) => String(s.simsession_name ?? s.session_name ?? s.name).toLowerCase() === 'race',
      )
    : []
  return races.length === 1 && Array.isArray(races[0].results) ? races[0].results : []
}

export function enrichParticipants(original, raw) {
  const source = Map.groupBy(raceSource(raw), (row) =>
    row.cust_id ? 'id:' + row.cust_id : 'name:' + String(row.display_name).trim().toLowerCase(),
  )
  return original.map((row) => {
    const key = participantKey(row)
    const matches = source.get(key)
    const result = matches?.length === 1 ? matches[0] : null
    const supplement = raw?.grr_finish_timing
    const verified =
      supplement?.reference === 'race_start' &&
      supplement.unit === 'seconds' &&
      supplement.source?.trim?.() &&
      supplement.entries?.filter?.(
        (e) =>
          e.customerId === row.customerId &&
          Number.isSafeInteger(e.customerId) &&
          e.laps === row.laps,
      )
    const elapsed =
      verified?.length === 1 && Number.isFinite(verified[0].elapsed) && verified[0].elapsed >= 0
        ? Math.round(verified[0].elapsed * 10000)
        : null
    return {
      ...row,
      key,
      verifiedElapsed: elapsed,
      carNumber: String(result?.car_number ?? ''),
      timing:
        result && result.laps_complete === row.laps
          ? {
              overall: result.interval,
              class: result.class_interval,
              carClass: result.car_class_id,
            }
          : null,
    }
  })
}

const exact = (ticks) => Number.isSafeInteger(ticks) && ticks >= 0
const elapsedTicks = (row) => row.verifiedElapsed
const overallTicks = (row) => row.timing?.overall
const classTicks = (row) => row.timing?.class
const penaltyTicks = (row) => Math.round(row.timeSeconds * 10000)
function commonClock(group) {
  if (group.every((row) => exact(elapsedTicks(row)))) return elapsedTicks
  if (group.every((row) => exact(overallTicks(row)))) return overallTicks
  if (group.every(
    (row) =>
      exact(classTicks(row)) &&
      row.timing?.carClass != null &&
      row.timing.carClass === group[0].timing.carClass,
  )) return classTicks
  return null
}

// Only a larger penalty on the car ahead can reverse an existing pair.
// iRacing's -1 means a lap gap and has no duration in seconds.
function finishOrder(ahead, behind) {
  if (penaltyTicks(ahead) <= penaltyTicks(behind)) return 'keep'
  const sameLap = ahead.laps === behind.laps
  if (!sameLap && ![ahead, behind].every((row) => /^(running|finished)$/i.test(row.status)))
    return 'unknown'
  const clock = commonClock([ahead, behind])
  if (!clock) {
    if (!sameLap) return 'unknown'
    throw Error(
      'Exact finish intervals are missing for ' + ahead.driver + ' and ' + behind.driver +
        ' on ' + ahead.laps + ' laps. Supply verified race timing before applying a time penalty.',
    )
  }
  const gap = clock(behind) - clock(ahead)
  if (gap < 0) {
    if (!sameLap) return 'unknown'
    throw Error('Source intervals disagree with the imported classification. Review the race timing.')
  }
  return penaltyTicks(ahead) - penaltyTicks(behind) > gap ? 'reverse' : 'keep'
}

function applyTime(rows) {
  if (!rows.some((row) => row.timeSeconds)) return rows
  // Stable topological order: preserve the race-day order wherever the known
  // finish comparisons allow it. Sorting with a pairwise fallback is not
  // transitive when a lapped car has no time on the other cars' clock.
  const followers = rows.map(() => [])
  const remainingAhead = rows.map(() => 0)
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const order = finishOrder(rows[i], rows[j])
      if (order === 'unknown') continue
      const [first, second] = order === 'keep' ? [i, j] : [j, i]
      followers[first].push(second)
      remainingAhead[second]++
    }
  }
  const ordered = []
  while (ordered.length < rows.length) {
    const next = remainingAhead.indexOf(0)
    if (next < 0) throw Error('Source finish times imply conflicting positions. Review the race timing.')
    ordered.push(rows[next])
    remainingAhead[next] = -1
    for (const follower of followers[next]) remainingAhead[follower]--
  }
  return ordered
}

// Rebuild from untouched race-day rows on every preview, submission and reimport.
export function classify(original, active, config) {
  const effects = Map.groupBy(
    active.filter((d) => ['time', 'dsq', 'points'].includes(d.kind)),
    (d) => d.driverKey,
  )
  const identities = Map.groupBy(original, participantKey)
  if (effects.size && [...identities.values()].some((matches) => matches.length !== 1))
    throw Error(
      'The race has ambiguous driver identities. Review the import before applying scoring decisions.',
    )
  for (const key of effects.keys())
    if (identities.get(key)?.length !== 1)
      throw Error(
        'A penalized participant is missing or ambiguous in this import. Review the race roster.',
      )
  const rows = original
    .map((row) => {
      const decisions = effects.get(participantKey(row)) ?? []
      return {
        ...row,
        timeSeconds: decisions.reduce((sum, d) => sum + (d.kind === 'time' ? d.amount : 0), 0),
        deduction: decisions.reduce((sum, d) => sum + (d.kind === 'points' ? d.amount : 0), 0),
        dsq: decisions.some((d) => d.kind === 'dsq'),
        priorPosition: row.overallPosition,
      }
    })
    .sort((a, b) => a.overallPosition - b.overallPosition)
  const eligible = rows.filter((row) => !row.dsq)
  const groups = Map.groupBy(eligible, (row) => row.laps)
  const importedDisqualifications = new Set(
    rows
      .filter((row) => /^(?:disqualifi(?:ed|cation)|d[ns]?q)$/i.test(row.status))
      .map((row) => row.key),
  )
  const reviewDisqualification =
    'Review the disqualification already recorded in the source and supply a reconciled classification before reassigning awards.'
  if (importedDisqualifications.size && rows.some((row) => row.dsq))
    throw Error(reviewDisqualification)
  for (const group of groups.values()) {
    if (!group.some((row) => row.timeSeconds)) continue
    if (group.some((row) => importedDisqualifications.has(row.key))) throw Error(reviewDisqualification)
  }
  const ordered = applyTime(eligible)
  if (eligible.some((row) => row.timeSeconds)) {
    const fieldClock = commonClock(eligible)
    for (const group of groups.values()) {
      if (!fieldClock && !group.some((row) => row.timeSeconds)) continue
      const clock = fieldClock ?? (group.length > 1 ? commonClock(group) : null)
      for (const row of group) {
        if (importedDisqualifications.has(row.key)) continue
        if (clock) row.interval = String(clock(row) + penaltyTicks(row))
        else if (row.timeSeconds && /^\d+$/.test(row.interval))
          row.interval = String(Number(row.interval) + penaltyTicks(row))
      }
    }
  }
  const rankChange = rows.some((row) => row.dsq || row.timeSeconds)
  if (rankChange && rows.some((row, index) => row.overallPosition !== index + 1))
    throw Error('The imported overall positions require review before reclassification.')
  if (rankChange)
    ordered.forEach((row, i) => {
      if (importedDisqualifications.has(row.key) && row.overallPosition !== i + 1)
        throw Error(reviewDisqualification)
      row.overallPosition = i + 1
    })
  const originalClasses = Map.groupBy(
    [...original].sort((a, b) => a.classPosition - b.classPosition),
    (row) => row.classKey,
  )
  const changedClasses = new Set(rows.filter((row) => row.dsq).map((row) => row.classKey))
  for (const group of Map.groupBy(ordered, (row) => row.classKey).values()) {
    if (group.some((row, i) => row.key !== originalClasses.get(row.classKey)[i]?.key) && rankChange)
      changedClasses.add(group[0].classKey)
  }
  const scored = new Map()
  for (const classKey of changedClasses) {
    const entries = ordered.filter((row) => row.classKey === classKey)
    // Fail closed if the saved points table cannot reproduce the race-day awards.
    // A position-changing decision must not silently replace historical scoring rules.
    const originals = originalClasses.get(classKey)
    for (const check of scoreRows(originals, config)) {
      const before = originals.find((row) => row.key === check.key)
      if (
        before.racePoints !== check.racePoints ||
        before.bonus !== check.bonus ||
        before.total !== check.total
      )
        throw Error(
          'The saved points table does not reproduce the original awards for ' +
            classKey +
            '. Verify the race-day points table before reclassification.',
        )
    }
    for (const row of scoreRows(entries, config)) {
      if (importedDisqualifications.has(row.key)) {
        const before = originals.find((entry) => entry.key === row.key)
        if (
          row.overallPosition !== before.overallPosition ||
          row.classPosition !== before.classPosition ||
          row.racePoints !== before.racePoints ||
          row.bonus !== before.bonus ||
          row.total !== before.total ||
          Boolean(row.pole) !== Boolean(before.pole) ||
          Boolean(row.fastestLap) !== Boolean(before.fastestLap)
        )
          throw Error(reviewDisqualification)
      } else {
        scored.set(row.key, row)
      }
    }
  }
  return [...ordered, ...rows.filter((row) => row.dsq)].map((row) => {
    const result = row.dsq
      ? {
          ...row,
          classPosition: null,
          overallPosition: null,
          pole: false,
          fastestLap: false,
          racePoints: 0,
          bonus: 0,
          total: 0,
          status: 'DSQ',
          interval: '—',
        }
      : (scored.get(row.key) ?? row)
    return { ...result, total: result.total - row.deduction }
  })
}

export function projectionStatements(db, eventId, rows, hasEffects) {
  const result = [db.prepare('DELETE FROM gt_steward_adjustments WHERE event_id=?').bind(eventId)]
  if (hasEffects)
    result.push(
      db
        .prepare(
          `INSERT INTO gt_steward_adjustments
    (result_id,event_id,class_position,overall_position,finish_interval,status,pole,fastest_lap,base_points,bonus_points,deduction,time_seconds,total_points)
    SELECT r.id,r.event_id,j.value->>'$.classPosition',j.value->>'$.overallPosition',j.value->>'$.interval',j.value->>'$.status',
    j.value->>'$.pole',j.value->>'$.fastestLap',j.value->>'$.racePoints',j.value->>'$.bonus',j.value->>'$.deduction',j.value->>'$.timeSeconds',j.value->>'$.total'
    FROM gt_results r JOIN json_each(?) j ON CASE WHEN r.customer_id IS NOT NULL AND r.customer_id<>0 THEN r.customer_id=j.value->>'$.customerId' ELSE r.driver_name=j.value->>'$.driver' END
    WHERE r.event_id=?`,
        )
        .bind(JSON.stringify(rows), eventId),
    )
  return result
}
