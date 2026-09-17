import test from 'node:test'
import assert from 'node:assert/strict'
import { createSplashGate, simpaticoSeenKey } from './simpaticoSplash.ts'

function memoryStorage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('direct home claims once, persists at opening, and never reclaims after refresh or remount', () => {
  const storage = memoryStorage()
  const claim = createSplashGate('/')
  assert.equal(claim('/', () => storage), true)
  assert.equal(storage.getItem(simpaticoSeenKey), '1')
  assert.equal(claim('/', () => storage), false)
  assert.equal(claim('/schedule', () => storage), false)
  assert.equal(claim('/', () => storage), false)
  assert.equal(createSplashGate('/')('/', () => storage), false)
})

test('a new tab can open directly on another page, but internal navigation cannot reopen', () => {
  const storage = memoryStorage()
  const claim = createSplashGate('/schedule')
  assert.equal(claim('/schedule', () => storage), true)
  assert.equal(claim('/', () => storage), false)
  assert.equal(storage.getItem(simpaticoSeenKey), '1')
  assert.equal(createSplashGate('/')('/', () => storage), false)
})

test('a separate tab storage opens again, regardless of another tab having seen it', () => {
  const firstTab = memoryStorage()
  const nextTab = memoryStorage()
  assert.equal(createSplashGate('/')('/', () => firstTab), true)
  assert.equal(createSplashGate('/')('/', () => firstTab), false)
  assert.equal(createSplashGate('/pages/gt-league')('/pages/gt-league', () => nextTab), true)
})

test('current route must still match the entry route; query and fragment do not change pathname', () => {
  const storage = memoryStorage()
  const claim = createSplashGate(new URL('https://example.org/?campaign=sponsor#home').pathname)
  assert.equal(claim('/schedule', () => storage), false)
  assert.equal(storage.getItem(simpaticoSeenKey), null)
  assert.equal(claim('/', () => storage), true)
})

test('any existing marker suppresses display', () => {
  const storage = memoryStorage()
  storage.setItem(simpaticoSeenKey, '')
  assert.equal(createSplashGate('/')('/', () => storage), false)
})

test('blocked access, reads, writes, and silently rejected writes fail closed', () => {
  const fail = () => { throw new Error('Storage blocked') }
  for (const storage of [fail, () => ({ getItem: fail, setItem: fail }), () => ({ getItem: () => null, setItem: fail }), () => ({ getItem: () => null, setItem: () => {} })]) {
    const claim = createSplashGate('/')
    assert.equal(claim('/', storage), false)
    assert.equal(claim('/', () => memoryStorage()), false)
  }
})
