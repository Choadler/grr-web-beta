import assert from 'node:assert/strict'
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
  const full = [320,390,768,1024,1100,1101,1146,1180,1200,1240,1279,1280,1281,1300,1366,1432,1440,1536,1600,1920,2560,3440]
  let checks = 0
  for (const member of [false, true]) {
    await page.route(origin + '/api/account/session', route => member
      ? route.fulfill({json:{name:'Reviewer', avatar:'/assets/branding/grr-logo.webp'}})
      : route.fulfill({status:401, json:{error:'sign_in_required'}}))
    for (const indy of [false, true]) {
      settings.leagueStatus.indycar = indy
      await resize(1440)
      await page.goto(origin, {waitUntil:'networkidle'})
      assert.equal(await page.locator('.desktop-nav-list > li').count(), indy ? 10 : 9)
      await page.locator(member ? '.member-nav--desktop img' : '.member-nav-signin.member-nav--desktop').waitFor()
      for (const percent of [100, 200]) {
        await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, percent)
        for (const width of percent === 100 ? full : [320,768,1280,1440,1920,2559,2560,3440]) {
          await resize(width)
          const layout = await page.locator('.site-header').evaluate(header => {
            const box = el => el.getBoundingClientRect()
            const rect = selector => box(header.querySelector(selector))
            const menu = rect('.menu-toggle')
            const links = [...header.querySelectorAll('.desktop-nav-list > li > a')].map(box)
            const discord = rect('.desktop-nav-list .discord-button')
            const left = rect('.header-brand-group')
            const right = rect('.member-nav--desktop')
            const drawer = menu.width > 0
            return {
              drawer,
              clear: drawer ? left.right < menu.left && !discord.width && !right.width :
                links[0].left > left.right && discord.right < right.left && right.right <= innerWidth &&
                links.every((link, i) => Math.abs(link.top - discord.top) < 1 &&
                  (!i || links[i-1].right <= link.left + 0.5)),
            }
          })
          const label = JSON.stringify({engine,member,indy,width,percent,layout})
          assert.ok(layout.clear, label)
          if (width <= 1200 || (width <= 1920 && percent === 200)) assert.ok(layout.drawer,label)
          if (width >= 1440 && percent === 100) assert.ok(!layout.drawer,label)
          checks++
        }
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '' })
      await resize(1146)
      await toggle.click()
      const panel = page.locator('.main-nav')
      await panel.locator('.mobile-nav-list .discord-button').waitFor()
      await panel.locator(member ? '.member-nav--mobile .member-nav-trigger' : '.member-nav-signin.member-nav--mobile').waitFor()
      await resize(1440)
      await page.waitForFunction(() => !document.body.classList.contains('mobile-nav-open'))
      assert.equal(await toggle.getAttribute('aria-expanded'),'false')
    }
    await page.unroute(origin + '/api/account/session')
  }

  const hero = page.locator('.hero video')
  const animation = () => page.locator('.sponsor-marquee__track').evaluate(el => getComputedStyle(el).animationName)
  assert.ok(await hero.evaluate(v => v.autoplay && v.loop && v.muted && v.hasAttribute('playsinline')))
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
  console.log(engine, checks, 'single-row or drawer layouts, drawer resize, motion and CTA checks passed')
} finally { await browser.close() }
