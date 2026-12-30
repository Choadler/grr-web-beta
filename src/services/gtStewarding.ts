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

type OriginalResult = {
  driver: string
  classKey: string
  overallPosition: number
  classPosition: number
  total: number
  team: string
  status: string
}

// This import is frozen before stewarding. Only retain it for the selected race.
// Never fill gaps with values from the current classification.
export function originalGtResults(eventId: string, labels?: ReadonlyMap<string, string>) {
  let snapshot: OriginalResult[] | undefined
  return async (signal: AbortSignal, classLabel?: string) => {
    if (!snapshot) {
      const params = new URLSearchParams({ event: eventId, original: '1' })
      const data = await stewardRequest<{ original: OriginalResult[] }>(
        '/api/gt-stewarding?' + params, undefined, signal,
      )
      signal.throwIfAborted()
      if (!Array.isArray(data.original)) throw new Error('Original results unavailable')
      snapshot = data.original
    }
    const rows = snapshot.flatMap(row => {
      const label = labels?.get(row.classKey) ?? row.classKey
      if (classLabel && label !== classLabel) return []
      return [{
        position: classLabel ? row.classPosition : row.overallPosition,
        driver: row.driver,
        class: label,
        podiumPosition: row.classPosition,
        overallPosition: row.overallPosition,
        team: row.team || '—',
        total: row.total,
        status: row.status || '—',
      }]
    })
    if (classLabel) rows.sort((a, b) => a.position - b.position)
    return rows
  }
}
