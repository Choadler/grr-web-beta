import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { origin, serveReviewBuild } from './site.mjs'
import { database } from '../review-database.mjs'
import { onRequest as steward } from '../../functions/admin/api/gt/stewarding.js'
import { onRequestGet as archive } from '../../functions/api/gt-stewarding.js'
import {
  onRequestGet as gtAdmin,
  onRequestPost as raceImport,
} from '../../functions/admin/api/gt/[[path]].js'
import { loadGt } from '../../functions/api/gt.js'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const output = process.argv[2] || join(tmpdir(), 'grr-stewarding-browser')
await mkdir(output, { recursive: true })
const { sqlite, db } = database(),
  env = { INDYCAR_DB: db },
  data = { memberAdmin: { permission: 'admin', discord_id: 'browser-fixture', id: 'test' } }
sqlite.exec(`INSERT INTO gt_seasons(id,name,status) VALUES('local-browser','Local browser fixture','active');
 INSERT INTO gt_season_classes(season_id,class_key,label) VALUES('local-browser','touring','Touring');
 INSERT INTO gt_events(id,season_id,round_number,race_date,track,laps) VALUES('local-race','local-browser',2,'2026-12-01','Test circuit',10);
 INSERT INTO gt_format_points_configs(season_id,format_key,config_json) VALUES('local-browser','standard','{"positions":[{"position":1,"points":20},{"position":2,"points":15}],"fastestLapBonus":5}')`)
const drivers = ['Avery Test', 'Morgan Test', 'Taylor Test'].map((driver, i) => ({
  driver,
  customerId: i + 70,
  team: 'Fixture team',
  car: 'GT',
  classKey: 'touring',
  overallPosition: i + 1,
  start: i + 1,
  laps: i === 2 ? 9 : 10,
  lapsLed: i === 2 ? 0 : 5,
  incidents: 0,
  interval: String(i * 12345),
  status: i === 2 ? 'Disqualified' : 'Running',
  bestLapTime: 850000 + i * 200,
}))
const imported = await raceImport({
  env,
  data,
  waitUntil() {},
  request: new Request(origin + '/admin/api/gt', {
    method: 'POST',
    body: JSON.stringify({
      action: 'publishResults',
      eventId: 'local-race',
      seasonId: 'local-browser',
      drivers,
      preview: { subsessionId: 12 },
      rawJson: {
        data: {
          session_results: [
            {
              simsession_name: 'RACE',
              results: drivers.map((d, i) => ({
                cust_id: d.customerId,
                finish_position: i,
                laps_complete: d.laps,
                car_number: '0' + (i + 1),
                interval: i * 12345,
              })),
            },
          ],
        },
      },
    }),
  }),
})
assert.equal(imported.status, 200)
const browser = await chromium.launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  await serveReviewBuild(context)
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      handler = {
        '/admin/api/gt': gtAdmin,
        '/admin/api/gt/stewarding': steward,
        '/api/gt-stewarding': archive,
        '/api/gt': loadGt,
      }[url.pathname]
    if (!handler) return route.fallback()
    const res = await handler({
      env,
      data,
      waitUntil() {},
      request: new Request(url, {
        method: request.method(),
        headers: request.headers(),
        body: request.method() === 'POST' ? request.postData() : undefined,
      }),
    })
    return route.fulfill({
      status: res.status,
      contentType: 'application/json',
      body: await res.text(),
    })
  })
  const p = await context.newPage()
  p.setDefaultTimeout(8000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(origin + '/admin/gt/stewarding')
  await p.getByRole('button', { name: 'R2 · Test circuit' }).click()
  await p.getByRole('button', { name: 'Issue decision' }).click()
  await p.getByLabel('Race participant').selectOption('id:70')
  await p.getByLabel('Ticket #', { exact: true }).fill('0007-T')
  await p.getByLabel('Time of incident (session clock)').fill('12:34')
  await p
    .getByLabel('Fact', { exact: true })
    .fill('A long finding for the isolated printing fixture. '.repeat(80))
  await p.getByLabel('Infringement', { exact: true }).fill('Fixture infringement')
  await p
    .getByLabel('Reason', { exact: true })
    .fill('A long reason to verify pagination, wrapping and readability. '.repeat(50))
  await p
    .locator('.steward-editor select')
    .filter({ has: p.locator('option[value="time"]') })
    .selectOption('time')
  await p.getByRole('button', { name: '+5s', exact: true }).click()
  await p.getByRole('button', { name: 'Save draft' }).click()
  await p.getByRole('button', { name: 'Edit draft' }).click()
  const clock = p.getByLabel('Time of incident (session clock)')
  await clock.fill('')
  const previewButton = p.getByRole('button', { name: 'Preview decision and impact' })
  await previewButton.click()
  const alert = p.locator('.steward-editor').getByRole('alert')
  await alert.waitFor()
  assert.match(await alert.innerText(), /Time of incident/)
  const feedback = p.locator('.steward-editor-feedback')
  await p.waitForFunction(() =>
    document.activeElement?.classList.contains('steward-editor-feedback'),
  )
  assert(await feedback.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
  assert.equal(await p.getByRole('button', { name: 'Submit decision' }).count(), 0)
  await clock.fill('12:34')
  await previewButton.click()
  await p.getByRole('heading', { name: 'Decision preview' }).waitFor()
  await p.waitForFunction(() =>
    document.activeElement?.classList.contains('steward-editor-feedback'),
  )
  assert(await feedback.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
  await p.getByText('Projected race classification', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Submit decision', exact: true }).click()
  await p.getByRole('link', { name: 'Published document' }).click()
  await p.locator('.steward-document').waitFor()
  const id = p.url().split('/').at(-1)
  assert.equal(
    sqlite.prepare('SELECT ticket FROM gt_steward_decisions WHERE id=?').get(id).ticket,
    '0007-T',
  )
  const revision = p.getByRole('combobox', { name: 'Document version' })
  assert.equal(await revision.inputValue(), '1')
  const detail = p.locator('.steward-detail')
  const archiveLink = detail.getByRole('link', { name: 'GT Stewarding archive' })
  assert.equal(await archiveLink.getAttribute('href'), '/pages/gt-stewarding')
  const profileLink = detail.getByRole('link', { name: 'Driver profile' })
  assert.equal(new URL(await profileLink.getAttribute('href'), origin).searchParams.get('name'), 'Avery Test')
  for (const width of [320, 390, 540, 680, 768, 1280]) {
    await p.setViewportSize({ width, height: 900 })
    const layout = await detail.evaluate((el) => {
      const sheet = el.querySelector('.steward-document').getBoundingClientRect()
      const tools = el.querySelector('.steward-actions').getBoundingClientRect()
      const field = el.querySelector('select').getBoundingClientRect()
      const controls = [...el.querySelectorAll('a, select, button')]
      return {
        aligned: Math.abs(sheet.left - tools.left) <= 1 && Math.abs(sheet.right - tools.right) <= 1 &&
          Math.abs(sheet.left - field.left) <= 1,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        clipped: controls.filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().height < 44)
          .map((c) => c.textContent),
      }
    })
    assert.deepEqual(layout, { aligned: true, overflow: false, clipped: [] }, 'Decision controls at ' + width)
    if (width === 390 || width === 1280) {
      await p.screenshot({ path: join(output, width === 390 ? 'phone.png' : 'desktop.png') })
    }
  }
  const pdf = p.waitForEvent('download')
  await p.getByRole('button', { name: 'Download PDF' }).click()
  await (await pdf).saveAs(join(output, 'decision.pdf'))
  const png = p.waitForEvent('download')
  await p.getByRole('button', { name: 'Download PNG' }).click()
  await (await png).saveAs(join(output, 'decision.png'))
  await p.emulateMedia({ media: 'print' })
  await p.pdf({ path: join(output, 'print.pdf'), format: 'Letter' })
  assert.equal(await p.getByRole('button', { name: 'Download PDF' }).isVisible(), false)
  await p.emulateMedia({ media: 'screen' })
  await p.goto(p.url() + '?version=999')
  await p.getByRole('link', { name: 'View current version' }).click()
  await revision.waitFor()
  assert.equal(new URL(p.url()).search, '')
  assert.equal(await revision.inputValue(), '1')
  await p.getByRole('link', { name: 'Race results', exact: true }).last().click()
  await p.getByText('Unofficial Results', { exact: true }).waitFor()
  const showOriginal = p.getByRole('button', { name: 'View original results' })
  const showCurrent = p.getByRole('button', { name: 'View current results' })
  const original = p.locator('.data-table--gt-original')
  const classification = p.locator('main table')
  const firstDriver = classification.locator('td[data-column="driver"] a').first()
  await firstDriver.waitFor()
  const currentLeader = await firstDriver.innerText()
  const requests = []
  p.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === '/api/gt-stewarding' && url.searchParams.has('event')) requests.push(url.searchParams.has('original'))
  })
  for (const tab of ['Overall', 'Touring']) {
    await showOriginal.click()
    await p.getByText('Original imported results', { exact: true }).waitFor()
    await original.locator('tbody tr').first().waitFor()
    await p.getByRole('button', { name: tab, exact: true }).click()
    await p.getByRole('button', { name: tab, exact: true, pressed: true }).waitFor()
    assert.equal(await classification.count(), 1)
    assert.equal(await original.locator('tbody tr').count(), drivers.length)
    assert.equal(await firstDriver.innerText(), drivers[0].driver)
    assert.equal(await original.locator('td[data-column="class"]').first().textContent(), 'Touring')
    assert.equal(await original.locator('.gt-result-penalty').count(), 0)
    await p.setViewportSize({ width: 390, height: 844 })
    await original.getByRole('button', { name: 'Race details for Avery Test' }).click()
    await original.locator('.gt-result-detail').getByText('Fixture team').waitFor()
    await p.setViewportSize({ width: 1280, height: 900 })
    await showCurrent.click()
    await classification.locator('td[data-column="interval"]').first().waitFor()
    assert.equal(await original.count(), 0)
    assert.equal(await classification.count(), 1)
    assert.equal(await p.locator('#stewards-decisions').count(), 1)
    assert.equal(await firstDriver.innerText(), currentLeader)
    assert.equal(await p.getByRole('button', { name: tab, exact: true, pressed: true }).count(), 1)
  }
  assert.deepEqual(requests, [true])
  await p.goto(origin + '/pages/gt-stewarding')
  await p.getByRole('link', { name: 'Ticket 0007-T · Avery Test' }).waitFor()
  await p.goto(origin + '/admin/gt/stewarding')
  await p.getByRole('button', { name: 'R2 · Test circuit' }).click()
  for (const [ticket, driver] of [
    ['0008-T', 'id:71'],
    ['0009-T', 'id:72'],
  ]) {
    await p.getByRole('button', { name: 'Issue decision' }).click()
    await p.getByLabel('Race participant').selectOption(driver)
    await p.getByLabel('Ticket #', { exact: true }).fill(ticket)
    await p.getByLabel('Time of incident (session clock)').fill('17:12')
    await p.getByLabel('Fact', { exact: true }).fill('Car exceeded the track limits.')
    await p.getByLabel('Infringement', { exact: true }).fill('Track limits')
    await p.getByLabel('Reason', { exact: true }).fill('Recorded on the final lap.')
    await p.getByRole('button', { name: 'Save draft' }).click()
    await p
      .locator('.steward-section .gt-ticket[data-status="draft"]')
      .filter({ hasText: ticket })
      .waitFor()
  }
  const official = p.getByRole('button', { name: 'Mark race as official' })
  assert(await official.isDisabled())
  await p.getByRole('button', { name: 'Submit all drafts (2)', exact: true }).click()
  const batch = p.getByRole('group', { name: 'Review all drafts' })
  await batch.getByRole('heading', { name: 'Championship impact' }).waitFor()
  assert.equal(await batch.locator('details').count(), 2)
  await batch.getByRole('button', { name: 'Publish 2 decisions' }).click()
  await p.waitForFunction(
    () =>
      document.querySelectorAll('.steward-section .gt-ticket[data-status="published"]').length ===
      3,
  )
  await p.getByText('Published all 2 decisions.', { exact: true }).waitFor()
  assert(await official.isEnabled())
  assert.equal(
    sqlite
      .prepare("SELECT classification_official AS official FROM gt_events WHERE id='local-race'")
      .get().official,
    0,
  )
  await p.goto(origin + '/pages/gt-stewarding')
  await p.getByRole('heading', { name: 'GT Stewarding', exact: true }).waitFor()
  await p.getByRole('link', { name: 'Ticket 0007-T · Avery Test' }).waitFor()
  const tiles = p.locator('.gt-tickets')
  await tiles.screenshot({ path: join(output, 'penalty-tiles.png') })
  await p.getByLabel('Ticket number').fill('0008-T')
  await p.waitForFunction(() => document.querySelectorAll('.gt-tickets .gt-ticket').length === 1)
  await p.setViewportSize({ width: 390, height: 844 })
  await tiles.screenshot({ path: join(output, 'penalty-tiles-phone.png') })
  await p.goto(origin + '/pages/gt-race-results?season=local-browser&event=local-race')
  const table = p.locator('.data-table--gt-race-results')
  for (const session of ['Overall', 'Touring']) {
    await p
      .getByRole('group', { name: 'Race session' })
      .getByRole('button', { name: session, exact: true })
      .click()
    // Both sessions show the same driver and penalty. Wait for the new
    // session before inspecting the replacement table.
    await p.getByRole('group', { name: 'Race session' })
      .getByRole('button', { name: session, exact: true, pressed: true }).waitFor()
    const nameCell = table.locator('td[data-column="driver"]').filter({ hasText: 'Avery Test' })
    await nameCell.getByRole('link', { name: 'View decision for Avery Test, +5s' }).waitFor()
    const profile = nameCell.getByRole('link', { name: 'Avery Test', exact: true })
    await profile.waitFor({state: 'visible'})
    assert.equal(new URL(await profile.getAttribute('href'), origin).searchParams.get('name'), 'Avery Test')
    for (const width of [320, 390, 768, 1024, 1280]) {
      await p.setViewportSize({ width, height: 900 })
      const geometry = await table.evaluate((el) => ({
        table: el.offsetWidth,
        container: el.parentElement.clientWidth,
        content: el.parentElement.scrollWidth,
        columns: [...el.tHead.rows[0].cells]
          .filter((c) => c.offsetWidth)
          .map((c) => [c.innerText, c.offsetWidth]),
        minimum: getComputedStyle(el).minWidth,
      }))
      assert(
        geometry.content <= geometry.container + 1,
        session + ' at ' + width + ' ' + JSON.stringify(geometry),
      )
      assert(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'page overflow at ' + width,
      )
      const details = nameCell.getByRole('button', { name: 'Race details for Avery Test' })
      if (width <= 980) {
        await details.click()
        await table.locator('.gt-result-detail dd').first().waitFor()
        assert.match(await table.locator('.gt-result-detail').innerText(), /Race Pts/i)
        if (width === 390 && session === 'Overall')
          await table.screenshot({ path: join(output, 'results-phone.png') })
        await details.click()
      } else {
        assert(await table.getByRole('button', { name: 'Race Pts', exact: true }).isVisible())
        if (width === 1280 && session === 'Overall')
          await table.screenshot({ path: join(output, 'results-desktop.png') })
      }
    }
  }
  const csvDownload = p.waitForEvent('download')
  await p.getByRole('button', { name: 'Export CSV', exact: true }).click()
  const csv = await readFile(await (await csvDownload).path(), 'utf8')
  assert.match(csv, /GT Stewarding/)
  assert.match(csv, /\+5s/)
  await table.getByRole('link', { name: 'View decision for Avery Test, +5s' }).click()
  await p.getByRole('link', { name: 'Ticket 0007-T · Avery Test' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Passed mobile admin, draft, preview, submission, document links, desktop, multipage PDF/PNG, print isolation, original results, archive, batch publication, penalty tiles, exports and responsive GT results.',
  )
} finally {
  await browser.close()
  sqlite.close()
}
