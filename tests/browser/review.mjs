import { createRequire } from 'node:module'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { driver, recapRoute, recapSlug } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'

const require = createRequire(import.meta.url)
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await playwright[engine].launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
const output = path.resolve(process.argv[2] || 'quality-evidence')
const device = process.env.REVIEW_DEVICE ? playwright.devices[process.env.REVIEW_DEVICE] : undefined
if (process.env.REVIEW_DEVICE && !device) throw new Error('Unknown Playwright device')
const breakpoints = new Set()
for (const sheet of ['global','wrapped','member','donate']) {
  const css = await readFile('src/styles/' + sheet + '.css', 'utf8')
  for (const line of css.matchAll(/@media[^{]+/g)) {
    for (const [,n] of line[0].matchAll(/(?:min|max)-width:\s*(\d+)px/g)) {
      for (const offset of [-1,0,1]) breakpoints.add(Number(n)+offset)
    }
  }
}
const requested = [320,360,375,390,393,412,430,480,540,600,640,768,810,820,834,912,1024,1100,1180,1280,1366,1440,1536,1600,1920,2560,3440]
const widths = process.env.REVIEW_FULL ? [...new Set([...requested,...breakpoints])].sort((a,b)=>a-b) : device ? [device.viewport.width, device.viewport.height] : [320,360,375,390,414,430,768,820,1024,1280,1440,1920,2560]
const slides = [390,768,1440]
const representative = new Set(['/','/pages/grr-cup-series','/pages/cup-series-schedule','/pages/cupstandings','/pages/cup-latest-race-results',
  '/pages/gt-league','/pages/gt-schedule','/pages/gt-standings','/pages/gt-race-results','/driver-profile','/my-grr',recapRoute,'/admin/gt/seasons','/admin/wrapped'])
const settings = { classCount: 5, leagueStatus: { cup:true, gt:true, indycar:true, 'grrx-rally':true } }
const failures = [], diagnostics = [], missingFixtures = new Set()
const results = []
const allRoutes = [...(await readFile('src/App.tsx','utf8')).matchAll(/<Route path="([^"]+)"/g)].map(m => '/' + m[1])
const routes = new Set(['/', ...allRoutes.map(p => p.replace(':year','2026').replace(':slug',recapSlug).replace('/:tool?', '').replace('/:id?', '').replace('/*','/missing-review-route'))])
for (const [file, league] of [['AdminPage','indycar'],['GtAdminPage','gt'],['CupAdminPage','cup'],['GrRxRallyAdminPage','grrx-rally']]) {
  const source = await readFile('src/pages/' + file + '.tsx','utf8')
  for (const m of source.matchAll(/\{ path: '([^']+)', eyebrow:/g)) routes.add('/admin/' + league + '/' + m[1])
}

try {
  await mkdir(output, { recursive: true })
  const context = await browser.newContext({ ...device, reducedMotion: 'reduce', serviceWorkers: 'block' })
  await serveReviewBuild(context, settings, missingFixtures)
  const page = await context.newPage()
  let current = ''
  page.on('pageerror', e => failures.push(current + ' JS: ' + e.message))
  page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(origin+'/assets/')) failures.push(current + ' asset: ' + r.url()) })
  for (const route of routes) {
    current = route
    await page.goto(origin + route + (route === '/driver-profile' ? '?' + new URLSearchParams({name:driver}) : ''), { waitUntil: 'load' })
    await page.waitForLoadState('networkidle')
    for (const width of widths) {
      const height = device ? (width === device.viewport.width ? device.viewport.height : device.viewport.width) : width <= 430 ? 780 : width === 768 ? 1024 : width === 820 ? 390 : width === 1024 ? 768 : 900
      await page.setViewportSize({ width, height })
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      const state = await page.evaluate(() => {
        const main = document.querySelector('main')
        return { content: (main?.innerText || '').trim().length, pageWidth: document.documentElement.scrollWidth,
          failedImages: [...document.images].filter(i => i.complete && !i.naturalWidth && i.currentSrc).map(i => i.getAttribute('src')),
          clipped: [...document.querySelectorAll('main :is(h1,h2,h3,input,select,button,fieldset),.site-header :is(a,button),.site-footer a')].filter(el => {
            if (!el.getClientRects().length || el.closest('[hidden]') || getComputedStyle(el).visibility === 'hidden') return false
            const rect = el.getBoundingClientRect()
            if (rect.right <= innerWidth + 2 && rect.left >= -2) return false
            // An off-screen cell inside a visible, independently scrollable table is reachable.
            for (let parent = el.parentElement; parent && parent !== main; parent = parent.parentElement) {
              const box = parent.getBoundingClientRect()
              if (box.left >= -2 && box.right <= innerWidth + 2 && parent.scrollWidth > parent.clientWidth &&
                /^(auto|scroll)$/.test(getComputedStyle(parent).overflowX)) return false
            }
            return true
          }).slice(0,4).map(el => el.className || el.innerText?.slice(0,35) || el.tagName) }
      })
      results.push({route, width, height, engine, role:route.startsWith('/admin')?'admin':'member', ...state})
      if (!state.content || state.pageWidth > width+1 || state.failedImages.length) failures.push({route,width,...state})
      if (state.clipped.length) diagnostics.push([route,width,state.clipped])
      if (!device && engine === 'chromium' && (process.env.REVIEW_SHOTS || representative.has(route)) && slides.includes(width)) {
        const name = (route.slice(1).replace(recapSlug,'review').replaceAll('/','-') || 'home') + '-' + width + '.png'
        await page.screenshot({path:path.join(output,name), animations:'disabled'})
      }
    }
  }
  if (device) {
    await page.setViewportSize(device.viewport)
    await page.goto(origin,{waitUntil:'networkidle'})
    await page.getByRole('button',{name:'Open menu',exact:true}).tap()
    const group = page.getByRole('button',{name:/Expand GT League links/})
    await group.tap()
    await page.locator('.mobile-nav-submenu').getByRole('link',{name:'GT Standings'}).tap()
    assert.equal(new URL(page.url()).pathname,'/pages/gt-standings')
  }
  await writeFile(path.join(output,'results.json'), JSON.stringify({ engine, device:process.env.REVIEW_DEVICE || null, routes:routes.size, widths, failures, missingFixtures:[...missingFixtures], diagnostics, results },null,2))
  console.log(JSON.stringify({ routes:routes.size, layouts:results.length, failures:failures.length, diagnostics:diagnostics.length, missingFixtures:[...missingFixtures] }))
  if (failures.length) console.log(failures.slice(0,6))
  if (!process.env.REVIEW_BASELINE) assert.equal(diagnostics.length,0,'Controls extend beyond the viewport. See results.json.')
  assert.equal(missingFixtures.size,0,'An API request has no fixture. See results.json.')
  assert.equal(failures.length,0,'Review results.json for layout and runtime failures')
} finally { await browser.close() }
