import { isPagesPreview } from '../../functions/_shared/siteRoutes.js'

export interface WrappedConfig {
  start: string
  cutoff: string
  release: string
  campaignEnd: string
  headline: string
  description: string
  theme: string
  minimum: number
  rivalMinimum: number
  personalityMinimum: number
  categories: string[]
}
export interface WrappedSlide {
  title: string
  value: string
  detail: string
  league?: string
  leagues?: string[]
  bars?: { label: string; value: number }[]
  rows?: { label: string; value: string; detail?: string }[]
}
export const wrappedSlideValue = (slide: WrappedSlide) => slide.value || slide.rows?.[0]?.value || ''
export interface WrappedRecap {
  year: number
  name: string
  config: WrappedConfig
  slides: WrappedSlide[]
  leagues?: string[]
  avatar?: string
  history?: { year: number; slug: string }[]
}
export interface WrappedCampaign {
  year: number
  config: WrappedConfig
  state: 'draft' | 'soon' | 'live' | 'archived'
  banner: boolean
}
export interface WrappedMine {
  status: 'guest' | 'claim' | 'pending' | 'eligible' | 'unlocked' | 'ineligible'
  editions: { year: number; driver: string; slug: string | null; visible: boolean; recap: WrappedRecap | null; avatar: string | null }[]
}

export const wrappedApi = '/api/wrapped'
export const wrappedPath = (year: number) => '/wrapped/' + year
export const sharedPath = (year: number, slug: string) => wrappedPath(year) + '/driver/' + slug
export const wrappedSignIn = (year: number) => '/api/account/auth/start?wrapped=' + year
export const wrappedClaim = (year: number) => '/my-grr?wrapped=' + year + '#driver-claims'

export async function wrappedRequest<T>(path: string, input?: object, fetcher = fetch): Promise<T> {
  const response = await fetcher(path, input ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  } : undefined)
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.error || 'GRR Wrapped is unavailable.')
  return data
}

export function reportWrapped(year: number, action: string, target: string) {
  if (isPagesPreview(window.location.hostname)) return
  void wrappedRequest(wrappedApi + '/event/' + year, { action, target }).catch(() => {})
}
