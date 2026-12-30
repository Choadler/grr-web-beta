// Run after pnpm build. Inspect what a crawler receives before React mounts.
import { readFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { Script } from 'node:vm'
import routes from '../../seo-routes.json' with { type:'json' }

const folder = process.env.REVIEW_DIST || 'dist'
const origin = 'https://www.grassrootsracing.org'
const sitemap = await readFile(folder + '/sitemap.xml', 'utf8')
const titles = new Set()
async function asset(name) {
  assert.ok(name.startsWith('/assets/'))
  assert.ok((await stat(folder + name)).size > 0, name)
}
for (const route of routes) {
  const file = folder + (route.path === '/' ? '/index' : route.path) + '.html'
  const html = await readFile(file, 'utf8')
  assert.ok(!titles.has(route.title), route.title)
  titles.add(route.title)
  const url = origin + route.path
  for (const snippet of [
    '<title>', '<h1>', 'name="description" content="', 'rel="canonical" href="' + url + '"',
    'property="og:title"', 'property="og:description"', 'property="og:url" content="' + url + '"',
    'property="og:image" content="' + origin + route.image + '"', 'name="twitter:image"',
  ]) assert.ok(html.includes(snippet), file + ' ' + snippet)
  assert.ok(sitemap.includes('<loc>' + url + '</loc>'), url)
  const graph = JSON.parse(html.split('data-grr-seo>')[1].split('</script>')[0])['@graph']
  assert.equal(graph.find(node => node['@type'] === 'WebPage').description, route.description)
  await asset(route.image)
  await asset(html.split('<link rel="stylesheet" href="')[1].split('"')[0])
  const loader = html.split('<script data-cfasync="false" defer src="')[1].split('"')[0]
  await asset(loader)
  const bootstrap = await readFile(folder + loader, 'utf8')
  new Script(bootstrap)
  await asset(bootstrap.split('import("')[1].split('"')[0])
}
assert.doesNotMatch(sitemap, /\/(admin|my-grr|api)\b/)
console.log(routes.length, 'public HTML documents, sitemap, images, structured data and deferred entries passed')
