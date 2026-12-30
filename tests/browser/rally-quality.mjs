
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fixture } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'

const require = createRequire(import.meta.url)
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await require(process.env.PLAYWRIGHT_MODULE || 'playwright')[engine].launch(
  engine === 'chromium' ? { executablePath: process.env.REVIEW_BROWSER || undefined } : {},
)
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  const settings = { leagueStatus: { 'grrx-rally': true } }
  const missing = new Set()
  await serveReviewBuild(context, settings, missing)
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  const writes = []
  let failPost = false
  let failRead = false
  let accept = false
  page.on('dialog', dialog => accept ? dialog.accept() : dialog.dismiss())
  page.on('pageerror', error => errors.push(error.message))
  await page.route(origin + '/admin/api/grrx-rally**', async route => {
    const request = route.request()
    if (request.method() !== 'POST') {
      if (failRead) return route.fulfill({status:503, json:{error:'Fixture unavailable'}})
      return route.fallback()
    }
    writes.push(request.postDataJSON())
    if (failPost) return route.fulfill({status:400, json:{error:'Fixture validation error'}})
    return route.fulfill({json:fixture(new URL(request.url()), settings)})
  })
  const goto = route => page.goto(origin + route, {waitUntil:'domcontentloaded'})
  const button = name => page.getByRole('button', { name, exact:true })
  const selectSeason = page.locator('.grrx-season-selector select')
  const selectEvent = page.locator('.grrx-event-selector select')
  const feedback = page.locator('.admin-notice--success')
  const checkWidth = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, page.url())

  const rallyReads = []
  const galleryReads = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === '/api/grrx-rally') rallyReads.push(url.search)
    if (url.pathname === '/api/gallery' && url.searchParams.get('league') === 'grrx-rally') galleryReads.push(url.searchParams)
  })
  const links = page.locator('.league-link-grid')
  const brief = page.locator('.league-brief-grid')
  const banner = page.locator('.league-race-banner')
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'))
  await goto('/grrx-rally')
  await brief.waitFor()
  assert.match(await banner.textContent(), /8:30 PM ET/)
  assert.equal(await links.locator('a').count(), 4)
  assert.equal(await brief.locator('.league-brief').count(), 2)
  assert.match(await brief.textContent(), /provisional.*Feature/i)
  assert.equal(await brief.getByRole('link', {name:'Full results'}).getAttribute('href'), '/grrx-rally/results?season=review&event=rally1')
  assert.equal(await page.locator('.league-callout a').count(), 1)
  assert.equal(await page.locator('.page-hero--compact').count(), 0)
  assert.deepEqual(rallyReads, [''])
  assert.equal(galleryReads.length, 1)
  assert.equal(galleryReads[0].get('limit'), '1')
  assert.equal(galleryReads[0].get('showcase'), '1')
  await checkWidth()
  await selectSeason.selectOption('archive')
  await page.locator('.page-hero').getByText(/Archived review season/).waitFor()
  assert.equal(await banner.count(), 0)
  assert.equal(await links.locator('a[href*="season=archive"]').count(), 4)
  assert.equal(await brief.locator('a[href*="season=archive"]').count(), 2)
  await selectSeason.selectOption('review')
  await banner.waitFor()
  await links.locator('a[href="/grrx-rally/schedule"]').click()
  await page.locator('.grrx-schedule').waitFor()
  await selectSeason.selectOption('archive')
  await page.locator('.grrx-schedule').getByText('Archived review season schedule').waitFor()
  assert.equal(await page.locator('.grrx-race').count(), 3)
  await page.locator('.grrx-race .button').first().click()
  await page.locator('.grrx-event-heading').waitFor()
  assert.equal(await selectEvent.inputValue(), 'rally0')
  await selectEvent.selectOption('rally1')
  assert.match(page.url(), /event=rally1/)
  await page.goBack()
  assert.equal(await selectEvent.inputValue(), 'rally0')
  await page.goForward()
  assert.equal(await selectEvent.inputValue(), 'rally1')
  assert.equal(await page.getByRole('table').count(), 2)
  assert.match(await page.getByRole('table').first().textContent(), /Advancing to Feature/)
  const region = page.locator('.table-scroll').first()
  await region.focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('.table-scroll')?.scrollLeft > 0)
  await page.locator('.league-nav').getByText('Standings', {exact:true}).click()
  await page.getByRole('table', {name:/driver standings/i}).waitFor()
  assert.equal(await selectSeason.inputValue(), 'archive')
  assert.equal(await page.locator('.league-nav [aria-current="page"]').count(), 1)
  await checkWidth()

  settings.leagueStatus['grrx-rally'] = false
  await goto('/grrx-rally?season=archive')
  await page.getByRole('navigation', {name:'Rally archives'}).waitFor()
  await brief.waitFor()
  assert.equal(await banner.count(), 0)
  assert.equal(await page.locator('.league-callout').count(), 0)
  await goto('/grrx-rally/results?event=outdated')
  await page.getByRole('navigation', {name:'Rally archives'}).waitFor()
  await page.waitForURL(/event=rally1/)
  await page.getByRole('navigation', {name:'Rally archives'}).getByText('Sporting Code').click()
  await page.locator('.grrx-sporting-code').waitFor()
  settings.empty = true
  await goto('/grrx-rally/results')
  await page.getByText(/No GRRx Rally results/).waitFor()
  settings.leagueStatus['grrx-rally'] = true
  await goto('/grrx-rally')
  await brief.getByText(/No published race results/).waitFor()
  assert.equal(await banner.count(), 0)
  settings.empty = false

  await page.setViewportSize({width:768, height:1024})
  failRead = true
  await goto('/admin/grrx-rally/roster')
  await button('Try again').waitFor()
  assert.equal(await page.getByText(/Loading GRRx Rally/).count(), 0)
  failRead = false
  await button('Try again').click()
  const rosterName = page.getByLabel('Driver name')
  await rosterName.fill('Review driver')
  failPost = true
  await button('Add driver').click()
  await page.getByText('Fixture validation error').waitFor()
  assert.equal(await rosterName.inputValue(), 'Review driver')
  failPost = false
  await button('Add driver').click()
  await feedback.waitFor()
  assert.equal(await rosterName.inputValue(), '')
  assert.deepEqual(writes.map(body => body.action), ['saveRosterEntry','saveRosterEntry'])

  await goto('/admin/grrx-rally/seasons')
  await button('New season').click()
  await page.getByLabel('Season name').fill('New review season')
  await page.getByLabel('Start date').fill('2027-03-02')
  await page.getByLabel('End date').fill('2027-03-01')
  await page.locator('#rally-date-error').waitFor()
  assert.equal(await button('Create season').isDisabled(), true)
  await page.getByLabel('End date').fill('2027-04-01')
  failPost = true
  await button('Create season').click()
  await page.getByText('Fixture validation error').waitFor()
  assert.equal(await page.getByLabel('Season name').inputValue(), 'New review season')
  assert.equal(await button('Create season').isEnabled(), true)
  failPost = false

  await goto('/admin/grrx-rally/formats')
  await page.getByLabel('Add session').selectOption('qualifying')
  const positions = page.getByPlaceholder('1, 2')
  await positions.pressSequentially('1, 2')
  assert.equal(await positions.inputValue(), '1, 2')
  await button('Save race format template').click()
  await feedback.waitFor()
  const format = writes.at(-1).template.config
  assert.deepEqual(format.sessions.map(s => s.order), [1,2,3])
  assert.deepEqual(format.advancementRules[0].eligiblePositions, [1,2])
  await checkWidth()

  await goto('/admin/grrx-rally/scoring')
  await button('Add position').click()
  assert.equal(await page.locator('.grrx-points-row').count(), 3)
  await button('Add bonus').click()
  await page.locator('.grrx-bonus-row').getByLabel('Points', {exact:true}).fill('1.5')
  await button('Save scoring configuration').click()
  await feedback.waitFor()
  assert.equal(writes.at(-1).template.config.bonuses[0].points, 1.5)
  await checkWidth()

  await goto('/admin/grrx-rally/schedule')
  await page.getByLabel('Race type').selectOption('heat')
  await page.getByLabel('Race format template').selectOption('review-format')
  await page.getByText('Heat 1 → Feature').waitFor()
  assert.equal(await button('Create event').isDisabled(), true)
  await goto('/admin/grrx-rally/rules')
  const beforeCancel = writes.length
  await button('Publish Sporting Code').click()
  await goto('/admin/grrx-rally/results?event=rally1')
  await button('Save grid').click()
  await button('Save session results').click()
  await button('Calculate advancement').click()
  await button('Cancel session').click()
  assert.equal(writes.length, beforeCancel)
  await page.locator('.grrx-results-toolbar select').selectOption('feature')
  await page.getByLabel('Laps', {exact:true}).first().fill('7')
  await page.locator('.grrx-results-toolbar select').selectOption('heat')
  assert.equal(await page.locator('.grrx-results-toolbar select').inputValue(), 'feature')
  assert.equal(await page.getByLabel('Laps', {exact:true}).first().inputValue(), '7')
  accept = true
  await button('Save session results').click()
  await feedback.waitFor()
  assert.equal(writes.at(-1).sessionKey, 'feature')
  assert.equal(writes.at(-1).results[0].lapsCompleted, 7)
  assert.equal(writes.at(-1).confirmReplaceResults, true)
  await page.locator('.grrx-admin-season-bar select').selectOption('archive')
  await page.getByLabel('Select event').waitFor()
  assert.doesNotMatch(page.url(), /event=/)
  await checkWidth()
  assert.deepEqual([...missing], [])
  assert.deepEqual(errors, [])
  console.log(engine, 'Rally fixtures passed, intercepted writes', writes.map(body => body.action))
} finally {
  await browser.close()
}
