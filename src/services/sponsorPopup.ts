import { adminFetch } from './adminSession'

const storageKey = 'grr:sponsor-popup:enabled'
const adminEndpoint = '/admin/api/sponsor-popup'

async function readSetting(response: Response): Promise<boolean> {
  if (!response.ok) throw new Error('Sponsor popup setting is unavailable.')
  const data = await response.json()
  if (typeof data?.enabled !== 'boolean') throw new Error('Invalid sponsor popup setting.')
  return data.enabled
}

export async function loadSponsorPopup(admin: boolean, signal: AbortSignal): Promise<boolean> {
  if (import.meta.env.DEV) return localStorage.getItem(storageKey) === 'true'
  const request = admin ? adminFetch : fetch
  return readSetting(await request(admin ? adminEndpoint : '/api/sponsor-popup', {
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  }))
}

export async function saveSponsorPopup(enabled: boolean): Promise<boolean> {
  if (import.meta.env.DEV) {
    localStorage.setItem(storageKey, String(enabled))
    return enabled
  }
  return readSetting(await adminFetch(adminEndpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  }))
}
