// Pages deployment hashes and branch aliases use the same storage as the live site.
export const isPagesPreview = hostname => hostname.endsWith('.grr-web-beta.pages.dev')

const legacyRedirects = new Map([
  ['/driver-comparison', '/driver-history'],
  ['/pages/gt-league-team-standings', '/pages/gt-standings?mode=team'],
  ['/pages/gt-team-standings', '/pages/gt-standings?mode=team'],
  ['/pages/gt-records', '/pages/gt-stats?view=records'],
])

export function legacyDestination(pathname, search) {
  const path = pathname.replace(/\/+$/, '')
  const destination = legacyRedirects.get(path)
  if (!destination) return null
  const [target, defaults] = destination.split('?')
  const query = new URLSearchParams(defaults)
  const supplied = new URLSearchParams(search)
  const keys = ['season', 'driver', 'series', 'class', 'mode']
  if (path === '/driver-comparison') keys.push('driver1', 'driver2', 'driver3', 'driver4')
  for (const key of keys) {
    if (supplied.has(key)) query.set(key, supplied.get(key))
  }
  const params = query.toString()
  return params ? target + '?' + params : target
}
