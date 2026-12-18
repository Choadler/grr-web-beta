import { adminFetch } from './adminSession'

export type Partner = {
  id: string
  name: string
  logo: string
  description: string
  website: string
  offer: string
  code: string
}
export type ManagedPartner = Partner & { active: boolean; position: number }
export type PartnerDirectory = { revision: number; partners: ManagedPartner[] }
const endpoint = '/api/partners'

export function safePartnerWebsite(value: string) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined
  } catch { return undefined }
}

export async function loadPartners(signal: AbortSignal): Promise<Partner[]> {
  const response = await fetch(endpoint, { credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) })
  if (!response.ok) throw new Error('Could not load the partner directory.')
  const payload = await response.json()
  if (!Array.isArray(payload.partners)) throw new Error('The partner directory is unavailable.')
  return payload.partners
}

export async function managePartners(body?: FormData): Promise<PartnerDirectory> {
  const response = await adminFetch('/admin' + endpoint, { method: body ? 'POST' : 'GET', body, cache: 'no-store' })
  if (response.status === 401 || response.status === 403) throw new Error('Sign in with your GRR administrator account to manage partners.')
  const payload = await response.json()
  if (!response.ok || !Array.isArray(payload.partners)) throw new Error(payload.error || 'The partner list is unavailable.')
  return payload
}
