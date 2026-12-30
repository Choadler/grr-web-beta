import test from 'node:test'
import assert from 'node:assert/strict'
import { compareTableCells } from './tablePresentation.ts'

test('table sorting preserves ties and places missing statistics last in either direction', () => {
  const data = ['—', '1,234', -5, '0', -10, '2', '10', 2]
  assert.deepEqual(data.slice().sort((a,b) => compareTableCells(a,b,'points',1)), [-10,-5,'0','2',2,'10','1,234','—'])
  assert.deepEqual(data.slice().sort((a,b) => compareTableCells(a,b,'points',-1)), ['1,234','10','2',2,'0',-5,-10,'—'])
})

test('table sorting compares display clocks, calendar dates and names naturally', () => {
  assert.ok(compareTableCells('1:02.5', '1:02.125', 'lap', 1) > 0)
  assert.ok(compareTableCells('59:59.900', '1:00:00.0', 'interval', 1) < 0)
  assert.ok(compareTableCells('December 28, 2025', 'January 1, 2026', 'date', 1) < 0)
  assert.ok(compareTableCells('Car 10', 'Car 2', 'team', 1) > 0)
  assert.ok(compareTableCells('DNF', 5, 'position', -1) > 0)
})
