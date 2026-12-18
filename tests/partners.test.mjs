import assert from 'node:assert/strict'
import { test } from 'node:test'
import { partnerFixture } from './partner-directory-fixture.mjs'

test('Partner directory permissions, revision conflicts, ordering, cache invalidation and image lifecycle', async t => {
  const origin = 'http://localhost:4173'
  const { sqlite, objects, serve, cookies } = await partnerFixture(origin)
  t.after(() => sqlite.close())
  const cache = new Map()
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network request') })
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { default: {
    match: async key => cache.get(key.url)?.clone(),
    put: async (key, res) => cache.set(key.url, res.clone()),
    delete: async key => cache.delete(key.url),
  } } })
  t.after(() => { delete globalThis.caches })
  const read = (path, role) => serve(new Request(origin + path, { headers: role ? { Cookie: cookies[role] } : {} }))
  const write = (values, role = 'admin', site = origin) => {
    const form = new FormData()
    for (const [key, value] of Object.entries(values)) form.set(key, value)
    return serve(new Request(origin + '/admin/api/partners', { method: 'POST', headers: { Origin: site, Cookie: cookies[role] ?? '' }, body: form }))
  }
  const publicList = async () => (await (await read('/api/partners')).json()).partners
  const seed = (await publicList())[0]
  assert.equal(seed.code, 'GRASSROOTS')
  assert.equal(seed.active, undefined)
  assert.equal(cache.size, 1)
  await read('/api/partners?tracking=1')
  assert.equal(cache.size, 1)
  assert.equal((await read('/admin/api/partners')).status, 401)
  assert.equal((await write({}, 'guest')).status, 401)
  assert.equal((await write({}, 'user')).status, 403)
  assert.equal((await write({}, 'admin', 'https://other.example')).status, 403)
  assert.equal((await serve(new Request(origin + '/api/partners', { method: 'POST' }))).status, 405)
  const logo = new Blob([Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAD8D+JaQAA3AAAAAA', 'base64')], { type: 'image/webp' })
  const create = { action: 'save', revision: '0', name: 'Fixture', website: 'https://example.test', description: 'Local test only', position: '1', active: 'true', logo }
  for (const invalid of [{ name: '  ' }, { description: '' }, { website: 'invalid' }, { website: 'file:///directory' }, { logo: '' }, { logo: new Blob(['invalid'], { type: 'image/webp' }) }, { position: '3' }]) {
    assert.equal((await write({ ...create, ...invalid })).status, 400)
  }
  const race = await Promise.all([write(create), write(create)])
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
  assert.equal(objects.size, 1)
  assert.equal(cache.size, 0)
  const entries = await publicList()
  assert.deepEqual(entries.map(row => row.name), ['Fixture', seed.name])
  const { id, logo: image } = entries[0]
  assert.equal((await read(image)).status, 200)
  assert.equal((await write({ ...create, revision: '1', id, name: 'Edited' })).status, 200)
  assert.equal(objects.size, 1)
  assert.equal((await read(image)).status, 404)
  const replaced = (await publicList())[0]
  assert.equal(replaced.name, 'Edited')
  assert.notEqual(replaced.logo, image)
  assert.equal((await write({ action: 'move', revision: '2', id, position: '2' })).status, 200)
  assert.deepEqual((await publicList()).map(row => row.id), [seed.id, id])
  assert.equal((await write({ action: 'status', revision: '3', id, active: 'false' })).status, 200)
  assert.deepEqual((await publicList()).map(row => row.id), [seed.id])
  assert.equal((await read(replaced.logo)).status, 404)
  assert.equal((await read('/admin' + replaced.logo, 'admin')).status, 200)
  assert.equal((await write({ action: 'status', revision: '4', id, active: 'true' })).status, 200)
  assert.equal((await read(replaced.logo)).status, 200)
  assert.equal((await write({ action: 'delete', revision: '1', id })).status, 409)
  assert.equal((await write({ action: 'delete', revision: '5', id })).status, 200)
  assert.equal(objects.size, 0)
  assert.equal((await read(replaced.logo)).status, 404)
  assert.equal((await write({ action: 'status', revision: '6', id: seed.id, active: 'false' })).status, 200)
  assert.deepEqual(await publicList(), [])
  assert.equal(sqlite.prepare('SELECT count(*) FROM partners').get()['count(*)'], 1)
})
