export const placeSearchName = (name) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
export const placeSearchBucket = (name) => [...name].slice(0, 2).map((letter) => letter.codePointAt(0).toString(16)).join('-')
export const placeIdBucket = (id) => (id % 128).toString(16).padStart(2, '0')
