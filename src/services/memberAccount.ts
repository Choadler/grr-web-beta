import { driverKey } from './driverComparisonStats'

export const leagueNames: Record<string, string> = {
  cup: 'Cup Series', gt: 'GT League', indycar: 'IndyCar', 'grrx-rally': 'GRRx Rally', 'gt3-am': 'GT3 Am', 'gt3-pro': 'GT3 Pro', gtp: 'GTP',
}
export interface DriverRecord { league: string; driver_key: string; name: string }
export interface Claim { id: string; league: string; name: string; status: string; reason?: string; dispute: number }
export interface MemberProfile {
  name: string
  avatar: string | null
  admin: boolean
  driver?: string
}
export interface Hometown {
  id: number
  city: string
  region: string
  countryCode: string
}
export interface PublicRacingProfile {
  hometown: Omit<Hometown, 'id'> | null
  countryCode: string | null
}
export interface RacingProfile extends PublicRacingProfile {
  hometown: Hometown | null
  showHometown: boolean
  showFlag: boolean
}
export interface Dashboard extends MemberProfile {
  racingProfile?: RacingProfile
  memberships: string[]
  links: DriverRecord[]
  claims: Claim[]
  matching: 'unchecked' | 'name_required' | 'indexing' | 'matched' | 'no_match'
  verifiedAt: number
}
export function driverHistory(name: string) {
  return '/driver-history?' + new URLSearchParams({ driver1: driverKey(name) })
}

export const adminPanel = '/admin'

const messages: Record<string, string> = {
  invalid_location_search: 'Enter a city or town name with at least two characters.',
  location_unavailable: 'Hometown search is temporarily unavailable.',
  invalid_hometown: 'We couldn’t verify that hometown. Select another match and try again.',
  invalid_racing_profile: 'Select a listed hometown or racing flag and try again.',
  sign_in_required: 'Sign in to access your account.',
  membership_required: 'Join the Grassroots Racing Discord before signing in.',
  configuration: 'Discord sign-in is temporarily unavailable.',
  discord_unavailable: 'Discord could not verify your membership. Try again shortly.',
  verification_required: 'Membership verification is pending. Try again shortly.',
  reauthenticate: 'Sign in with Discord again to verify your membership.',
  unavailable: 'The account service is temporarily unavailable.',
  suspended: 'Your website account is suspended.',
  deletion_requested: 'We received your account deletion request. Access is disabled.',
  admin_required: 'Your account does not have GRR administrative access.',
  super_reauth_required: 'Sign in again as a Super Admin to make this change.',
  invalid_state: 'This sign-in attempt expired. Start again.',
  login_cancelled: 'Discord sign-in was cancelled.',
  rate_limited: 'Please wait before trying again.',
  claim_pending: 'You already have a pending claim for this league.',
  ownership_conflict: 'That driver record conflicts with an existing association.',
  claim_self_review: 'Another administrator must review your driver claim.',
  claim_unavailable: 'That claim is no longer available for this action.',
  last_super: 'At least one operational Super Admin is required.',
  reason_required: 'Enter a reason before submitting this change.',
  invalid_search: 'Enter at least two characters.',
  untrusted_nicknames: 'Automatic approval requires server-side confirmation that staff control nicknames.',
}
export const accountMessage = (code: string) => messages[code] ?? 'The account request could not be completed.'
export async function accountRequest<T>(path: string, input?: object): Promise<T> {
  const response = await fetch(path, input ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  } : undefined)
  const payload = await response.json().catch(() => ({ error: 'unavailable' }))
  if (!response.ok || payload.error) throw new Error(payload.error || 'unavailable')
  return payload as T
}
