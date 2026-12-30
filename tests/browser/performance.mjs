import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { origin, serveReviewBuild } from './site.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const [baseline, revised, output] = process.argv.slice(2)
if (!baseline || !revised || !output) throw new Error('Pass baseline dist, revised dist and output JSON paths.')
const browser = await chromium.launch({ executablePath: process.env.REVIEW_BROWSER || undefined })
const samples = []
const width = Number(process.env.REVIEW_WIDTH || 390)
const height = width < 768 ? 844 : 900
try {
  for (let round = 0; round < 7; round++) {
    const builds = [['before',baseline],['after',revised]]
    for (const [build, dir] of round % 2 ? builds.reverse() : builds) {
      process.env.REVIEW_DIST = dir
      const context = await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
      await serveReviewBuild(context)
      await context.addInitScript(() => {
        window.reviewTiming = {lcp:0,cls:0,longTasks:0}
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) window.reviewTiming.lcp=e.startTime
        }).observe({type:'largest-contentful-paint',buffered:true})
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) if(!e.hadRecentInput) window.reviewTiming.cls+=e.value
        }).observe({type:'layout-shift',buffered:true})
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) window.reviewTiming.longTasks+=Math.max(0,e.duration-50)
        }).observe({type:'longtask',buffered:true})
      })
      const page = await context.newPage()
      const api = []
      page.on('request', request => {
        const url = new URL(request.url())
        if (url.pathname.startsWith('/api/')) api.push(url.pathname + url.search)
      })
      await page.goto(origin,{waitUntil:'networkidle'})
      const timing = await page.evaluate(() => ({
        ...window.reviewTiming, fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
        load:performance.getEntriesByType('navigation')[0].loadEventEnd,
        assets:[...new Map(performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin+'/assets/')).map(e=>[e.name,e.decodedBodySize])).values()].reduce((a,b)=>a+b,0),
        js:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.js')).reduce((a,b)=>a+b.decodedBodySize,0),
        css:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.css')).reduce((a,b)=>a+b.decodedBodySize,0),
        nodes:document.getElementsByTagName('*').length,
      }))
      const menu = page.getByRole('button', { name: 'Open menu' })
      const navigation = await menu.isVisible() ? menu : page.locator('.member-nav--desktop .member-nav-trigger')
      await navigation.click()
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      const interaction = await page.evaluate(()=>Math.max(0,...performance.getEntriesByType('event').filter(e=>e.interactionId).map(e=>e.duration)))
      samples.push({build,round:round+1,...timing,api,requests:api.length,interaction})
      await context.close()
    }
  }
  const medians = {}
  for (const build of ['before','after']) {
    const rows=samples.filter(row=>row.build===build)
    medians[build]=Object.fromEntries(['lcp','cls','longTasks','fcp','load','assets','nodes','js','css','requests','interaction'].map(k=>[k,rows.map(row=>row[k]).sort((a,b)=>a-b)[3]]))
  }
  console.log(JSON.stringify(medians))
  await writeFile(output,JSON.stringify({conditions:'Seven alternating cold Chrome contexts per build, ' + width + ' × ' + height + ' CSS pixels, reduced motion, local fixtures, no network/CPU throttling. Long-task excess is recorded until network idle. Zero LCP or interaction indicates no observation. Click duration is event timing when available, not field INP.',medians,samples},null,2))
} finally { await browser.close() }
