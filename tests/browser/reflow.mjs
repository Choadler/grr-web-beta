import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { driver } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
const [matrix, output] = process.argv.slice(2)
const routes = [...new Set(JSON.parse(await readFile(matrix, 'utf8')).results.map(r => r.route))]
const missing = new Set(), failures = [], samples = [], links = new Set(), errors = [], fixtureErrors = []
const sizes = [80,100,125,150,200].map(zoom => ({
  width: Math.round(144000 / zoom), height: Math.round(90000 / zoom), zoom, text: 100,
})).concat([320,390,768].map(width => ({width, height: 900, zoom: 100, text: 200})))
try {
  const context = await browser.newContext({ reducedMotion:'reduce', serviceWorkers:'block' })
  await serveReviewBuild(context, { classCount:5, leagueStatus: {cup:true,gt:true,indycar:true,'grrx-rally':true} }, missing)
  const p = await context.newPage()
  p.on('pageerror', error => errors.push([p.url(), error.message]))
  p.on('console', msg => {
    if (msg.type() !== 'error') return
    const url = msg.location().url
    const expected = (url.startsWith(origin + '/api/sporting-code?') && msg.text().includes('404')) ||
      (url.startsWith('https://challenges.cloudflare.com/turnstile/') && msg.text().includes('ERR_FAILED'))
    const log = expected ? fixtureErrors : errors
    log.push([p.url(),url,msg.text().slice(0,180)])
  })
  for (const route of routes) {
    await p.goto(origin + route + (route === '/driver-profile' ? '?' + new URLSearchParams({name: driver}) : ''), { waitUntil:'networkidle' })
    for (const href of await p.locator('a[href]').evaluateAll(els=>els.map(a=>a.href))) links.add(href)
    for (const size of sizes) {
      await p.setViewportSize({width: size.width, height: size.height})
      if (size.text === 200) await p.evaluate(()=>document.documentElement.style.setProperty('font-size','200%','important'))
      const result = await p.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        const pageWidth = document.documentElement.scrollWidth
        const bad = pageWidth > innerWidth+1
        const elements = !bad ? [] : [...document.querySelectorAll('body *')].filter(el => {
          if (!el.getClientRects().length || el.getBoundingClientRect().right <= innerWidth+1) return false
          for (let a=el.parentElement; a && a!==document.body; a=a.parentElement) {
            if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX)) return false
          }
          return true
        }).slice(0,6).map(el=>[el.className || el.tagName,Math.round(el.getBoundingClientRect().right)])
        return {pageWidth,bad,elements}
      })
      const item = {route,...size,...result}
      samples.push(item)
      if (result.bad) failures.push(item)
    }
  }
  await writeFile(output, JSON.stringify({conditions:'Effective CSS viewports of a 1440 × 900 desktop at five zoom levels, plus separate root font doubling. Browser zoom controls are not driven.', samples, failures, errors, fixtureErrors, links:[...links], missing:[...missing]},null,2))
  console.log({samples:samples.length,failures:failures.length,errors:errors.length,links:links.size,missing:[...missing]})
  if (errors.length || failures.length || missing.size) process.exitCode=1
} finally { await browser.close() }
