import { cachedPublicGet } from './publicCache.js'

// The Cache API is per-colocation. A versioned key reaches every location
// without attempting a best-effort purge in the steward's location only.
export async function classificationCache(context, ttl, load) {
  if (!context.env.INDYCAR_DB || typeof caches === 'undefined' || !caches.default) return load()
  const revision = await context.env.INDYCAR_DB.prepare(
    "SELECT max(id) AS id FROM gt_steward_audit WHERE action IN ('publish','amend','rescind','official','reopen','import','reimport','correct_results','delete_results','rescore')",
  ).first()
  const key = new URL(context.request.url)
  key.searchParams.set('_classification', String(revision?.id ?? 0))
  const response = await cachedPublicGet(
    { ...context, request: new Request(key) },
    ttl,
    async () => {
      const source = await load()
      const storable = new Response(source.body, source)
      if (source.ok) storable.headers.set('Cache-Control', 'public, max-age=' + ttl)
      return storable
    },
  )
  const fresh = new Response(response.body, response)
  fresh.headers.set('Cache-Control', 'no-cache')
  return fresh
}
