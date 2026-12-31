import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { driver, fixture } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const output = process.argv[2] || 'quality-evidence'
await mkdir(output, { recursive: true })
const browser = await playwright[engine].launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
const issues = [], checks = [], missing = new Set()
const settings = { classCount: 5, gridSize: 96, leagueStatus: { cup:true, gt:true, indycar:true, 'grrx-rally':true } }
try {
  const context = await browser.newContext({ viewport: { width:320, height:680 }, reducedMotion:'reduce', serviceWorkers:'block' })
  await serveReviewBuild(context, settings, missing)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror',e => issues.push(e.message))
  const visit = path => page.goto(origin + path, { waitUntil:'networkidle' })
  const button = name => page.getByRole('button',{name,exact:true})
  const shot = name => page.screenshot({path:join(output,name+'.png'),animations:'disabled'})
  async function check(label, fn) {
    try { await fn(); checks.push(label) }
    catch (e) { issues.push([label, e.message.slice(0,350)]); await shot('problem-' + issues.length) }
  }
  async function fit() {
    const problem = await page.evaluate(() => {
      if (document.documentElement.scrollWidth <= innerWidth + 1) return null
      return [...document.querySelectorAll('body *')].filter(el=>{
        if (!el.getClientRects().length || el.getBoundingClientRect().right < innerWidth+1) return false
        for(let a=el.parentElement; a && a!==document.body; a=a.parentElement) {
          if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX)) return false
        }
        return true
      }).slice(0,8).map(el=>[el.className || el.tagName,Math.round(el.getBoundingClientRect().right)])
    })
    if (problem) throw Error(JSON.stringify(problem))
  }
  await check('Shared homepage reads and fresh loads after navigation', async()=>{
    const requests = []
    const record = req => {
      const url = new URL(req.url())
      if (url.pathname === '/api/grrx-rally' || url.pathname === '/api/gallery') requests.push(url.pathname + url.search)
    }
    page.on('request', record)
    for (let n=0; n<2; n++) {
      requests.length=0
      await visit('/')
      assert.equal(requests.filter(r=>r==='/api/grrx-rally').length,1)
      assert.equal(requests.filter(r=>r.startsWith('/api/gallery')).length,4)
      assert.equal(new Set(requests).size,requests.length)
    }
    page.off('request', record)
  })
  await check('GT selectors use lightweight season lists and the archive links champions', async()=>{
    const requests = []
    const seasonList = url => url.origin === origin && url.pathname === '/api/gt' &&
      ['schedule-seasons','seasons'].includes(url.searchParams.get('list'))
    await page.route(seasonList, route => {
      const url = new URL(route.request().url())
      const list = url.searchParams.get('list')
      requests.push(list)
      if (list === 'schedule-seasons') return route.fallback()
      const seasons = fixture(url, settings).seasons.map(season => season.status === 'archived'
        ? { ...season, isComplete:1, champions:[{ classKey:'gtp', classLabel:'GTP', driver }] }
        : season)
      return route.fulfill({json:{seasons}})
    })
    try {
      for (const path of ['/pages/gt-standings','/pages/gt-race-results','/pages/gt-schedule']) {
        requests.length=0
        await visit(path + '?season=archive')
        assert.deepEqual(requests,['schedule-seasons'],path)
        assert.equal(await page.getByRole('combobox',{name:'Select season'}).inputValue(),'archive')
      }
      requests.length=0
      await visit('/pages/gt-archive')
      assert.deepEqual(requests,['seasons'])
      const champions = page.getByRole('group',{name:'Archived review season champions'})
      const link = champions.getByRole('link',{name:driver})
      assert.equal(await link.getAttribute('href'),'/driver-profile?' + new URLSearchParams({name:driver}))
    } finally { await page.unroute(seasonList) }
  })
  await check('200% text, long table, 320px', async()=>{
    await visit('/pages/gt-standings')
    await page.addStyleTag({content:'html{font-size:200% !important}'})
    const table = page.locator('.table-scroll').filter({ hasText: 'Endurance Driver 96' })
    await table.waitFor()
    assert.equal(await table.evaluate(el => el.scrollHeight <= el.clientHeight + 1), true, 'Rows should scroll with the page')
    assert.equal(await table.evaluate(el => el.scrollWidth > el.clientWidth), true, 'Wide standings should scroll horizontally')
    await page.getByRole('searchbox').fill('Endurance Driver 96')
    await page.getByRole('cell',{name:'Endurance Driver 96'}).waitFor()
    await fit()
  })
  await check('Schedule, stage link, reload, Back, Forward, invalid session',async()=>{
    await visit('/pages/cup-series-schedule')
    await page.locator('main .cup-race').getByRole('link',{name:/Race results/i}).last().click()
    await button('Stage 1').click()
    await page.getByRole('table',{name:/Stage 1/}).waitFor()
    assert.equal(await button('Stage 1').getAttribute('aria-pressed'),'true')
    await page.reload({waitUntil:'networkidle'})
    assert.equal(await button('Stage 1').getAttribute('aria-pressed'),'true')
    await button('Stage 2').click()
    await page.getByRole('table',{name:/Stage 2/}).waitFor()
    await page.goBack()
    await page.getByRole('table',{name:/Stage 1/}).waitFor()
    await page.goForward()
    await page.getByRole('table',{name:/Stage 2/}).waitFor()
    await visit('/pages/cup-latest-race-results?session=stale&event=stale')
    await page.getByText(/That race is unavailable/).waitFor()
    await page.getByText(/That session is unavailable/).waitFor()
  })
  await check('GT class, driver/team mode, reload, clear search, disabled export',async()=>{
    await page.setViewportSize({width:768,height:1024})
    await visit('/pages/gt-standings')
    await button('GT3 Gold').click()
    await button('team').click()
    await page.getByRole('table',{name:/GT3 Gold Team/}).waitFor()
    await page.reload({waitUntil:'networkidle'})
    await page.getByRole('table',{name:/GT3 Gold Team/}).waitFor()
    await page.getByRole('searchbox').fill('xx-no-match')
    await page.getByText('No rows match your search.').waitFor()
    assert(await button('Export CSV').isDisabled())
    await button('Clear search').click()
    await page.getByRole('cell',{name:'Review Racing'}).waitFor()
    await fit()
  })
  await check('Rule search, reset, keyboard table region and mobile reflow', async()=>{
    await page.setViewportSize({width:320,height:670})
    for(const path of ['/pages/cup-series-sporting-code','/pages/gt-rules']){
      await visit(path)
      await fit()
      const rules = page.locator('.sporting-body')
      const count = await rules.count()
      assert(count > 0)
      await button('Sporting Code sections').click()
      await page.getByRole('searchbox').fill('xyzmissingsection')
      await page.getByText(/No rules matched/).waitFor()
      await button('Clear search').click()
      assert.equal(await rules.count(),count)
      assert.equal(await page.locator('.sporting-body table:not([tabindex])').count(),0)
    }
  })
  await check('Gallery first, last, numbered, next, previous, filter, empty, retry, file limit',async()=>{
    let fail = false
    await page.route('**/api/gallery?*',async route=>{
      if(fail) return route.fulfill({status:503,json:{}})
      const url = new URL(route.request().url())
      const photos = fixture(url).photos
      const json = { photos:photos.length ? Array.from({length:99},(_,i)=>({...photos[i%photos.length],id:String(i),photographer:'Photographer '+(i%8)})) : [] }
      await route.fulfill({json})
    })
    await visit('/gallery')
    const nav = page.getByRole('navigation',{name:'Gallery pages'})
    assert(await nav.getByText('Previous').isDisabled())
    await nav.getByText('Next').click()
    await nav.getByRole('button',{name:'Page 3',exact:true}).click()
    await nav.getByText('Previous').press('Enter')
    assert.equal(await nav.locator('[aria-current=page]').textContent(),'2')
    await nav.getByRole('button',{name:/Last page/}).click()
    assert(await nav.getByText('Next').isDisabled())
    assert.equal(await page.locator('.gallery-grid figure').count(),3)
    await nav.getByRole('button',{name:/First page/}).click()
    await page.getByRole('combobox',{name:'Photographer',exact:true}).selectOption('Photographer 2')
    await page.getByText('1–8 of 13 photos').waitFor()
    await fit()
    await shot('gallery-filter')
    const league = page.locator('.gallery-filters select').first()
    await league.selectOption('grrx-rally')
    await page.getByText(/No approved photos/).waitFor()
    fail=true
    await league.selectOption('cup')
    await button('Try again').waitFor()
    fail=false
    await button('Try again').click()
    await page.locator('.gallery-grid figure').first().waitFor()
    await page.locator('#gallery-photo').setInputFiles(Array(11).fill('public/assets/home/cup-series.webp'))
    assert.equal(await page.locator('.gallery-upload-item').count(),10)
    await page.getByText(/Extra files were skipped/).waitFor()
    assert(await page.locator('button[type=submit]').last().isDisabled())
    await page.unroute('**/api/gallery?*')
  })
  await check('Combined schedule filters, month history, reset and missing season',async()=>{
    await visit('/schedule?month=2026-11')
    await button('Next month').click()
    await page.getByRole('heading',{name:'December 2026'}).waitFor()
    await page.goBack()
    await page.getByRole('heading',{name:'November 2026'}).waitFor()
    await button('List').click()
    await button('Completed').click()
    await page.locator('.schedule-filters select').first().selectOption('gt')
    await page.locator('.schedule-card').first().waitFor()
    await button('Reset filters').click()
    await page.waitForURL('**/schedule?display=list')
    await visit('/schedule?season=obsolete')
    await page.locator('option:checked').filter({hasText:'Season unavailable'}).first().waitFor({state:'attached'})
    await fit()
  })
  await check('Active league link remains visible after rotation', async()=>{
    await page.setViewportSize({width:1440,height:880})
    await visit('/pages/gt-race-results')
    for (const width of [768,390,820,1101,320]) {
      await page.setViewportSize({width,height:700})
      await page.waitForFunction(()=>{
        const active = document.querySelector('.league-nav [aria-current="page"]')?.getBoundingClientRect()
        return active && active.left >= 0 && active.right <= innerWidth + 1
      })
    }
  })
  await check('Sponsor dialog short phone, landscape, tablet and desktop',async()=>{
    settings.sponsor=true
    await page.evaluate(()=>sessionStorage.clear())
    await visit('/')
    const close = button('Close sponsor announcement')
    await close.waitFor()
    for (const [width,height] of [[320,680],[820,360],[768,1024],[1440,880]]){
      await page.setViewportSize({width,height})
      await fit()
      await shot('sponsor-'+width)
      await page.getByRole('dialog').evaluate(el=>{el.scrollTop=el.scrollHeight})
      assert((await close.boundingBox()).y >= 0)
      await page.getByRole('dialog').evaluate(el=>{el.scrollTop=0})
    }
    await page.keyboard.press('Escape')
    settings.sponsor=false
  })
  await check('Guest drawer activation, small landscape and Escape',async()=>{
    settings.guest=true
    await page.setViewportSize({width:768,height:350})
    await visit('/')
    await button('Open menu').click()
    await button('Expand GT League links').click()
    const link=page.locator('.mobile-nav-submenu').getByRole('link',{name:'GT Standings'})
    await link.scrollIntoViewIfNeeded()
    await shot('drawer')
    await link.press('Enter')
    await page.getByRole('searchbox').waitFor()
    assert.equal(new URL(page.url()).pathname,'/pages/gt-standings')
    await fit()
  })
  console.log({engine,checks,issues,missing:[...missing]})
  await writeFile(join(output,'public.json'),JSON.stringify({engine,checks,issues,missing:[...missing]},null,2))
  assert.deepEqual(issues,[])
  assert.equal(missing.size,0)
} finally { await browser.close() }
