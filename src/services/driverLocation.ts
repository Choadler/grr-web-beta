import countryCodes from '../config/countryCodes.json'
import type { Hometown } from './memberAccount'

const regions = new Intl.DisplayNames(['en'], { type: 'region' })
export const countryName = (code: string) => regions.of(code) ?? code
export const racingCountries = countryCodes.map((code) => ({ code, name: countryName(code) }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'))

export const hometownLabel = (place: Omit<Hometown, 'id'>) =>
  [place.city, place.region, countryName(place.countryCode)].filter(Boolean).join(', ')
