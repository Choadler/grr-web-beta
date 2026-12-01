const encoder = new TextEncoder()
const decoder = new TextDecoder()
export const now = () => Math.floor(Date.now() / 1000)
const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const decode = (value) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
export const hash = async (value) => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
export const idPattern = /^\d{17,20}$/
export const bind = (db, sql, ...values) => db.prepare(sql).bind(...values)
export const cookie = (request, key) => request.headers.get('Cookie')?.match(new RegExp('(?:^|;\\s*)' + key + '=([A-Za-z0-9_-]+)'))?.[1]
export const sessionCookie = (audience) => '__Host-grr-' + audience
export const setCookie = (key, value, seconds) => `${key}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`
export const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' }
export const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...privateHeaders, ...headers } })
export const redirect = (path, cookies = []) => {
  const headers = new Headers({ ...privateHeaders, Location: path })
  for (const value of cookies) headers.append('Set-Cookie', value)
  return new Response(null, { status: 303, headers })
}
export class AccountError extends Error {
  constructor(code, status = 400) { super(code); this.status = status }
}
export async function limit(db, key, seconds) {
  const time = now()
  const row = await bind(db, `INSERT INTO member_limits(key,expires_at) VALUES (?,?)
    ON CONFLICT(key) DO UPDATE SET expires_at=excluded.expires_at WHERE expires_at <= ? RETURNING key`,
  key, time + seconds, time).first()
  if (!row) throw new AccountError('rate_limited', 429)
}
export function sameOrigin(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
      request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new AccountError('invalid_origin', 403)
}
export async function readInput(request) {
  sameOrigin(request)
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new AccountError('invalid_input')
  const reader = request.body?.getReader()
  if (!reader) throw new AccountError('invalid_input')
  let size = 0
  let result = ''
  const inputDecoder = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 8192) { await reader.cancel(); throw new AccountError('invalid_input', 413) }
    result += inputDecoder.decode(value, { stream: true })
  }
  try {
    const data = JSON.parse(result + inputDecoder.decode())
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error()
    return data
  } catch { throw new AccountError('invalid_input') }
}
export async function tokenCipher(secret) {
  const bytes = decode(secret ?? '')
  if (bytes.length !== 32) throw new AccountError('configuration', 503)
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return {
    async seal(id, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) }, key, encoder.encode(JSON.stringify(value)))
      return encode(iv) + '.' + encode(new Uint8Array(cipher))
    },
    async open(id, value) {
      const [iv, cipher] = value.split('.').map(decode)
      return JSON.parse(decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) }, key, cipher)))
    },
  }
}
export const audit = (db, actor, subject, action, detail = null) =>
  bind(db, 'INSERT INTO member_audit(actor_id,subject_id,action,detail,created_at) VALUES (?,?,?,?,?)',
    actor, subject, action, detail === null ? null : JSON.stringify(detail), now())
