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
test('legacy links retain comparison slots and GT team mode', async () => {
  const query = new URLSearchParams({ driver1: 'ir:1', driver2: 'cup:2', driver3: 'name:Test 3',
    driver4: 'name:Test & Four', season: 'archive', series: 'gt' })
  const comparison = await serve('/driver-comparison?' + query + '&unrelated=test')
  const location = new URL(comparison.headers.get('Location'))
  assert.equal(location.pathname, '/driver-history')
  assert.deepEqual(Object.fromEntries(location.searchParams), Object.fromEntries(query))
  for (const path of ['/pages/gt-team-standings', '/pages/gt-league-team-standings/']) {
    const response = await serve(path + '?season=archive&class=gtp')
    const destination = new URL(response.headers.get('Location'))
    assert.equal(destination.pathname, '/pages/gt-standings')
    assert.deepEqual(Object.fromEntries(destination.searchParams), {season:'archive', class:'gtp', mode:'team'})
  }
})
test('Pages previews reject writes before storage or delivery and preserve public reads', async () => {
  const calls = []
  const run = (host, path, method) => onRequest({
    request: new Request('https://' + host + path, {method}),
    env: {}, data: {}, next: async () => { calls.push(path); return Response.json({ok:true}) },
  })
  const host = 'review.grr-web-beta.pages.dev'
  for (const path of ['/api/wrapped/event/2026','/api/gallery','/api/sponsorship','/api/account/racing-profile','/admin/api/gt']) {
    const res = await run(host,path,'POST')
    assert.equal(res.status,403)
    assert.match(res.headers.get('cache-control'),/no-store/)
  }
  assert.deepEqual(calls,[])
  assert.equal((await run(host,'/api/league-status','GET')).status,200)
  assert.equal((await run('www.grassrootsracing.org','/api/gallery','POST')).status,200)
  assert.deepEqual(calls,['/api/league-status','/api/gallery'])
})
test('the SPA fallback preserves XML and text responses when a browser also accepts HTML', async () => {
  for (const path of ['/sitemap.xml', '/robots.txt']) {
    const result = await onRequest({
      request: new Request(origin + path, {headers:{Accept:'text/html,application/xml;q=0.9,*/*;q=0.8'}}),
      env:{}, data:{},
      next: () => path === '/sitemap.xml' ? onRequestGet({env:{}}) : new Response('User-agent: *'),
    })
    assert.equal(result.status,200,path)
    assert.match(await result.text(),path === '/sitemap.xml' ? /<urlset/ : /User-agent/)
  }
})

test('sitemap follows Rally activation while omitting account, API and admin URLs', async () => {
  for (const active of [0,1]) {
    const response = await onRequestGet({env:{INDYCAR_DB:{prepare:()=>({first:async()=>({active})})}}})
    const body = await response.text()
    assert.equal(body.includes('/grrx-rally'), Boolean(active))
    assert.doesNotMatch(body,/\/(?:admin|my-grr|api)\b/)
  }
})
