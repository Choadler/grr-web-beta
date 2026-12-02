import countryCodes from '../../src/config/countryCodes.json' with { type: 'json' }
import { AccountError } from './member-security.js'
import { placeIdBucket, placeSearchBucket, placeSearchName } from './geonames-index.js'

const countries = new Set(countryCodes)
const placeId = (value) => Number.isSafeInteger(value) && value > 0

export function racingProfile(value) {
  return value ? JSON.parse(value) : { hometown: null, countryCode: null, showHometown: false, showFlag: false }
}

const place = ([id, city, region, countryCode]) => ({ id, city, region, countryCode })

async function lookup(env, request, category, bucket) {
  try {
    const url = new URL(`/assets/geonames/${category}/${bucket}.json`, request.url)
    const response = await env.ASSETS.fetch(url)
    if (category === 'search' && (response.status === 404 || response.headers.get('Content-Type')?.includes('text/html'))) return []
    if (!response.ok) throw new Error()
    const result = await response.json()
    if (!Array.isArray(result)) throw new Error()
    return result
  } catch {
    throw new AccountError('location_unavailable', 503)
  }
}

export async function searchHometowns(env, request, input) {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const key = placeSearchName(name)
  const country = input.countryCode
  if ([...key].length < 2 || name.length > 100 || (country && !countries.has(country))) throw new AccountError('invalid_location_search')
  const rows = await lookup(env, request, 'search', placeSearchBucket(key))
  return rows.filter((row) => (!country || row[3] === country) && row[5].some((name) => name.startsWith(key)))
    .sort((a, b) => Number(b[5].includes(key)) - Number(a[5].includes(key)) || b[4] - a[4] || a[0] - b[0])
    .slice(0, 12).map(place)
}

export async function verifyRacingProfile(env, request, input, previous) {
  const { hometownId, countryCode, showHometown, showFlag } = input
  if ((hometownId !== null && !placeId(hometownId)) || (countryCode !== null && !countries.has(countryCode)) ||
      typeof showHometown !== 'boolean' || typeof showFlag !== 'boolean') throw new AccountError('invalid_racing_profile')
  let hometown = null
  if (hometownId !== null) {
    if (previous.hometown?.id === hometownId) hometown = previous.hometown
    else {
      const rows = await lookup(env, request, 'id', placeIdBucket(hometownId))
      const match = rows.find(([id]) => id === hometownId)
      if (!match) throw new AccountError('invalid_hometown')
      hometown = place(match)
    }
  }
  return { hometown, countryCode, showHometown: Boolean(hometown && showHometown), showFlag: Boolean(countryCode && showFlag) }
}

export function publicRacingProfile(value) {
  const profile = racingProfile(value)
  return {
    hometown: profile.showHometown && profile.hometown
      ? { city: profile.hometown.city, region: profile.hometown.region, countryCode: profile.hometown.countryCode }
      : null,
    countryCode: profile.showFlag ? profile.countryCode : null,
  }
}
