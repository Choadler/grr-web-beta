import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useLeagueStatus } from '../services/leagueStatus'
import routes from '../../seo-routes.json'

const publicOrigin = 'https://www.grassrootsracing.org'
const defaultImage = '/assets/branding/grr-logo.webp'

const nonIndexedPages = new Map([
  ['/driver-profile', { title: 'Driver Profile | Grassroots Racing', description: 'View a GRR driver’s public racing profile and history.' }],
  ['/driver-comparison', { title: 'GRR Driver Search & Statistics', description: 'Explore racing histories and compare GRR drivers.' }],
  ['/wrapped', { title: 'GRR Wrapped | Grassroots Racing', description: 'Explore annual racing recaps from Grassroots Racing.' }],
  ['/my-grr', { title: 'My GRR | Grassroots Racing', description: 'Manage your Grassroots Racing account.' }],
  ['/my-grr/settings', { title: 'Account Settings | Grassroots Racing', description: 'Manage your GRR racing profile and account.' }],
  ['/privacy', { title: 'Account Privacy | Grassroots Racing', description: 'Learn how Grassroots Racing handles account data.' }],
])

type SeoRoute = (typeof routes)[number]

function upsertMeta(selector: string, attributes: Record<string, string>) {
  let element = document.head.querySelector<HTMLMetaElement>(selector)
  if (!element) {
    element = document.createElement('meta')
    document.head.append(element)
  }
  Object.entries(attributes).forEach(([name, value]) => element!.setAttribute(name, value))
}

function breadcrumbSchema(route: SeoRoute) {
  if (route.path === '/') return null
  const league = route.path.includes('/gt-')
    ? { name: 'GT League', path: '/pages/gt-league' }
    : route.path.includes('/indycar')
      ? { name: 'IndyCar', path: '/pages/indycar' }
      : route.path.startsWith('/grrx-rally')
        ? { name: 'GRRx Rally', path: '/grrx-rally' }
      : route.path.includes('/cup') || route.path === '/pages/grr-cup-series' || route.path === '/pages/broadcast'
        ? { name: 'Cup Series', path: '/pages/grr-cup-series' }
        : null
  const items = [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${publicOrigin}/` }]
  if (league && league.path !== route.path) items.push({ '@type': 'ListItem', position: 2, name: league.name, item: `${publicOrigin}${league.path}` })
  items.push({ '@type': 'ListItem', position: items.length + 1, name: route.heading, item: `${publicOrigin}${route.path}` })
  return { '@type': 'BreadcrumbList', itemListElement: items }
}

export function Seo() {
  const location = useLocation()
  const rallyActive = useLeagueStatus().isActive('grrx-rally')
  useEffect(() => {
    const pathname = location.pathname.replace(/\/+$/, '') || '/'
    const admin = location.pathname === '/admin' || location.pathname.startsWith('/admin/')
    const documentPath = /^\/pages\/gt-stewarding\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(location.pathname)
    const archive = documentPath && routes.find(item => item.path === '/pages/gt-stewarding')
    const route = archive ? { ...archive, path: location.pathname, title: 'GT Stewarding Decision | Grassroots Racing', heading: 'GT Stewarding Decision' } : routes.find((item) => item.path === pathname)
    const pageMetadata = nonIndexedPages.get(location.pathname.replace(/\/+$/, ''))
    const wrappedYear = /^\/wrapped\/(20\d{2})(?:\/community|\/driver\/[\da-f-]{36})?\/?$/.exec(location.pathname)?.[1]
    const title = admin ? 'Grassroots Racing Administration' : pageMetadata?.title ?? route?.title ?? (wrappedYear ? wrappedYear + ' GRR Wrapped | Grassroots Racing' : 'Page Not Found | Grassroots Racing')
    const description = admin ? 'Grassroots Racing administration and league management.' : pageMetadata?.description ?? route?.description ?? (wrappedYear ? 'An annual racing recap from Grassroots Racing.' : 'The requested Grassroots Racing page is not available.')
    const input = new URLSearchParams(location.search)
    const canonicalParams = new URLSearchParams()
    if (input.get('season')) canonicalParams.set('season', input.get('season')!)
    if (['/grrx-rally/results', '/pages/cup-latest-race-results', '/pages/gt-race-results', '/pages/indycar-results'].includes(pathname) && input.get('event')) canonicalParams.set('event', input.get('event')!)
    if (route?.path === '/pages/gt-stats' && input.get('view') === 'records') canonicalParams.set('view', 'records')
    const canonicalSuffix = canonicalParams.size ? `?${canonicalParams}` : ''
    const canonical = route ? `${publicOrigin}${route.path}${canonicalSuffix}` : `${publicOrigin}${location.pathname}`
    const image = `${publicOrigin}${route?.image ?? defaultImage}`

    document.title = title
    upsertMeta('meta[name="description"]', { name: 'description', content: description })
    const inactiveRally = location.pathname.startsWith('/grrx-rally') && !rallyActive
    upsertMeta('meta[name="robots"]', { name: 'robots', content: admin || pageMetadata || !route || inactiveRally ? 'noindex, nofollow' : 'index, follow' })
    upsertMeta('meta[property="og:title"]', { property: 'og:title', content: title })
    upsertMeta('meta[property="og:description"]', { property: 'og:description', content: description })
    upsertMeta('meta[property="og:url"]', { property: 'og:url', content: canonical })
    upsertMeta('meta[property="og:image"]', { property: 'og:image', content: image })
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: title })
    upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: description })
    upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: image })
    const canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (canonicalLink) canonicalLink.href = canonical

    document.querySelectorAll('script[data-grr-seo]').forEach((element) => element.remove())
    if (!route) return
    const graph: Record<string, unknown>[] = [
      { '@type': 'Organization', '@id': `${publicOrigin}/#organization`, name: 'Grassroots Racing', url: `${publicOrigin}/`, logo: `${publicOrigin}${defaultImage}` },
      { '@type': 'WebSite', '@id': `${publicOrigin}/#website`, url: `${publicOrigin}/`, name: 'Grassroots Racing', publisher: { '@id': `${publicOrigin}/#organization` } },
      { '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: title, description, isPartOf: { '@id': `${publicOrigin}/#website` } },
    ]
    const breadcrumbs = breadcrumbSchema(route)
    if (breadcrumbs) graph.push(breadcrumbs)
    const script = document.createElement('script')
    script.type = 'application/ld+json'
    script.dataset.grrSeo = 'true'
    script.text = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
    document.head.append(script)
  }, [location.pathname, location.search, rallyActive])
  return null
}
