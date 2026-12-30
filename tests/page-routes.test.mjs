import { test } from 'node:test'
import assert from 'node:assert/strict'
import { onRequest } from '../functions/_middleware.js'
import { onRequestGet } from '../functions/sitemap.xml.js'
import routes from '../seo-routes.json' with { type: 'json' }
import { existsSync } from 'node:fs'

const origin = 'https://www.grassrootsracing.org'
const serve = path => onRequest({
  request: new Request(origin + path, { headers: { Accept: 'text/html' } }),
  next: async () => new Response('SPA', { headers: { 'Content-Type': 'text/html' } }),
  env: {}, data: {},
})
test('public SEO routes and trailing slashes return page status with real social assets', async () => {
  for (const route of routes) {
    assert.equal((await serve(route.path)).status,200,route.path)
    if (route.path !== '/') assert.equal((await serve(route.path + '/')).status,200,route.path)
    assert(existsSync('public' + route.image), route.path)
  }
  assert.equal((await serve('/missing')).status,404)
  assert.equal((await serve('/grrx-rally/missing')).status,404)
  assert.equal((await serve('/assets/missing.js')).status,404)
  assert.equal((await serve('/driver-profile?name=Test')).status,200)
})
test('legacy redirects retain racing context and exclude unrelated query values', async () => {
  const result = await serve('/pages/gt-records?season=archive&unrelated=test')
  assert.equal(result.status,308)
  assert.equal(result.headers.get('Location'), origin + '/pages/gt-stats?view=records&season=archive')
})
test('sitemap follows Rally activation while omitting account, API and admin URLs', async () => {
  for (const active of [0,1]) {
    const response = await onRequestGet({env:{INDYCAR_DB:{prepare:()=>({first:async()=>({active})})}}})
    const body = await response.text()
    assert.equal(body.includes('/grrx-rally'), Boolean(active))
    assert.doesNotMatch(body,/\/(?:admin|my-grr|api)\b/)
  }
})
