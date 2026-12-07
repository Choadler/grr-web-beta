import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { origin, serveReviewBuild } from './site.mjs'
import { classes, driver, recapRoute } from './fixtures.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await playwright.chromium.launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
const settings = { classCount: 5 }
const outcomes = []
try {
  const context = await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:'reduce', serviceWorkers:'block' })
  await serveReviewBuild(context, settings)
  const page = await context.newPage()
  page.setDefaultTimeout(5500)
  const go = url => page.goto(origin + url, { waitUntil: 'networkidle' })
  const button = name => page.getByRole('button',{name,exact:true})
  const visible = async locator => { await locator.first().waitFor({state:'visible'}) }
  const run = async (name, fn) => {
    try { await fn(); outcomes.push({name, pass:true}) }
    catch (e) { outcomes.push({name, pass:false, error:e.message.split('\n').slice(0,4).join(' ')}) }
  }
  await run('Driver profile and comparison have matching page titles and preserve indexing settings', async () => {
    for (const [route, title] of [['/driver-profile?name=Alexandra','Driver Profile | Grassroots Racing'], ['/driver-comparison','GRR Driver Search & Statistics']]) {
      await go(route)
      assert.equal(await page.title(), title)
      assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), title)
      assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow')
    }
    await go('/missing-review-route')
    assert.match(await page.title(), /Page Not Found/)
  })
  await run('Mobile drawer focus, Tab cycle, Escape and inactive league visibility', async () => {
    await go('/')
    await button('Open menu').focus()
    await page.keyboard.press('Enter')
    assert(await page.locator('#main-navigation :focus').count())
    await page.keyboard.press('Shift+Tab')
    assert(await button('Close menu').evaluate(el => el === document.activeElement))
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    assert(await button('Open menu').evaluate(el => el === document.activeElement))
    assert.equal(await page.locator('#main-navigation a[href="/pages/indycar"]').count(),0)
    assert.equal(await page.locator('.hero video').count(),0)
  })
  await run('Sponsor first-visit modal, Escape and session dismissal', async () => {
    settings.sponsor = true
    try {
      await go('/')
      await visible(page.getByRole('dialog'))
      await page.keyboard.press('Escape')
      await page.reload({waitUntil:'networkidle'})
      assert.equal(await page.getByRole('dialog').count(),0)
    } finally { settings.sponsor = false }
  })
  await run('Desktop league menu Escape and keyboard focus', async () => {
    await page.setViewportSize({width:1440,height:900})
    await go('/')
    const group = page.locator('.desktop-nav-list .nav-group').first()
    await group.locator('a').first().focus()
    await visible(group.locator('.dropdown'))
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    assert(await group.locator('.dropdown').isHidden())
    assert(await group.locator('a').first().evaluate(el => el === document.activeElement))
    await page.setViewportSize({width:390,height:844})
  })
  for (const count of [1,2,3,4,5]) await run('GT class count ' + count + ', driver/team selection and class labels', async () => {
    settings.classCount = count
    await go('/pages/gt-standings')
    const filters = page.getByRole('group',{name:'GT class'})
    assert.equal(await filters.getByRole('button').count(),count)
    const selected = classes[count-1].label
    await filters.getByRole('button',{name:selected,exact:true}).click()
    await visible(page.getByRole('table',{name:new RegExp(selected + ' Driver Standings')}))
    await button('team').click()
    await visible(page.getByRole('table',{name:new RegExp(selected + ' Team Standings')}))
    await visible(page.getByRole('cell',{name:'Review Racing'}))
  })
  await run('Partial GT data keeps other class leaders and the latest race visible', async () => {
    settings.partial = true
    try {
      await go('/pages/gt-league')
      const snapshot = page.locator('.league-brief').first()
      await visible(snapshot.getByText('No standings published yet.',{exact:true}))
      await visible(snapshot.getByText('Standings temporarily unavailable.',{exact:true}))
      await visible(snapshot.getByText(driver,{exact:true}))
      await visible(page.locator('.league-brief__event'))
    } finally { settings.partial = false }
  })
  await run('GT home leaders and historical season selection', async () => {
    await go('/')
    await visible(page.locator('.championship-leaders').getByText(classes[4].label,{exact:true}))
    await go('/pages/gt-standings')
    await page.getByLabel('Select season').selectOption('archive')
    await visible(page.getByRole('table',{name:/Historic GT3 AM Driver Standings/}))
  })
  await run('Standings sort, search, CSV and PNG export', async () => {
    await go('/pages/gt-standings')
    const th = page.getByRole('columnheader').filter({has:button('Points')})
    await th.getByRole('button').click()
    assert.equal(await th.getAttribute('aria-sort'),'ascending')
    await th.getByRole('button').click()
    assert.equal(await th.getAttribute('aria-sort'),'descending')
    await page.getByRole('searchbox').fill('Morgan Reed')
    assert.equal(await page.locator('tbody tr').count(),1)
    for (const [control,ext] of [['Export CSV','.csv'],['Copy PNG','.png']]) {
      await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined}))
      const [download] = await Promise.all([page.waitForEvent('download',{timeout:6500}),button(control).click()])
      assert(download.suggestedFilename().endsWith(ext))
      const bytes = await readFile(await download.path())
      if (ext === '.csv') assert(bytes.toString().includes('Morgan Reed'))
      else {
        assert.equal(bytes.subarray(1,4).toString(),'PNG')
        if (process.env.REVIEW_EXPORTS) {
          await mkdir(process.env.REVIEW_EXPORTS,{recursive:true})
          await writeFile(process.env.REVIEW_EXPORTS + '/gt-standings.png',bytes)
        }
      }
    }
  })
  await run('Large GT grid remains searchable at 320 pixels with enlarged text', async () => {
    settings.gridSize = 96
    try {
      await page.setViewportSize({width:320,height:660})
      await go('/pages/gt-standings')
      await page.addStyleTag({content:'html { font-size: 200% !important; }'})
      await page.getByRole('searchbox').fill('Endurance Driver 96')
      await visible(page.getByRole('cell',{name:'Endurance Driver 96'}))
      assert.equal(await page.locator('tbody tr').count(),1)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    } finally { settings.gridSize = 3 }
  })
  await run('Long career renders 240 starts per league including inactive IndyCar', async () => {
    settings.raceCount = 240
    try {
      await go('/driver-profile?' + new URLSearchParams({name:driver}))
      for (const heading of ['Cup Series','GT League','IndyCar']) {
        const section = page.locator('.member-stats-league').filter({has:page.getByRole('heading',{name:heading,exact:true})})
        await visible(section.getByText('Starts',{exact:true}))
        assert.equal(await section.locator('dt').filter({hasText:/^Starts$/}).evaluate(el=>el.nextElementSibling.textContent),'240')
      }
    } finally { settings.raceCount = 1 }
  })
  await run('Home navigation follows one and three active leagues', async () => {
    try {
      for (const [cup,gt,indycar] of [[false,true,false],[true,true,true]]) {
        settings.leagueStatus = {cup,gt,indycar}
        await go('/')
        await button('Open menu').click()
        for (const [path,active] of [['grr-cup-series',cup],['gt-league',gt],['indycar',indycar]]) {
          const links = page.locator('#main-navigation a[href="/pages/' + path + '"]')
          assert.equal((await links.count()) > 0, active)
        }
        await button('Close menu').click()
      }
    } finally { delete settings.leagueStatus }
  })
  await run('Cup stage selection and completed schedule link', async () => {
    await go('/pages/cup-series-schedule')
    await page.getByRole('link',{name:/Race results/i}).filter({hasNotText:/Cup/}).last().click()
    await button('Stage 1').click()
    assert.equal(await button('Stage 1').getAttribute('aria-pressed'),'true')
    await visible(page.getByRole('table',{name:/Stage 1/}))
  })
  await run('Empty season, failed result request and retry', async () => {
    settings.empty = true
    await go('/pages/gt-race-results')
    await visible(page.getByText('No race results yet',{exact:true}))
    settings.empty = false
    settings.fail = '/api/gt'
    await go('/pages/gt-race-results?season=unavailable')
    await visible(button('Try again'))
    settings.fail = ''
    await button('Try again').click()
    await visible(page.getByRole('table'))
  })
  await run('Gallery lightbox native modality, focus restoration and next photo', async () => {
    await go('/gallery')
    const trigger = page.locator('.gallery-photo-button').first()
    await trigger.focus()
    await page.keyboard.press('Enter')
    const modal = page.getByRole('dialog')
    await visible(modal)
    assert(await modal.evaluate(el => el.matches(':modal')))
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    assert.equal(await modal.count(),0)
    assert(await trigger.evaluate(el => el === document.activeElement))
  })
  await run('Unclaimed member, settings, cancellation and signed-out entry', async () => {
    await go('/my-grr')
    await visible(page.getByRole('heading',{name:'Driver Verification'}))
    await go('/my-grr/settings')
    await button('Request Account Deletion').click()
    await visible(button('Confirm Deletion Request'))
    await button('Cancel').click()
    settings.guest = true
    await go('/my-grr')
    await visible(page.getByRole('heading',{name:'Sign in to My GRR'}))
    settings.guest = false
  })
  await run('Wrapped keyboard, short landscape, progress, three PNG formats and replay', async () => {
    await page.setViewportSize({width:820,height:390})
    await go(recapRoute)
    assert.equal(await page.title(), '2026 GRR Wrapped | Grassroots Racing')
    await page.locator('.wrapped-story').focus()
    await page.keyboard.press('ArrowRight')
    await visible(page.getByRole('heading',{name:'Race finishes'}))
    assert(await page.locator('.wrapped-stage').evaluate(el => el.scrollHeight <= el.clientHeight+2))
    await button('Share and export').click()
    for (const [format,w,h] of [['1:1',1350,1350],['9:16',1080,1920],['16:9',1920,1080]]) {
      await page.getByLabel('Image size').selectOption(format)
      const [download] = await Promise.all([page.waitForEvent('download',{timeout:6500}),button('Download slide PNG').click()])
      const png = await readFile(await download.path())
      assert.equal(png.readUInt32BE(16),w)
      assert.equal(png.readUInt32BE(20),h)
      if (process.env.REVIEW_EXPORTS) {
        await mkdir(process.env.REVIEW_EXPORTS,{recursive:true})
        await writeFile(process.env.REVIEW_EXPORTS + '/wrapped-' + w + 'x' + h + '.png',png)
      }
    }
    await button('Next').click()
    await button('Replay').click()
    await visible(button('Start recap'))
  })
  await run('Mobile management tool changes preserve historical season', async () => {
    await page.setViewportSize({width:320,height:660})
    await go('/admin/gt/seasons?season=archive')
    await page.getByLabel('Management tool').selectOption('teams')
    assert(new URL(page.url()).pathname.endsWith('/teams'))
    assert.equal(new URL(page.url()).searchParams.get('season'),'archive')
    await visible(page.getByRole('heading',{name:/team/i}))
  })
  for (const league of ['gt','indycar']) await run(league + ' season save failure, retained input and retry with carry-over', async () => {
    await go('/admin/' + league + '/seasons')
    await page.getByRole('button',{name:/Create New Season/i}).click()
    const field = page.getByLabel('Season name',{exact:true})
    await field.fill('Winter review')
    await page.getByLabel('Copy from').selectOption('review')
    const requests = []
    const endpoint = '**/admin/api/' + league
    await page.route(endpoint, async route => {
      if (route.request().method() !== 'POST') return route.fallback()
      requests.push(route.request().postDataJSON())
      await route.fulfill({status:requests.length === 1 ? 503 : 200, json:requests.length === 1 ? {error:'Save temporarily unavailable'} : {ok:true}})
    })
    try {
      const save = page.getByRole('button',{name:/^Save season$/i})
      await save.click()
      await visible(page.getByRole('alert'))
      assert.equal(await field.inputValue(),'Winter review')
      await save.click()
      await visible(page.getByText(/season saved\./i))
      assert.equal(requests.length,2)
      assert.equal(requests[1].copyFrom,'review')
      assert.equal(requests[1].copy.settings,true)
      assert.equal(requests[1].copy.schedule,false)
      if(league === 'gt') assert.equal(requests[1].copy.drivers,true)
    } finally { await page.unroute(endpoint) }
  })
  console.log(JSON.stringify(outcomes,null,2))
  if (process.argv[2]) await writeFile(process.argv[2],JSON.stringify(outcomes,null,2))
  assert(outcomes.every(row => row.pass), 'One or more browser workflows failed')
} finally { await browser.close() }
