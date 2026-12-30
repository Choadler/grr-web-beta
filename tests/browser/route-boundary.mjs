import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { origin, serveReviewBuild } from './site.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await playwright[engine].launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  const missing = new Set()
  await serveReviewBuild(context, {}, missing)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const requests = []
  page.on('request', request => requests.push(request.url()))

  for (const league of ['gt', 'indycar']) {
    const base = '/admin/' + league
    const url = tool => base + '/' + tool + '?season=archive'
    const nav = page.locator('.admin-function-nav')
    await page.goto(origin + url('seasons'))
    for (const tool of ['points', 'schedule', 'results', 'seasons']) {
      await nav.locator('a[href="' + url(tool) + '"]').click()
      await nav.locator('a[aria-current="page"][href="' + url(tool) + '"]').waitFor()
      assert.equal(await page.locator('.admin-season-context select').inputValue(), 'archive')
    }
    const reads = requests.filter(address => address === origin + '/admin/api/' + league)
    assert.equal(reads.length, 1, league + ' tools should share one administration load')
  }

  // A failed route should recover through ordinary SPA navigation without a reload.
  await page.route('**/assets/PartnersPage-*.js', route => route.abort(), { times: 1 })
  const primary = page.getByRole('navigation', { name: 'Primary' })
  const retry = page.getByRole('alert').getByRole('link', { name: 'Try again' })
  const documentStart = await page.evaluate(() => performance.timeOrigin)
  await primary.getByRole('link', { name: 'Partners', exact: true }).click()
  assert.equal(await retry.getAttribute('href'), '/partners')
  await page.getByRole('link', { name: 'Grassroots Racing home' }).click()
  await page.locator('#home-title').waitFor()
  assert.equal(await page.evaluate(() => performance.timeOrigin), documentStart)

  // Admin retry must go to the clean dashboard without replaying query parameters.
  await page.route('**/assets/GtAdminPage-*.js', route => route.abort(), { times: 1 })
  await page.goto(origin + '/admin/gt/seasons?season=archive')
  assert.equal(await retry.getAttribute('href'), '/admin')
  await retry.click()
  await page.locator('#admin-title').waitFor()
  assert.equal(page.url(), origin + '/admin')
  await page.goto(origin + '/pages/gt-team-standings?season=archive&class=gt3-am')
  await page.getByRole('table',{name:/Historic GT3 AM Team/}).waitFor()
  const league = new URL(page.url())
  assert.equal(league.pathname, '/pages/gt-standings')
  assert.equal(league.searchParams.get('season'), 'archive')
  assert.equal(league.searchParams.get('class'), 'gt3-am')
  await page.getByRole('navigation',{name:'Footer'}).getByRole('link',{name:'Driver Search'}).click()
  await page.waitForURL(origin + '/driver-history')

  // Both origins are served from dist with API and third-party traffic intercepted.
  const previewSizes = new Map()
  for (const preview of [true,false]) {
    const host = preview ? 'https://review.grr-web-beta.pages.dev' : 'https://www.grassrootsracing.org'
    const isolated = await browser.newContext({ serviceWorkers:'block', reducedMotion:'reduce' })
    await serveReviewBuild(isolated, {guest:true}, missing, host)
    const tab = await isolated.newPage()
    tab.setDefaultTimeout(8000)
    const posts = [], widgets = [], accountRequests = []
    tab.on('request', req => {
      if (req.url().startsWith(host + '/api/account/')) accountRequests.push(req.url())
      if (req.method()==='POST') posts.push(new URL(req.url()).pathname)
      if (req.url().startsWith('https://challenges.cloudflare.com/')) widgets.push(req.url())
    })
    await tab.goto(host + '/wrapped/2026/community', {waitUntil:'networkidle'})
    assert.equal(posts.includes('/api/wrapped/event/2026'), !preview)
    for (const width of [1340, 896, 390]) {
      await tab.setViewportSize({width, height: 844})
      if (width === 390) await tab.getByRole('button', {name: 'Open menu'}).click()
      const signIn = tab.locator('header').getByRole('link', {name: 'Sign In', exact: true})
      await signIn.waitFor()
      assert.equal(await signIn.getAttribute('href'), preview ? null : '/api/account/auth/start?wrapped=2026')
      assert.equal(await signIn.isDisabled(), preview)
      const size = await signIn.evaluate(el => [el.offsetWidth, el.offsetHeight])
      if (preview) previewSizes.set(width, size)
      else assert.deepEqual(size, previewSizes.get(width))
    }
    if (preview) assert.deepEqual(accountRequests, [])
    await tab.keyboard.press('Escape')
    await tab.setViewportSize({width:1280, height:720})
    for (const path of ['/gallery','/donate#sponsor-a-race']) {
      await tab.goto(host + path,{waitUntil:'networkidle'})
      assert.equal(await tab.getByText(/preview is read-only/).count(), preview ? 1 : 0)
      assert.ok(await tab.locator('form button[type=submit]').first().isDisabled())
    }
    assert.equal(widgets.length,preview ? 0 : 2)
    if (preview) assert.deepEqual(posts,[])
    await isolated.close()
  }
  assert.deepEqual([...missing], [])
  console.log(engine, 'passed shared GT and IndyCar loads, route recovery, redirects, production and preview behavior')
} finally {
  await browser.close()
}
