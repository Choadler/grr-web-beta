import { adminFetch } from './adminSession'
export async function stewardRequest<T>(
  url: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const get = url.startsWith('/admin/') ? adminFetch : fetch
  const response = await get(url, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  if (!response.headers.get('Content-Type')?.includes('application/json'))
    throw Error('Stewarding requires the Pages Functions and a connected GT database.')
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Stewarding request failed.')
  return result
}
export const raceHref = (season: string, event: string) =>
  '/pages/gt-race-results?' + new URLSearchParams({ season, event })
export const docHref = (id: string) => '/pages/gt-stewarding/' + encodeURIComponent(id)
