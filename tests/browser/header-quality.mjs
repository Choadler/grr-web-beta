import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { origin, serveReviewBuild } from './site.mjs'

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const engine = process.env.REVIEW_ENGINE || 'chromium'
const browser = await playwright[engine].launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
try {
  const settings = { leagueStatus: { indycar: false, 'grrx-rally': true } }
  const context = await browser.newContext({ reducedMotion: 'no-preference', serviceWorkers: 'block' })
  await serveReviewBuild(context, settings)
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const toggle = page.locator('.menu-toggle')
  const resize = width => page.setViewportSize({ width, height: 780 })
  const full = [320,390,768,820,834,895,896,897,900,920,960,1024,1080,1100,1146,1180,1200,1280,1324,1366,1432,1440,1536,1920,2560,3440]
  let checks = 0
  const more = page.getByRole('button', {name:'More', exact:true})
  const panel = page.locator('.main-nav')
  const desktop = panel.locator('.desktop-nav-list')
  const moreLinks = page.locator('#more-navigation')
  const hasFocus = item => item.evaluate(el => el === document.activeElement)

  for (const member of [false, true]) {
    await page.route(origin + '/api/account/session', route => member
      ? route.fulfill({json:{name:'Reviewer', avatar:'/assets/branding/grr-logo.webp'}})
      : route.fulfill({status:401, json:{error:'sign_in_required'}}))
    for (const indy of [false, true]) {
      settings.leagueStatus.indycar = indy
      await resize(1440)
      await page.goto(origin, {waitUntil:'networkidle'})
      assert.equal(await desktop.locator('li.nav-group').count(), indy ? 4 : 3)
      await page.locator(member ? '.member-nav--desktop img' : '.member-nav-signin.member-nav--desktop').waitFor()
      for (const percent of [100, 200]) {
        await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, percent)
        for (const width of percent === 100 ? full : [320,768,1280,1440,1791,1792,1920,2559,2560,3440]) {
          await resize(width)
          const layout = await page.locator('.site-header').evaluate(header => {
            const box = el => el.getBoundingClientRect()
            const rect = selector => box(header.querySelector(selector))
            const menu = rect('.menu-toggle')
            const links = [...header.querySelectorAll('.desktop-nav-list > li > :is(a,button)')].map(box).filter(r => r.width)
            const left = rect('.header-brand-group')
            const right = rect('.member-nav--desktop')
            const discord = rect('.desktop-nav-list .discord-button')
            const drawer = menu.width > 0
            const center = rect => (rect.top + rect.bottom) / 2
            const row = [left,...links,right]
            return {
              drawer,
              clear: drawer ? left.right < menu.left && !links.length && !right.width :
                !rect('.member-nav--mobile').width && discord.width > 0 && right.right <= innerWidth &&
                row.every((r, i) => Math.abs(center(r) - center(discord)) < 1 &&
                  (!i || row[i-1].right <= r.left + .5)),
            }
          })
          const label = JSON.stringify({engine,member,indy,width,percent,layout})
          assert.ok(layout.clear, label)
          assert.equal(layout.drawer, width < 896 * percent / 100, label)
          if (!layout.drawer) {
            assert.equal(await desktop.locator('li.nav-group:visible').count(), indy ? 4 : 3, label)
            if (width >= 1440 * percent / 100) assert.ok(!await more.isVisible(),label)
          }
          checks++
        }
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '' })
      await resize(1024)
      await more.focus()
      await page.keyboard.press('Enter')
      await moreLinks.waitFor()
      await page.waitForFunction(() => document.activeElement?.getAttribute('href') === '/gallery')
      await page.keyboard.press('Escape')
      assert.ok(await hasFocus(more))
      assert.equal(await more.getAttribute('aria-expanded'), 'false')
      await more.click()
      await page.locator('#home-title').click()
      await moreLinks.waitFor({state:'hidden'})
      await resize(896)
      await more.click()
      for (const href of ['/wrapped','/gallery','/partners','/driver-history']) {
        assert.equal(await desktop.locator('a[href="' + href + '"]:visible').count(),1)
      }
      await moreLinks.locator('a[href="/partners"]').click()
      await page.waitForURL(origin + '/partners')
      await moreLinks.waitFor({state:'hidden'})
      await more.click()
      await resize(1440)
      await moreLinks.waitFor({state:'hidden'})
      assert.equal(await desktop.getByRole('link', {name:'Partners', exact:true}).getAttribute('aria-current'),'page')
      await resize(895)
      await toggle.click()
      await panel.locator('.mobile-nav-list .discord-button').waitFor()
      await panel.locator(member ? '.member-nav--mobile .member-nav-trigger' : '.member-nav-signin.member-nav--mobile').waitFor()
      await resize(1024)
      await page.waitForFunction(() => !document.body.classList.contains('mobile-nav-open'))
      assert.equal(await toggle.getAttribute('aria-expanded'),'false')
    }
    await page.unroute(origin + '/api/account/session')
  }

  await page.goto(origin, {waitUntil:'networkidle'})
  const hero = page.locator('.hero video')
  const animation = () => page.locator('.sponsor-marquee__track').evaluate(el => getComputedStyle(el).animationName)
  assert.ok(await hero.evaluate(v => v.autoplay && v.loop && v.muted && v.hasAttribute('playsinline')))
  const source = await hero.locator('source').getAttribute('src')
  assert.equal(source, '/assets/home/grr-hero-silent.mp4')
  // In each MP4 hdlr box, the handler type follows version/flags and pre_defined.
  const mp4 = await readFile((process.env.REVIEW_DIST || 'dist') + source, 'latin1')
  const handlers = Array.from(mp4.matchAll(/hdlr.{8}(.{4})/gs), match => match[1])
  assert.ok(handlers.includes('vide') && !handlers.includes('soun'), 'The hero must have video and no audio track')
  assert.equal(await animation(),'sponsor-marquee-scroll')
  assert.equal(await page.locator('.sponsor-marquee button, .hero-actions button').count(),0)
  assert.equal(await page.locator('.hero-actions a').count(),3)
  await page.emulateMedia({reducedMotion:'reduce'})
  await hero.waitFor({state:'detached'})
  assert.equal(await animation(),'none')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await hero.waitFor({state:'attached'})
  assert.equal(await animation(),'sponsor-marquee-scroll')
  assert.deepEqual(errors,[])
  const touch = await browser.newContext({viewport:{width:1024,height:768}, hasTouch:true, reducedMotion:'reduce', serviceWorkers:'block'})
  await serveReviewBuild(touch, settings)
  const tablet = await touch.newPage()
  tablet.on('pageerror', error => errors.push(error.message))
  tablet.setDefaultTimeout(6000)
  await tablet.goto(origin, {waitUntil:'networkidle'})
  const disclosure = tablet.getByRole('button', {name:'More', exact:true})
  await disclosure.tap()
  await tablet.locator('#more-navigation').getByRole('link',{name:'Driver Search'}).tap()
  await tablet.waitForURL(origin + '/driver-history')
  await tablet.setViewportSize({width:768,height:1024})
  await tablet.getByRole('button',{name:'Open menu'}).tap()
  await tablet.getByRole('navigation',{name:'Primary'}).getByRole('link',{name:'Schedule',exact:true}).tap()
  await tablet.waitForURL(origin + '/schedule')
  await tablet.waitForLoadState('networkidle')
  assert.deepEqual(errors,[])
  await touch.close()
  console.log(engine, checks, 'header layouts, keyboard, touch, drawer, motion and CTA checks passed')
} finally { await browser.close() }
