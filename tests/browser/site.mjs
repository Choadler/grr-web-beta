import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fixture } from './fixtures.mjs'

export const origin = 'http://localhost:4173'
const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.webp':'image/webp', '.png':'image/png', '.json':'application/json', '.ttf':'font/ttf', '.mp4':'video/mp4' }
export async function serveReviewBuild(context, settings = {}, missingFixtures = new Set(), siteOrigin = origin) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== siteOrigin) return route.abort()
    if (/^\/(admin\/)?api\//.test(url.pathname)) {
      const data = fixture(url, settings)
      if (data === undefined) missingFixtures.add(url.pathname)
      return route.fulfill({ status: data === undefined ? 503 : data === null ? 404 : 200, json: data ?? { error: 'Unavailable in review fixture' } })
    }
    const name = url.pathname.startsWith('/assets/') ? '.' + url.pathname : './index.html'
    try {
      const body = await readFile(path.join(process.env.REVIEW_DIST || 'dist',name))
      return route.fulfill({ body, contentType: types[path.extname(name)] || 'application/octet-stream' })
    } catch { return route.fulfill({ status: 404, body: '' }) }
  })
}
