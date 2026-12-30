import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await playwright[engine].launch(engine === 'chromium' ? { executablePath: process.env.REVIEW_BROWSER || undefined } : {})
const output = process.argv[2]
if (output) await mkdir(output, { recursive: true })
const outcomes = []
const errors = []
const width = Number(process.env.ADMIN_WIDTH || 390)
const height = width === 768 ? 1024 : 844
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const state = structuredClone(fixture(new URL(origin + '/admin/api/gt')))
const season = state.seasons[0]
season.legacyRosterFallback = 0
for (let round = 1; round <= 3; round++) {
  const id = 'r' + round
  state.schedule.push({ id, seasonId: season.id, track: 'Fixture circuit ' + round, round, date: '2026-01-01',
    laps: 4, format: 'standard', status: 'completed', official: round === 3 ? 1 : 0 })
  state.results[id] = [1, 2].map(position => ({
    id: id + '-' + position, driver: 'Driver ' + round + '-' + position, customerId: round * 10 + position, classKey: 'gtp',
    team: 'Review Racing', car: 'GT', position, overallPosition: position, penalty: 0, racePoints: 1, total: 1, bonus: 0, start: position,
  }))
}
state.assignments = state.results.r1.map(row => ({ ...row, active:true, seasonId:season.id }))
const raceFile = JSON.stringify({data: {session_results:[{simsession_name:'RACE', results:[
  {cust_id:11,display_name:'Driver 1-1',finish_position:0,car_name:'GT',laps_complete:4},
]}]}})

try {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' })
  await serveReviewBuild(context)
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  const go = path => page.goto(origin + path, { waitUntil: 'networkidle' })
  const button = name => page.getByRole('button', { name, exact: true })
  const visible = locator => locator.first().waitFor({ state:'visible' })
  const file = contents => page.locator('input[type=file]').setInputFiles({
    name:'test.json',mimeType:'application/json',buffer:Buffer.from(contents),
  })
  const check = async name => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, name + ' overflow')
    assert.deepEqual(errors, [])
    const route = new URL(page.url()).pathname
    outcomes.push({engine, width, height, route, role:'simulated administrator', name, pass:true})
    if (output) await page.screenshot({ path:join(output,name + '.png'), animations:'disabled' })
    console.log('PASS', name)
  }
  // A schedule draft must not restore a classification cleared while editing.
  const schedule = structuredClone(state)
  schedule.schedule[0].subsessionId = 123
  const schedulePath = '**/admin/api/gt'
  const edits = []
  await page.route(schedulePath, async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      edits.push(body)
      if (body.action === 'deleteResults') {
        delete schedule.results[body.eventId]
        const event = schedule.schedule.find(row => row.id === body.eventId)
        event.status = 'scheduled'
        delete event.subsessionId
      }
    }
    return route.fulfill({json:schedule})
  })
  await go('/admin/gt/schedule')
  await button('Edit schedule').first().click()
  await page.getByLabel('Track', {exact:true}).fill('Retained circuit')
  page.once('dialog', d=>void d.accept())
  await button('Delete Results').first().click()
  await visible(page.getByText('scheduled', {exact:true}))
  await button('Save event').click()
  await visible(page.getByText('GT schedule updated.', {exact:true}))
  assert.equal(edits[1].event.track, 'Retained circuit')
  assert.equal(edits[1].event.status, 'scheduled')
  assert.equal(edits[1].event.subsessionId, undefined)
  assert.ok(await button('Remove').last().isDisabled())
  assert.ok(await page.getByLabel('Race format for round 3').isDisabled())
  await check('gt-schedule-draft-preserves-cleared-result-status')
  await page.unroute(schedulePath)

  let dialogs = 0
  page.on('dialog', dialog => { dialogs++; void dialog.dismiss() })

  for (const league of ['gt','indycar']) {
    let gets = 0
    const posts = []
    await page.route('**/admin/api/' + league, async route => {
      if (route.request().method() === 'GET') {
        gets++
        return route.fulfill({json:state})
      }
      posts.push(route.request().postDataJSON())
      await wait(120)
      return posts.length % 2 ? route.fulfill({status:503,json:{error:'Fixture unavailable'}}) : route.fulfill({json:state})
    })
    await go('/admin/' + league + '/results')
    const edit = button(/^edit race$/i)
    const editor = page.locator('.admin-race-editor')
    await edit.nth(0).click()
    await visible(editor.locator('h3:focus'))
    await page.getByLabel('Move Driver 1-1 down').click()
    await edit.nth(1).click()
    await visible(page.getByLabel('Penalty points for Driver 2-1'))
    assert.equal(await editor.getByText('Driver 1-1', {exact:true}).count(),0)
    const field = page.getByLabel('Penalty points for Driver 2-1')
    await field.fill('4')
    const save = button(/save & rescore race/i)
    await save.evaluate(el => { el.click(); el.click() })
    await visible(editor.getByRole('alert'))
    assert.equal(posts.length,1)
    assert.equal(posts[0].eventId,'r2')
    assert.equal(posts[0].results[0].driver,'Driver 2-1')
    assert.equal(await field.inputValue(),'4')
    const header = await editor.locator('thead').evaluate(el => ({ height: el.offsetHeight, columns: Array.from(el.querySelectorAll('th'), th => [th.innerText, th.offsetWidth]) }))
    assert(header.height <= 100, 'Rescore headings should be readable ' + JSON.stringify(header))
    await check(league + '-failed-rescore-retains-correct-race')
    await save.click()
    await editor.waitFor({state:'detached'})
    assert(await edit.nth(1).evaluate(el => document.activeElement === el), 'Return focus to the reviewed race')
    assert.equal(posts.length,2)
    assert.equal(gets,1,'Successful POST already supplied state')
    if (league === 'gt') {
      await edit.nth(2).click()
      assert(await save.isDisabled())
      assert(await page.getByLabel('Move Driver 3-1 down').isDisabled())
      assert(await page.getByLabel('Class for Driver 3-1').isDisabled())
      assert.equal(await editor.locator('[draggable=true]').count(),0)
      await button(/^close$/i).click()
    }
    await file(raceFile)
    await visible(page.locator('.import-preview'))
    await page.getByLabel('Scheduled event', {exact:false}).selectOption('r1')
    const n = dialogs
    await button(/publish race results/i).click()
    assert.equal(dialogs,n+1)
    assert.equal(posts.length,2)
    await file('{')
    await visible(page.getByRole('alert').filter({hasText:/Invalid JSON/}))
    assert.equal(await page.locator('.import-preview').count(),0)
    await check(league + '-cancel-replacement-and-reject-malformed-file')
    await go('/admin/' + league + '/points')
    const savePoints = button(/save points table/i)
    await savePoints.click()
    await visible(page.getByRole('alert'))
    await savePoints.click()
    await visible(page.getByRole('status').filter({hasText:/saved/i}))
    assert.equal(gets,2)
    assert.equal(posts.length,4)
    await check(league + '-points-save-recovery')
    await go('/admin/' + league + '/schedule')
    await edit.nth(1).click()
    await visible(editor.locator('h3:focus'))
    await visible(page.getByLabel('Penalty points for Driver 2-1'))
    await button(/^close( race)?$/i).click()
    await editor.waitFor({state:'detached'})
    assert(await edit.nth(1).evaluate(el => document.activeElement === el))
    await button(/^delete results$/i).first().click()
    assert.equal(posts.length,4)
    await check(league + '-schedule-focus-and-cancel-delete')
  }

  await go('/admin/gt/assignments')
  const search = page.getByLabel('Search roster')
  await search.fill('no driver with this name')
  await visible(page.getByText('No drivers match the current filters.'))
  await button(/clear filters/i).click()
  await button(/^driver/i).first().click()
  await visible(page.locator('th[aria-sort=descending]'))
  assert.equal(await search.inputValue(),'')
  await check('gt-roster-sort-and-clear')

  const announcements = []
  await page.route('**/admin/api/gt/announcements*', route => {
    if (route.request().method() === 'POST') announcements.push(route.request().postDataJSON())
    return route.fulfill({json:{rows:[],next:null}})
  })
  await go('/admin/gt/discord-announcements')
  const post = button(/^post race results$/i)
  await post.focus()
  await page.keyboard.press('Enter')
  const modal = page.getByRole('dialog',{name:/send discord announcement/i})
  await visible(modal)
  assert(await modal.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)))
  await check('discord-keyboard-confirmation')
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  assert(await post.evaluate(el => document.activeElement === el))
  assert.equal(announcements.length,0)

  const inquiries = [{id:'x',contactName:'Review fixture',contactEmail:'review@example.com',brandName:'Review sponsor',
    league:'GT',raceName:'Fixture circuit',bid:'Test',brandInfo:'Fixture info',status:'new',adminNotes:'',submittedAt:'2026-01-01T00:00:00Z',logos:[]}]
  const writes = []
  await page.route('**/admin/api/sponsorships', route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      writes.push(body)
      if (writes.length === 1) return route.fulfill({status:503,json:{error:'Save unavailable'}})
      Object.assign(inquiries[0],body)
    }
    return route.fulfill({json:{inquiries}})
  })
  await go('/admin/sponsorships')
  const notes = page.getByLabel('Internal notes')
  await notes.fill('Test notes')
  await button(/^delete$/i).click()
  assert.equal(writes.length,0)
  await button(/save notes/i).click()
  await visible(page.getByRole('alert'))
  assert.equal(await notes.inputValue(),'Test notes')
  await page.getByRole('combobox',{name:'Status'}).selectOption('contacted')
  await visible(page.getByText('No new sponsorship inquiries.'))
  await button(/^contacted$/i).click()
  assert.equal(writes.length,2)
  assert.equal(writes[1].adminNotes,'Test notes')
  assert.equal(await notes.inputValue(),'Test notes')
  await check('sponsorship-notes-save-error-and-filter')

  let reads = 0
  const ledger = { season, drivers:[{id:11,name:'Driver 1-1'}], events:[], summaries:[], penalties:[], sanctions:[] }
  const entries = []
  await page.route('**/admin/api/cup-penalties*', async route => {
    if (route.request().method() === 'GET') {
      reads++
      const id = new URL(route.request().url()).searchParams.get('season') || season.id
      const report = {...ledger,season:state.seasons.find(s => s.id === id)}
      return reads === 1 ? route.fulfill({status:503,json:{error:'Fixture unavailable'}})
        : route.fulfill({json:{seasons:state.seasons,report}})
    }
    entries.push(route.request().postDataJSON())
    return entries.length === 1 ? route.fulfill({status:503,json:{error:'Save unavailable'}}) : route.fulfill({json:{report:ledger}})
  })
  await go('/admin/cup/penalties')
  await visible(page.getByRole('alert'))
  await button(/try again/i).click()
  const input = page.getByPlaceholder('Search known drivers')
  await input.fill('Driver 1-1 — 11')
  const description = page.getByLabel('Public Description')
  await description.fill('Fixture description')
  const event = page.getByPlaceholder('Search scheduled events')
  await event.fill('Unrecognized event')
  const submit = button(/add ledger entry/i)
  await submit.click()
  await visible(page.getByRole('alert').filter({hasText:/Select an event/}))
  assert.equal(entries.length,0)
  await event.fill('')
  await submit.click()
  await visible(page.getByRole('alert').filter({hasText:/Save unavailable/}))
  assert.equal(await description.inputValue(),'Fixture description')
  await check('cup-ledger-retain-failed-entry')
  await submit.click()
  await visible(page.getByText('Cup penalty records updated.'))
  assert.equal(await description.inputValue(),'')
  assert.equal(entries[1].driverId,11)
  assert.equal(reads,2)
  await page.locator('.cup-penalty-admin__hero select').selectOption('archive')
  await visible(input)
  assert.equal(await input.inputValue(),'')
  assert.equal(reads,3)
  await check('cup-ledger-change-season')
  let codeReads = 0
  const codeWrites = []
  await page.route('**/admin/api/sporting-code*', route => {
    if (route.request().method() === 'POST') codeWrites.push(route.request().postDataJSON())
    else if (++codeReads === 1) return route.fulfill({status:503,json:{error:'Unavailable'}})
    return route.fulfill({json:{draft:null,published:null,revisions:[]}})
  })
  await go('/admin/cup/sporting-code')
  await visible(page.getByRole('alert'))
  assert.equal(await button(/save draft/i).count(),0)
  await button(/try again/i).click()
  await button(/preview draft/i).click()
  await visible(page.locator('.sporting-admin__preview'))
  await button(/^publish$/i).click()
  assert.equal(codeWrites.length,0)
  await check('sporting-code-load-retry-and-cancel-publication')

  const archives = []
  await page.route('**/admin/api/gt/stewarding*', route => {
    const q = new URL(route.request().url()).searchParams
    if (!q.has('archive')) return route.fallback()
    archives.push(q.get('ticket') || '')
    return route.fulfill({json:{rows:[],more:false}})
  })
  await go('/admin/gt/stewarding')
  assert.equal(archives.length,0)
  await page.getByText('Season decisions and drafts',{exact:true}).click()
  await visible(page.getByText('No matching decisions.'))
  await page.getByLabel('ticket',{exact:true}).pressSequentially('31415')
  await visible(page.getByText('No matching decisions.'))
  assert.deepEqual(archives,['','31415'])
  await button(/clear filters/i).click()
  await visible(page.getByText('No matching decisions.'))
  assert.deepEqual(archives,['','31415',''])
  await check('stewarding-lazy-archive-search')

  let discoverReads = 0
  const cupPosts = []
  const cupSeasons = state.seasons.map((item,index) => ({...item,srhSeasonId:201+index,isComplete:0,
    syncStatus:'synced',chaseEnabled:1,regularSeasonRaces:12,chaseSize:4,maxPointsPerRace:10}))
  await page.route('**/admin/api/cup', route => {
    if (route.request().method() === 'POST') {
      cupPosts.push(route.request().postDataJSON())
      if (cupPosts.length === 1) return route.fulfill({status:503,json:{error:'Save unavailable'}})
    } else if (++discoverReads === 1) return route.fulfill({status:503,json:{error:'Load unavailable'}})
    return route.fulfill({json:{seasons:cupSeasons}})
  })
  await go('/admin/cup/seasons')
  await button(/try again/i).click()
  await page.locator('.cup-season-option').nth(1).click()
  await button(/mark season complete/i).click()
  await button(/set as public/i).click()
  assert.equal(cupPosts.length,0)
  const chase = page.getByLabel(/Chase drivers/i)
  await chase.fill('0')
  await button(/save format/i).click()
  assert.equal(cupPosts.length,0)
  await chase.fill('5')
  await button(/save format/i).click()
  await visible(page.getByRole('alert'))
  assert.equal(await chase.inputValue(),'5')
  await button(/save format/i).click()
  await visible(page.getByText('Championship format saved.'))
  assert.equal(cupPosts.length,2)
  assert.equal(cupPosts[1].seasonId,'archive')
  assert.equal(cupPosts[1].chaseSize,5)
  await check('cup-season-change-validation-and-retry')

  let editionReads = 0
  const editionWrites = []
  await page.route('**/admin/api/wrapped*', route => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'POST') {
      editionWrites.push(route.request().postDataJSON())
      return route.fulfill({status:503,json:{error:'Save unavailable'}})
    }
    if (!url.searchParams.has('year') || url.searchParams.has('drivers')) return route.fulfill({json:[]})
    if (++editionReads === 1) return route.fulfill({status:503,json:{error:'Load unavailable'}})
    return route.fulfill({json:{...fixture(url),draft:'test',eligible:1,generated:1,unlocked:0}})
  })
  await go('/admin/wrapped')
  await visible(page.getByRole('alert'))
  assert.equal(await button(/save edition/i).count(),0)
  await button(/try again/i).click()
  await page.getByLabel('Driver name').fill('No matching driver')
  await button(/find recaps/i).click()
  await visible(page.getByText('No driver recaps match this search.'))
  await button(/launch grr wrapped/i).click()
  await button(/^cancel$/i).click()
  assert.equal(editionWrites.length,0)
  await page.getByLabel('Homepage headline').fill('Fixture headline')
  assert(await button(/launch grr wrapped/i).isDisabled())
  await button(/save edition/i).click()
  await visible(page.getByRole('alert').filter({hasText:/save unavailable/i}))
  assert.equal(await page.getByLabel('Homepage headline').inputValue(),'Fixture headline')
  assert.equal(editionWrites.length,1)
  await check('wrapped-load-retry-search-launch-cancel-and-failed-save')

  let galleryReads = 0
  const moderation = []
  const photo = {...fixture(new URL(origin + '/admin/api/gallery')).photos[0], status:'pending',submittedAt:'2026-01-01T00:00:00Z'}
  await page.route('**/admin/api/gallery', async route => {
    if (route.request().method() === 'GET') {
      if (++galleryReads === 1) return route.fulfill({status:503,json:{error:'Unavailable'}})
      return route.fulfill({json:{photos:[photo]}})
    }
    const data = route.request().postDataJSON()
    moderation.push(data.action)
    if (data.action === 'update') photo.showcaseEnabled = data.showcaseEnabled
    if (data.action === 'approve') photo.status = 'approved'
    return route.fulfill({json:{photos:[photo]}})
  })
  await go('/admin/gallery')
  await button(/try again/i).click()
  await button(/^delete$/i).click()
  assert.deepEqual(moderation,[])
  await button(/approve gallery only/i).click()
  await visible(page.getByText('Photo approved for the gallery only.'))
  await button(/^approved$/i).click()
  assert.deepEqual(moderation,['update','approve'])
  assert.equal(await page.getByRole('checkbox').isChecked(),false)
  await check('gallery-retry-cancel-delete-gallery-only')

  const switches = []
  let enabled = true
  let active = false
  for (const key of ['league-status', 'sponsor-popup']) {
    await page.route('**/admin/api/' + key, route => {
      const request = route.request()
      if (request.method() !== 'PUT') return route.fulfill({json:key === 'league-status' ? {indycar:active} : {enabled}})
      const data = request.postDataJSON()
      switches.push(data)
      if (key === 'league-status') {
        active = data.active
        return route.fulfill({json:{active}})
      }
      enabled = data.enabled
      return route.fulfill({json:{enabled}})
    })
  }
  await go('/admin')
  const popup = page.getByRole('switch',{name:/sponsor popup/i})
  await popup.click()
  await visible(page.getByText('Sponsor popup turned off.'))
  await popup.click()
  await visible(page.getByText('Sponsor popup turned on.'))
  await check('sponsor-switch-off-on')
  await go('/admin/indycar')
  const launch = page.getByRole('switch',{name:/league status/i})
  await launch.click()
  await visible(page.getByRole('switch',{checked:true}))
  await launch.click()
  await visible(page.getByRole('switch',{checked:false}))
  assert.deepEqual(switches,[{enabled:false},{enabled:true},{league:'indycar',active:true},{league:'indycar',active:false}])
  await check('indycar-switch-activate-deactivate')
  await go('/admin/indycar/results')
  await visible(button(/^edit race$/i))
  await check('indycar-inactive-historical-admin-access')

  const account = {id:'00000000-0000-4000-8000-000000000001', discord_id:'41',username:'Test admin subject',
    permission:'user',roles:'[]',created_at:1,verified_at:1,status:'active',membership:'member'}
  let permission = 'super'
  const adminPosts = []
  await page.route('**/admin/api/accounts*', route => {
    if (route.request().method() === 'POST') adminPosts.push(route.request().postDataJSON())
    return route.fulfill({json:{...fixture(new URL(origin + '/admin/api/accounts')),accounts:[account],accountTotal:1}})
  })
  await page.route('**/admin/api/accounts/session', route => route.fulfill({json:{id:'reviewer',permission,permissionFreshFor:300}}))
  await go('/admin/accounts')
  await button(/view account for/i).click()
  await button(/^suspend$/i).click()
  await button(/revoke sessions/i).click()
  await page.getByLabel('Administrative access').selectOption('admin')
  assert.equal(adminPosts.length,0)
  const link = button(/link driver record/i)
  assert(await link.isDisabled())
  await page.getByLabel('Reason for association change',{exact:false}).fill('Fixture association')
  await page.locator('#member-account-details select').last().selectOption('grrx-rally')
  await page.getByLabel('Driver record ID').fill('42')
  await link.click()
  await visible(page.getByText('Account action recorded.'))
  assert.equal(adminPosts.length,1)
  assert.equal(adminPosts[0].reason,'Fixture association')
  assert.equal(adminPosts[0].league,'grrx-rally')
  await check('accounts-protected-actions-and-association')
  permission='admin'
  account.permission='admin'
  await go('/admin/accounts')
  await button(/view account for/i).click()
  await visible(page.getByText(/Super Admin is required/))
  assert.equal(await button(/^suspend$/i).count(),0)
  await check('accounts-peer-access-restriction')
} finally {
  if (output) await writeFile(join(output,'checks.json'), JSON.stringify({outcomes,errors},null,2))
  await browser.close()
}
