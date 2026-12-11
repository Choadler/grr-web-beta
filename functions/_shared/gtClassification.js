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
        result &&
        result.laps_complete === row.laps &&
        result.finish_position + 1 === row.overallPosition
          ? {
              overall: result.interval,
              class: result.class_interval,
              carClass: result.car_class_id,
            }
          : null,
    }
  })
}

function applyTime(group) {
  if (!group.some((row) => row.timeSeconds)) return
  const exact = (number) => Number.isSafeInteger(number) && number >= 0
  const elapsed = group.every((row) => exact(row.verifiedElapsed))
  const overall = group.every((row) => exact(row.timing?.overall))
  const classOnly = group.every(
    (row) =>
      exact(row.timing?.class) &&
      row.timing?.carClass != null &&
      row.timing.carClass === group[0].timing.carClass,
  )
  if (!elapsed && !overall && !classOnly && group.length > 1)
    throw Error(
      'Exact finish intervals are missing for cars on ' +
        group[0].laps +
        ' laps. Supply verified race timing before applying a time penalty.',
    )
  const field = overall ? 'overall' : 'class'
  const reference = (row) => (elapsed ? row.verifiedElapsed : (row.timing?.[field] ?? 0))
  if (group.some((row, i) => i && reference(row) < reference(group[i - 1])))
    throw Error(
      'Source intervals disagree with the imported classification. Review the race timing.',
    )
  for (const row of group) {
    row.adjustedTicks = reference(row) + Math.round(row.timeSeconds * 10000)
    if (group.length > 1) row.interval = String(row.adjustedTicks)
  }
  group.sort((a, b) => a.adjustedTicks - b.adjustedTicks || a.overallPosition - b.overallPosition)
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
  if (
    eligible.some((row) => row.timeSeconds) &&
    eligible.some((row, i) => i && row.laps > eligible[i - 1].laps)
  )
    throw Error('The imported lap order requires review before a time adjustment.')
  // A time penalty only compares finishers on the same lap count. Keep an
  // imported disqualification outside those comparisons exactly as recorded.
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
    if (
      group.some((row) => row.timeSeconds) &&
      group.some((row) => importedDisqualifications.has(row.key))
    )
      throw Error(reviewDisqualification)
    applyTime(group)
  }
  const offsets = new Map()
  const ordered = eligible.map((row) => {
    const offset = offsets.get(row.laps) ?? 0
    offsets.set(row.laps, offset + 1)
    return groups.get(row.laps)[offset]
  })
  const rankChange = rows.some((row) => row.dsq || row.timeSeconds)
  if (rankChange && rows.some((row, index) => row.overallPosition !== index + 1))
    throw Error('The imported overall positions require review before reclassification.')
  if (rankChange)
    ordered.forEach((row, i) => {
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
