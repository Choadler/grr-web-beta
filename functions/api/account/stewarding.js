import { session } from '../../_shared/member-auth.js'
import { AccountError, sameOrigin } from '../../_shared/member-security.js'
import { bind, clean, jsonBody, reply } from '../../_shared/gtStewarding.js'
export async function onRequest({ request, env }) {
  try {
    if (request.method === 'POST') sameOrigin(request)
    const member = await session(request, env, 'member'),
      db = env.INDYCAR_DB
    // Re-evaluate verified ownership on every request, including newly claimed profiles.
    const scope = ` FROM gt_steward_decisions d JOIN gt_seasons s ON s.id=d.season_id
      WHERE s.status<>'draft' AND d.status<>'draft' AND EXISTS(SELECT 1 FROM member_driver_links l WHERE
      l.account_id=? AND l.league IN ('gt','indycar') AND d.driver_key='id:'||l.driver_key)`
    if (request.method === 'GET') {
      const page = Math.max(
        0,
        Math.min(10000, Math.trunc(Number(new URL(request.url).searchParams.get('page')) || 0)),
      )
      const rows = await bind(
        db,
        `SELECT d.id,d.status,d.revision,d.document,d.updated_at AS updatedAt,(d.status IN ('published','amended') AND julianday('now')<=julianday(d.updated_at)+1) AS canAppeal,
       (SELECT a.status FROM gt_steward_appeals a WHERE a.decision_id=d.id AND a.revision=d.revision LIMIT 1) AS appeal` +
          scope +
          ' ORDER BY d.updated_at DESC,d.id LIMIT 26 OFFSET ?',
        member.id,
        page * 25,
      ).all()
      const activity = await bind(
        db,
        `SELECT v.decision_id AS id,v.revision,v.status,v.created_at AS createdAt,d.ticket,d.event_id AS eventId,d.season_id AS seasonId,v.document->>'$.track' AS track,v.document->>'$.decision' AS summary
        FROM member_driver_links l JOIN gt_steward_decisions d ON d.driver_key='id:'||l.driver_key
        JOIN gt_seasons s ON s.id=d.season_id AND s.status<>'draft' JOIN gt_steward_versions v ON v.decision_id=d.id
        WHERE l.account_id=? AND l.league IN ('gt','indycar') GROUP BY v.decision_id,v.revision ORDER BY v.created_at DESC LIMIT 20`,
        member.id,
      ).all()
      return reply({
        rows: rows.results.slice(0, 25).map((r) => ({ ...r, document: JSON.parse(r.document) })),
        more: rows.results.length > 25,
        activity: activity.results,
      })
    }
    if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
    const body = await jsonBody(request),
      statement = clean(body.statement, 4000)
    if (!statement) return reply({ error: 'Enter the grounds for your appeal.' }, 400)
    const saved = await bind(
      db,
      `INSERT INTO gt_steward_appeals(id,decision_id,revision,account_id,statement,created_at)
     SELECT ?,d.id,d.revision,?,?,?` +
        scope +
        ` AND d.id=? AND d.revision=? AND d.status IN ('published','amended')
     AND julianday('now')<=julianday(d.updated_at)+1 ON CONFLICT DO NOTHING`,
      crypto.randomUUID(),
      member.id,
      statement,
      new Date().toISOString(),
      member.id,
      clean(body.id),
      Number(body.revision),
    ).run()
    return saved.meta.changes
      ? reply({ saved: true })
      : reply(
          {
            error:
              'This decision is unavailable for an appeal. Check its revision, appeal status and 24-hour filing window.',
          },
          409,
        )
  } catch (error) {
    return reply(
      {
        error:
          error instanceof AccountError
            ? error.message
            : 'Unable to access your stewarding decisions.',
      },
      error instanceof AccountError ? error.status : 400,
    )
  }
}
