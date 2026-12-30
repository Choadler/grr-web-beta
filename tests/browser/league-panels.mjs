import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { origin, serveReviewBuild } from './site.mjs'
import { fixture } from './fixtures.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await playwright[engine].launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
try {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' })
  const settings = { guest: true }
  await serveReviewBuild(context, settings)
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  // Keep Rally's schedule but exercise its longer, pre-season standings message.
  await page.route(origin + '/api/grrx-rally*', route => {
    const data = fixture(new URL(route.request().url()), settings)
    return route.fulfill({ json: { ...data, standings: [] } })
  })
  const panels = page.locator('.league-panel')
  const widths = [320,360,375,390,393,412,430,480,540,600,640,768,769,810,820,834,899,900,901,912,1024,
    1100,1180,1280,1366,1436,1440,1536,1559,1560,1561,1600,1820,1920,2560,3440]
  let checks = 0
  for (const [count, classCount] of [[3, 4], [4, 5], [2, 1], [1, 4]]) {
    settings.classCount = classCount
    settings.leagueStatus = { cup: count >= 2, gt: true, indycar: count === 4, 'grrx-rally': count >= 3 }
    await page.goto(origin, { waitUntil: 'networkidle' })
    assert.equal(await panels.count(), count)
    assert.equal(await panels.locator('.championship-leaders strong').count(), count - 1 + classCount)
    for (const percent of [100, 125, 200]) {
      await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, percent)
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 })
        const cards = await panels.evaluateAll(tiles => tiles.map(tile => {
          const box = tile.getBoundingClientRect()
          const parts = ['h2 span', 'h2 small', '.championship-leaders', '.league-countdown', '.button']
            .map(selector => tile.querySelector(selector).getBoundingClientRect())
          return {
            row: box.top, tops: parts.map(rect => rect.top),
            fits: parts.every((rect, i) => rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
              rect.top >= (parts[i - 1]?.bottom ?? box.top) - 1 && rect.bottom <= box.bottom + 1),
          }
        }))
        const label = JSON.stringify({ engine, count, width, percent, cards })
        for (const card of cards) {
          const first = cards.find(item => item.row === card.row)
          assert.ok(card.fits && card.tops.every((y, i) => Math.abs(y - first.tops[i]) <= 1), label)
        }
        const columns = width <= 768 ? 1 : count === 4 && width < 1560 ? 2 : width <= 900 ? 1 : count
        assert.equal(new Set(cards.map(card => card.row)).size, count / columns, label)
        checks++
      }
    }
  }
  console.log(engine, checks, 'league panel alignment and reflow checks passed')
} finally { await browser.close() }
