import { database } from './review-database.mjs'
import { onRequest as middleware } from '../functions/_middleware.js'
import { onRequest as admin } from '../functions/admin/api/partners.js'
import { onRequest as directory } from '../functions/api/partners.js'
import { hash, now } from '../functions/_shared/member-security.js'

export async function partnerFixture(origin) {
  const { db, sqlite } = database()
  const objects = new Map()
  const bucket = {
    async put(key, bytes) { objects.set(key, bytes) },
    async get(key) { return objects.has(key) ? { body: objects.get(key), httpEtag: '"' + key + '"' } : null },
    async delete(key) { objects.delete(key) },
  }
  const env = { INDYCAR_DB: db, GALLERY_BUCKET: bucket, GRR_ACCOUNT_ORIGIN: origin }
  const cookies = {}
  for (const role of ['admin', 'user']) {
    const token = crypto.randomUUID()
    const time = now()
    sqlite.prepare('INSERT INTO member_accounts(id,discord_id,username,verified_at,next_sync,created_at,permission) VALUES(?,?,?,?,?,?,?)')
      .run(role, role, role, time, time + 300, time, role)
    sqlite.prepare("INSERT INTO member_sessions VALUES(?,?,'member',?,?)").run(await hash(token), role, time, time + 3600)
    cookies[role] = '__Host-grr-member=' + token
  }
  async function serve(request) {
    const tasks = []
    const ctx = { env, request, data: {}, waitUntil: work => tasks.push(work) }
    const handler = new URL(request.url).pathname === '/admin/api/partners' ? admin : directory
    const response = await middleware({ ...ctx, next: () => handler(ctx) })
    await Promise.all(tasks)
    return response
  }
  return { sqlite, objects, serve, cookies }
}
