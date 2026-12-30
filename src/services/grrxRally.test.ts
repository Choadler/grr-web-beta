import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateAdvancement,
  calculateEventPoints,
  calculateSessionPoints,
  validateRaceFormat,
} from '../../functions/_shared/grrxRally.js'

const scoring = {
  eventStrategy: 'cumulative',
  tables: {
    feature: {
      positions: [{ position: 1, points: 25 }, { position: 2, points: 18 }, { position: 3, points: 15 }],
      defaultPoints: 0,
      statuses: { dns: { mode: 'fixed', points: 2 }, dnf: { mode: 'none', points: 0 }, dq: { mode: 'none', points: 0 } },
    },
    heat: { positions: [{ position: 1, points: 5 }, { position: 2, points: 3 }], defaultPoints: 0, statuses: {} },
  },
  bonuses: [
    { id: 'pole', name: 'Pole', condition: 'pole', points: 2 },
    { id: 'fastest', name: 'Fastest lap', condition: 'fastest-lap', points: 1 },
  ],
}

test('standard race scoring combines position, optional bonuses, non-finish rules and manual adjustments', () => {
  const session = { key: 'race', name: 'Race', role: 'feature', scoringMode: 'championship', primaryEvent: true }
  const rows = calculateSessionPoints(session, [
    { driverKey: 'a', driverName: 'A', startPosition: 1, finishPosition: 1, status: 'finished', fastestLap: true },
    { driverKey: 'b', driverName: 'B', startPosition: 3, finishPosition: 2, status: 'finished', manualAdjustment: -2 },
    { driverKey: 'c', driverName: 'C', startPosition: 2, finishPosition: null, status: 'dns' },
    { driverKey: 'd', driverName: 'D', startPosition: 4, finishPosition: 3, status: 'dnf' },
    { driverKey: 'e', driverName: 'E', startPosition: 5, finishPosition: 4, status: 'dq' },
  ], scoring).map((row) => ({ ...row, sessionKey: 'race' }))
  assert.deepEqual(rows.map((row) => row.championshipPoints), [28, 16, 2, 0, 0])
  assert.deepEqual(rows.map((row) => row.progressionPoints), [0, 0, 0, 0, 0])
  assert.deepEqual(calculateEventPoints([session], rows, scoring).map((row) => row.totalPoints), [28, 16, 2, 0, 0])
})

test('heat progression points remain separate from feature only championship points', () => {
  const sessions = [
    { key: 'h1', name: 'Heat 1', role: 'heat', scoringMode: 'progression', maxGridSize: 12 },
    { key: 'feature', name: 'Feature', role: 'feature', scoringMode: 'championship', primaryEvent: true, maxGridSize: 8 },
  ]
  const results = [
    ...calculateSessionPoints(sessions[0], [
      { driverKey: 'a', driverName: 'A', finishPosition: 1, status: 'finished' },
      { driverKey: 'b', driverName: 'B', finishPosition: 2, status: 'finished' },
      { driverKey: 'c', driverName: 'C', finishPosition: 3, status: 'finished' },
    ], scoring).map((row) => ({ ...row, sessionKey: 'h1' })),
    ...calculateSessionPoints(sessions[1], [
      { driverKey: 'b', driverName: 'B', finishPosition: 1, status: 'finished' },
      { driverKey: 'a', driverName: 'A', finishPosition: 2, status: 'finished' },
    ], scoring).map((row) => ({ ...row, sessionKey: 'feature' })),
  ]
  const points = calculateEventPoints(sessions, results, { ...scoring, eventStrategy: 'feature-only' })
  assert.equal(results[0].progressionPoints, 5)
  assert.equal(results[0].championshipPoints, 0)
  assert.deepEqual(points.map((row) => [row.driverName, row.totalPoints]), [['B', 25], ['A', 18], ['C', 0]])
  assert.equal(points[0].sessions.h1.progressionPoints, 3)
  assert.equal(points[0].sessions.h1.championshipPoints, 0)
})

test('event scoring supports cumulative, selected session and best session strategies', () => {
  const sessions = [
    { key: 'h1', role: 'heat', scoringMode: 'both', maxGridSize: 4 },
    { key: 'final-a', role: 'feature', scoringMode: 'championship', maxGridSize: 4 },
  ]
  const results = [
    { sessionKey: 'h1', driverKey: 'a', driverName: 'A', finishPosition: 1, status: 'finished' },
    { sessionKey: 'final-a', driverKey: 'a', driverName: 'A', finishPosition: 2, status: 'finished' },
  ]
  const cumulative = calculateEventPoints(sessions, results, scoring)[0]
  const selected = calculateEventPoints(sessions, results, { ...scoring, eventStrategy: 'selected-sessions', selectedSessionKeys: ['h1'] })[0]
  const best = calculateEventPoints(sessions, results, { ...scoring, eventStrategy: 'best-session' })[0]
  assert.equal(cumulative.totalPoints, 23)
  assert.equal(selected.totalPoints, 5)
  assert.equal(best.totalPoints, 18)
})

test('advancement supports direct heats, LCQ transfers, multiple rounds and persisted random grids', () => {
  const sessions = [
    { key: 'heat-a', name: 'Heat A', role: 'heat', maxGridSize: 6 },
    { key: 'heat-b', name: 'Heat B', role: 'heat', maxGridSize: 6 },
    { key: 'lcq-1', name: 'LCQ 1', role: 'lcq', maxGridSize: 6 },
    { key: 'feature', name: 'Feature', role: 'feature', maxGridSize: 4 },
  ]
  const results = [
    { sessionKey: 'heat-a', driverKey: 'a', driverName: 'A', finishPosition: 1, progressionPoints: 5, status: 'finished' },
    { sessionKey: 'heat-a', driverKey: 'b', driverName: 'B', finishPosition: 2, progressionPoints: 3, status: 'finished' },
    { sessionKey: 'heat-b', driverKey: 'c', driverName: 'C', finishPosition: 1, progressionPoints: 5, status: 'finished' },
    { sessionKey: 'heat-b', driverKey: 'd', driverName: 'D', finishPosition: 2, progressionPoints: 3, status: 'finished' },
    { sessionKey: 'lcq-1', driverKey: 'a', driverName: 'A', finishPosition: 1, progressionPoints: 5, status: 'finished' },
    { sessionKey: 'lcq-1', driverKey: 'b', driverName: 'B', finishPosition: 2, progressionPoints: 3, status: 'finished' },
  ]
  const rules = [
    { id: 'heats-to-feature', sourceSessionKeys: ['heat-a', 'heat-b'], destinationSessionKey: 'feature', criteria: 'finish-position', perSourceLimit: 1, priority: 1 },
    { id: 'heats-to-lcq', sourceSessionKeys: ['heat-a', 'heat-b'], destinationSessionKey: 'lcq-1', criteria: 'finish-position', perSourceLimit: 2, priority: 2 },
    { id: 'lcq-to-feature', sourceSessionKeys: ['lcq-1'], destinationSessionKey: 'feature', criteria: 'finish-position', maxAdvancing: 1, priority: 3, gridMethod: 'random', randomSeed: 'saved-seed-1' },
  ]
  const output = calculateAdvancement(sessions, rules, results)
  assert.deepEqual(output.assignments.feature.map((row) => row.driverKey), ['a', 'c'])
  assert.ok(output.warnings.some((warning) => warning.includes('more than once')))
  assert.deepEqual(calculateAdvancement(sessions, rules, results).assignments.feature, output.assignments.feature)
  assert.equal(output.assignments['lcq-1'].length, 4)
})

test('advancement ranks cumulative progression points and validates capacities and cycles', () => {
  const sessions = [
    { key: 'heat-1', name: 'Heat 1', role: 'heat', maxGridSize: 8 },
    { key: 'heat-2', name: 'Heat 2', role: 'heat', maxGridSize: 8 },
    { key: 'semi', name: 'Semi', role: 'semifinal', maxGridSize: 2 },
  ]
  const results = [
    { sessionKey: 'heat-1', driverKey: 'a', driverName: 'A', finishPosition: 3, progressionPoints: 8, status: 'finished' },
    { sessionKey: 'heat-2', driverKey: 'a', driverName: 'A', finishPosition: 2, progressionPoints: 6, status: 'finished' },
    { sessionKey: 'heat-1', driverKey: 'b', driverName: 'B', finishPosition: 1, progressionPoints: 5, status: 'finished' },
    { sessionKey: 'heat-2', driverKey: 'b', driverName: 'B', finishPosition: 1, progressionPoints: 5, status: 'finished' },
    { sessionKey: 'heat-1', driverKey: 'c', driverName: 'C', finishPosition: 4, progressionPoints: 1, status: 'finished' },
  ]
  const rule = { id: 'points', sourceSessionKeys: ['heat-1', 'heat-2'], destinationSessionKey: 'semi', criteria: 'cumulative-points', maxAdvancing: 2 }
  assert.deepEqual(calculateAdvancement(sessions, [rule], results).assignments.semi.map((row) => row.driverKey), ['a', 'b'])
  assert.throws(() => calculateAdvancement(sessions, [{ ...rule, maxAdvancing: 3 }], results), /grid/)
  assert.throws(() => validateRaceFormat({ sessions, advancementRules: [
    { id: 'one', sourceSessionKeys: ['heat-1'], destinationSessionKey: 'heat-2', criteria: 'finish-position' },
    { id: 'two', sourceSessionKeys: ['heat-2'], destinationSessionKey: 'heat-1', criteria: 'finish-position' },
  ] }), /circular/)
  assert.throws(() => validateRaceFormat({ sessions: [{ key: 'heat-1', name: 'Heat', role: 'heat', maxGridSize: 8 }, { key: 'heat-1', name: 'Heat duplicate', role: 'heat', maxGridSize: 8 }] }), /duplicated/)
})

test('advancement applies qualifying order, configured tie breakers, manual choices, and missing-source warnings', () => {
  const sessions = [
    { key: 'qual', name: 'Qualifying', role: 'qualifying', maxGridSize: 8 },
    { key: 'heat-a', name: 'Heat A', role: 'heat', maxGridSize: 8 },
    { key: 'feature', name: 'Feature', role: 'feature', maxGridSize: 4 },
    { key: 'manual-final', name: 'Manual Final', role: 'feature', maxGridSize: 2 },
  ]
  const results = [
    { sessionKey: 'qual', driverKey: 'a', driverName: 'A', startPosition: 4, finishPosition: 1, status: 'finished' },
    { sessionKey: 'qual', driverKey: 'b', driverName: 'B', startPosition: 1, finishPosition: 2, status: 'finished' },
    { sessionKey: 'heat-a', driverKey: 'c', driverName: 'C', finishPosition: 1, progressionPoints: 3, status: 'finished' },
    { sessionKey: 'heat-a', driverKey: 'd', driverName: 'D', finishPosition: 1, progressionPoints: 8, status: 'finished' },
  ]
  const qualifying = calculateAdvancement(sessions, [{ id: 'qualifying', sourceSessionKeys: ['qual'], destinationSessionKey: 'feature', criteria: 'qualifying-position', maxAdvancing: 1 }], results)
  assert.deepEqual(qualifying.assignments.feature.map((row) => row.driverKey), ['b'])
  const tieBreak = calculateAdvancement(sessions, [{ id: 'tie', sourceSessionKeys: ['heat-a'], destinationSessionKey: 'feature', criteria: 'finish-position', maxAdvancing: 1, tiebreaker: 'progression-points' }], results)
  assert.deepEqual(tieBreak.assignments.feature.map((row) => row.driverKey), ['d'])
  const manual = calculateAdvancement(sessions, [{ id: 'manual', sourceSessionKeys: ['heat-a'], destinationSessionKey: 'manual-final', criteria: 'manual', manualDriverKeys: ['z'] }], results, { manualDrivers: [{ driverKey: 'z', driverName: 'Zed' }] })
  assert.deepEqual(manual.assignments['manual-final'].map((row) => row.driverKey), ['z'])
  const missing = calculateAdvancement(sessions, [{ id: 'later', sourceSessionKeys: ['heat-a', 'qual'], destinationSessionKey: 'feature', criteria: 'finish-position' }], results.filter((row) => row.sessionKey === 'heat-a'))
  assert.match(missing.warnings[0], /Qualifying/)
  assert.throws(() => validateRaceFormat({ sessions, advancementRules: [{ id: 'bad-qual', sourceSessionKeys: ['heat-a'], destinationSessionKey: 'feature', criteria: 'qualifying-position' }] }), /qualifying sessions/)
})
