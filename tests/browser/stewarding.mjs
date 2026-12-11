import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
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
  await p.screenshot({ path: join(output, 'phone.png') })
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'mobile document overflow',
  )
  await p.setViewportSize({ width: 1280, height: 900 })
  await p.screenshot({ path: join(output, 'desktop.png') })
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
  await p.getByRole('link', { name: 'Race results', exact: true }).last().click()
  await p.getByText('Unofficial Results', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'View original results' }).click()
  await p.getByText('Original imported results', { exact: true }).waitFor()
  await p.goto(origin + '/pages/gt-stewarding')
  await p.getByRole('link', { name: 'Ticket 0007-T · Avery Test' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Passed mobile admin, draft, preview, submission, document links, desktop, multipage PDF/PNG, print isolation, original results and archive.',
  )
} finally {
  await browser.close()
  sqlite.close()
}
