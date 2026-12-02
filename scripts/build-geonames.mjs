import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { placeIdBucket, placeSearchBucket, placeSearchName } from '../functions/_shared/geonames-index.js'
import countryCodes from '../src/config/countryCodes.json' with { type: 'json' }

const source = 'https://download.geonames.org/export/dump/'
const sourceDir = process.env.GRR_GEONAMES_SOURCE_DIR
const load = async (file) => {
  if (sourceDir) return readFile(join(sourceDir, file))
  const response = await fetch(source + file, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`GeoNames download failed for ${file} (${response.status})`)
  return Buffer.from(await response.arrayBuffer())
}

function citiesText(zip) {
  // GeoNames publishes one deflated text file. The central directory supplies its size.
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0 || zip.readUInt16LE(end + 10) !== 1) throw new Error('Unexpected GeoNames ZIP directory')
  const central = zip.readUInt32LE(end + 16)
  const offset = zip.readUInt32LE(central + 42)
  if (zip.readUInt32LE(central) !== 0x02014b50 || zip.readUInt32LE(offset) !== 0x04034b50 ||
      zip.readUInt16LE(central + 10) !== 8) throw new Error('Unexpected GeoNames ZIP entry')
  const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28)
  const contents = inflateRawSync(zip.subarray(start, start + zip.readUInt32LE(central + 20)), { maxOutputLength: 128 * 1024 * 1024 })
  if (contents.length !== zip.readUInt32LE(central + 24)) throw new Error('Incomplete GeoNames ZIP entry')
  return contents.toString('utf8')
}

const [cities, subdivisions] = await Promise.all([load('cities500.zip'), load('admin1CodesASCII.txt')])
const regions = new Map(subdivisions.toString('utf8').split('\n').map((line) => line.split('\t', 2)).filter(([key, name]) => key && name))
const countries = new Set(countryCodes)
const idIndex = new Map()
const searchIndex = new Map()
const populated = /^PPL(?:[ACGRL]|A[2-5])?$/
const append = (map, key, value) => {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(value)
}
let count = 0
for (const line of citiesText(cities).split('\n')) {
  const [rawId, city, ascii, , , , featureClass, feature, country, , regionCode, , , , rawPopulation] = line.split('\t', 15)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id) || id <= 0 || !city || featureClass !== 'P' || !populated.test(feature) || !countries.has(country)) continue
  const region = regions.get(`${country}.${regionCode}`) ?? ''
  const row = [id, city, region === city ? '' : region, country]
  append(idIndex, placeIdBucket(id), row)
  const names = [...new Set([city, ascii].filter(Boolean).map(placeSearchName))]
  for (const bucket of new Set(names.filter((name) => [...name].length >= 2).map(placeSearchBucket))) {
    append(searchIndex, bucket, [...row, Number(rawPopulation) || 0, names])
  }
  count++
}
if (count < 100_000 || regions.size < 1_000 || idIndex.size !== 128) throw new Error('GeoNames indexes are incomplete')
const out = join(process.argv[2] ?? 'dist', 'assets', 'geonames')
for (const [category, index] of [['id', idIndex], ['search', searchIndex]]) {
  const dir = join(out, category)
  await mkdir(dir, { recursive: true })
  for (const [key, rows] of index) await writeFile(join(dir, key + '.json'), JSON.stringify(rows))
}
console.log(`Indexed ${count.toLocaleString('en-US')} GeoNames places in ${idIndex.size + searchIndex.size} assets.`)
