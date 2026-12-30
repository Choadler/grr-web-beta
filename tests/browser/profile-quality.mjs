import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fixture, driver, recapRoute, recapSlug } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await playwright[engine].launch({ executablePath: process.env.REVIEW_BROWSER || undefined })

try {
  const context = await browser.newContext({
    viewport: { width: 320, height: 700 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  await serveReviewBuild(context)
  // Simulate unsupported clipboard, stale links, a missing avatar, and failed saves without leaving the browser.
  await context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let profileAttempts = 0, saveAttempts = 0, galleries = 0, recapAttempts = 0
  let deletionAttempts = 0, releaseDeletion
  const waitForReview = new Promise(resolve => { releaseDeletion = resolve })
  const location = { id: 123, city: 'Review City', region: 'Test Region', countryCode: 'US' }
  const recapApi = '/api/wrapped/driver/2026/' + recapSlug
  const payload = path => fixture(new URL(path, origin))
  await page.route(origin + '/api/**', async route => {
    const req = route.request()
    const { pathname } = new URL(req.url())
    const reply = (json, status = 200) => route.fulfill({ json, status })
    if (pathname === '/api/driver-comparison') {
      const data = structuredClone(payload(pathname))
      data.cup.seasons[0].champions = [{ driverId: '41', classLabel: 'Invitational Endurance Touring Championship' }]
      const race = data.cup.races[0]
      race.eventName = 'Review Endurance ' + 'Circuit'.repeat(10)
      for (const [i, name] of ['Morgan Reed', 'Sam Taylor', 'Taylor ' + 'Example'.repeat(11)].entries()) {
        data.cup.results.push({ ...data.cup.results[0], driverId: 55 + i, customerId: 55 + i,
          driver: name, finish: i + 2, classPosition: i + 2, overallPosition: i + 2, points: -10, start: 0 })
      }
      return reply(data)
    }
    if (pathname === '/api/driver-profile') {
      if (++profileAttempts === 1) return reply({ error: 'unavailable' }, 503)
      return reply({ ...payload(pathname), avatar: '/assets/missing-avatar.png' })
    }
    if (pathname === '/api/account/hometowns') return reply({ places: [location] })
    if (pathname === '/api/account/delete') {
      assert.equal(req.postDataJSON().confirm, true)
      deletionAttempts++
      await waitForReview
      return reply({})
    }
    if (pathname === '/api/account/sync') return reply({ error: 'sign_in_required' }, 401)
    if (pathname === '/api/account/racing-profile') {
      const { hometownId, showHometown } = req.postDataJSON()
      assert.equal(hometownId, location.id)
      assert.equal(showHometown, true)
      if (++saveAttempts === 1) return reply({ error: 'invalid_hometown' }, 400)
      return reply({ racingProfile: { hometown: location, showHometown, showFlag: false, countryCode: null } })
    }
    if (pathname === '/api/wrapped/me/2026') {
      const visible = req.method() !== 'POST' || req.postDataJSON().visible
      return reply({ status: 'unlocked', editions: [{ year: 2026, driver: 'ir:41', slug: recapSlug, visible, recap: payload(recapApi) }] })
    }
    if (pathname === recapApi && ++recapAttempts === 1) return reply({ error: 'Failed to fetch' }, 503)
    if (pathname === '/api/gallery') galleries++
    return route.fallback()
  })
  const go = async path => page.goto(origin + path, { waitUntil: 'networkidle' })
  const button = name => page.getByRole('button', { name, exact: true })
  const visible = locator => locator.waitFor({ state: 'visible' })
  const fit = async () => {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: width === 768 ? 1024 : 800 })
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url() + ' at ' + width)
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }
  const path = '/driver-history?' + new URLSearchParams({ driver1: 'name:' + driver.toLowerCase(), season: 'retired' })
  await go(path)
  assert.equal(await page.locator('main').count(), 1)
  await visible(page.getByText(/season is unavailable/))
  assert.equal(await page.locator('#driver-race-history tbody tr').count(), 3)
  await button('Copy Link').click()
  assert.equal(await page.getByLabel('Driver Search link').inputValue(), page.url())
  await button('Cup').click()
  await page.locator('.comparison-filterbar select').selectOption('cup:review')
  assert.equal(await page.locator('#driver-race-history tbody tr').count(), 1)
  await page.goBack()
  assert.equal(await page.locator('.comparison-filterbar select').inputValue(), 'all')
  await page.goForward()
  assert.equal(await page.locator('.comparison-filterbar select').inputValue(), 'cup:review')
  await page.locator('.driver-history-stat-grid button').filter({ hasText: 'Poles' }).click()
  await visible(page.getByText(/No races match this statistic/))
  await button('Show all races').click()
  await page.locator('#driver-race-history summary').first().click()
  await visible(page.locator('#driver-race-history .comparison-race-detail').first())
  await page.setViewportSize({ width: 320, height: 760 })
  assert(await page.locator('.driver-history-table').evaluate(table => {
    table.scrollLeft = table.scrollWidth
    const detail = table.querySelector('details[open] .comparison-race-detail').getBoundingClientRect()
    const track = table.querySelector('tbody .table-name-cell').getBoundingClientRect()
    return Math.max(track.right, table.getBoundingClientRect().left) <= detail.left + 1 &&
      detail.right <= table.getBoundingClientRect().right + 1
  }), 'The track column should not cover expanded details at 320px')
  await fit()
  for (const [i, search] of ['Morgan', 'Sam', 'Taylor'].entries()) {
    await button('+ Add Driver').click()
    const input = page.getByRole('combobox', { name: 'Driver ' + (i + 2), exact: true })
    await input.fill(search)
    await input.press('ArrowDown')
    assert(await input.getAttribute('aria-activedescendant'))
    await input.press('Enter')
    if (i === 0) {
      await visible(button('Share Comparison'))
      await button('Copy Link').click()
      assert.equal(await page.getByLabel('Driver Search link').inputValue(), page.url())
      const [download] = await Promise.all([page.waitForEvent('download'), button('Share Comparison').click()])
      assert.equal(download.suggestedFilename(), 'grr-driver-comparison.png')
    }
    await fit()
  }
  assert.equal(await page.locator('.multi-driver-grid article').count(), 4)
  await button('Remove driver 3').click()
  await page.waitForFunction(() => document.querySelectorAll('.multi-driver-grid article').length === 3)
  assert.equal(await page.locator('.multi-driver-grid article').count(), 3)
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('.multi-driver-grid article').count(), 3)
  await go('/driver-profile?name=Alexandra')
  await button('Try again').click()
  await visible(page.locator('.member-stats-grid'))
  await visible(page.locator('.public-driver-initials'))
  const title = page.locator('.public-driver-title summary').first()
  await title.press('Enter')
  await visible(title.locator('.public-driver-title-label'))
  assert(await title.evaluate(control => control.getBoundingClientRect().bottom <= control.closest('li').getBoundingClientRect().bottom))
  await title.press('Space')
  assert(!await title.locator('.public-driver-title-label').isVisible())
  await button('Copy Profile Link').click()
  assert.equal(await page.getByLabel('Copy this public profile link').inputValue(), page.url())
  await go('/my-grr/settings')
  await page.getByLabel('City or town').fill('Re')
  await button('Find Hometown').click()
  await page.getByRole('radio', { name: /Review City/ }).check()
  await page.getByRole('checkbox', { name: 'Hometown' }).check()
  await visible(page.getByText('You have unsaved changes.'))
  await button('Save Racing Profile').click()
  await visible(page.getByText(/couldn’t verify that hometown/))
  assert(await page.getByRole('checkbox', { name: 'Hometown' }).isChecked())
  await button('Save Racing Profile').click()
  await visible(page.getByText('Racing profile saved.'))
  await button('Remove hometown').click()
  assert.equal(await page.getByText('Racing profile saved.').count(), 0)
  await button('Undo changes').click()
  assert(await page.getByRole('checkbox', { name: 'Hometown' }).isChecked())
  assert(await button('Save Racing Profile').isDisabled())
  assert.equal(saveAttempts, 2)
  await fit()
  await button('Request Account Deletion').click()
  await button('Cancel').click()
  assert.equal(deletionAttempts, 0)
  await button('Request Account Deletion').click()
  await button('Confirm Deletion Request').dblclick()
  assert(await button('Submitting request…').isDisabled())
  assert(await button('Cancel').isDisabled())
  releaseDeletion()
  await visible(page.getByText('Account deletion requested.'))
  assert.equal(deletionAttempts, 1)
  await go('/my-grr/settings')
  await button('Refresh Discord Membership').click()
  await visible(page.getByRole('heading', { name: 'Sign in to My GRR' }))
  assert.equal(await button('Request Account Deletion').count(), 0)
  await go(recapRoute)
  await visible(page.getByRole('alert').filter({ hasText: /GRR Wrapped is temporarily unavailable/ }))
  await button('Try again').click()
  await button('Share and export').click()
  await page.getByLabel('Public Wrapped link').focus()
  await page.keyboard.press('Escape')
  assert(await button('Share and export').evaluate(element => document.activeElement === element))
  await go('/wrapped/2026')
  const before = galleries
  assert(before > 0)
  const visibility = page.getByRole('checkbox', { name: 'Make this Wrapped public' })
  assert(await visibility.isChecked())
  await visibility.click()
  await visible(page.getByText('This Wrapped is private.'))
  assert(!await visibility.isChecked())
  await page.waitForLoadState('networkidle')
  assert.equal(galleries, before)
  await button('Share and export').click()
  assert.equal(await page.getByLabel('Public Wrapped link').count(), 0)
  await fit()
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ engine, profileAttempts, saveAttempts, deletionAttempts, recapAttempts, additionalGalleryRequests: galleries - before, errors }))
} finally {
  await browser.close()
}
