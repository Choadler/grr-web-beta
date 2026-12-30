import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { recapRoute } from './fixtures.mjs'
import { origin, serveReviewBuild } from './site.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const axe = process.env.AXE_SCRIPT || require.resolve('axe-core/axe.min.js')
const browser = await chromium.launch({executablePath:process.env.REVIEW_BROWSER || undefined})
const rows = []
try {
  const context = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'})
  await serveReviewBuild(context,{classCount:5})
  const page = await context.newPage()
  const matrix = process.env.REVIEW_MATRIX && JSON.parse(await readFile(process.env.REVIEW_MATRIX,'utf8'))
  const routes = matrix ? [...new Set(matrix.results.map(item => item.route === '/driver-profile' ? '/driver-profile?name=Alexandra' : item.route))] : ['/','/schedule','/pages/cupstandings','/pages/cup-series-schedule','/pages/gt-standings','/pages/gt-race-results',
    '/gallery','/driver-profile?name=Alexandra','/my-grr','/my-grr/settings',recapRoute,'/admin','/admin/gt/seasons','/admin/wrapped']
  for (const route of routes) {
    await page.goto(origin+route,{waitUntil:'networkidle'})
    await page.addScriptTag({path:axe})
    const found = await page.evaluate(async()=> (await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
    })).violations.map(v=>({rule:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})))
    rows.push({route,found})
  }
  await writeFile(process.argv[2],JSON.stringify(rows,null,2))
  if (!process.env.REVIEW_BASELINE && rows.some(row => row.found.length)) process.exitCode = 1
  console.log(rows.map(row=>[row.route,row.found.map(v=>v.rule)]))
} finally {await browser.close()}
