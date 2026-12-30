import routes from '../seo-routes.json' with { type: 'json' }

const origin = 'https://www.grassrootsracing.org'

export async function onRequestGet({ env }) {
  let rallyActive = false
  try {
    const status = await env.INDYCAR_DB?.prepare("SELECT active FROM league_status WHERE league='grrx-rally'").first()
    rallyActive = status?.active === 1
  } catch {
    // Keep the sitemap available if the Rally status row has not been deployed yet.
  }
  const visibleRoutes = routes.filter((route) => rallyActive || !route.path.startsWith('/grrx-rally'))
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${visibleRoutes.map((route) => `  <url><loc>${origin}${route.path}</loc></url>`).join('\n')}\n</urlset>\n`
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=60' } })
}
