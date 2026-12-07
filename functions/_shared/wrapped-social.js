import { publicRecap, snapshotPayload } from './wrapped.js'

const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .-+%:'
const glyphs = [
  '0E111F1111','1E111E111E','0F1010100F','1E1111111E','1F101E101F','1F101E1010','0F1017110F',
  '11111F1111','1F0404041F','010111110E','12141C1211','101010101F','111B151111','1119151311',
  '0E1111110E','1E111E1010','0E1111150B','1E111E1211','0F100E011E','1F04040404','111111110E',
  '1111110A04','1111151B11','110A040A11','110A040404','1F0204081F','0E1315110E','040C04040E',
  '0E11020C1F','1E0106011E','12121F0202','1F101E011E','0E101E110E','1F02040808','0E110E110E','0E110F010E',
  '0000000000','0000000004','00001F0000','00040E0400','1912040913','0004000400',
]
const encoder = new TextEncoder()
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

export async function wrappedSocial(context, match) {
  const [, year, slug, image] = match
  const row = await publicRecap(context.env.INDYCAR_DB, year, slug)
  if (!row) return new Response('Wrapped is unavailable.', { status: 404, headers })
  const recap = snapshotPayload(row)
  const { origin } = new URL(context.request.url)
  const url = origin + '/wrapped/' + year + '/driver/' + slug
  if (image) return new Response(await previewPng(recap), { headers: { ...headers, 'Content-Type': 'image/png' } })
  const response = await context.next()
  const result = new Response(response.body, { status: response.status, headers: response.headers })
  result.headers.set('Cache-Control', headers['Cache-Control'])
  const standout = recap.slides.find((item) => item.title === 'Championship winner') ?? recap.slides.find((item) => item.value) ?? recap.slides[0]
  const title = recap.name + ' | ' + year + ' GRR Wrapped'
  const description = [standout.title + ': ' + (standout.value || standout.rows?.[0]?.value || ''), standout.detail || standout.rows?.[0]?.label].filter(Boolean).join(' · ')
  const escaped = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
  const meta = (property, content) => '<meta property="' + property + '" content="' + escaped(content) + '">'
  return new HTMLRewriter().on('meta[property^="og:"], meta[name^="twitter:"]', { element: (element) => element.remove() })
    .on('meta[name="description"]', { element: (element) => element.setAttribute('content', description) })
    .on('link[rel="canonical"]', { element: (element) => element.setAttribute('href', url) })
    .on('title', { element: (element) => element.setInnerContent(title) })
    .on('head', { element: (element) => element.append([
      meta('og:title', title), meta('og:description', description), meta('og:url', url), meta('og:type', 'website'), meta('og:site_name', 'Grassroots Racing'),
      meta('og:image', url + '/preview.png'), meta('og:image:width', 1200), meta('og:image:height', 630),
      '<meta name="twitter:card" content="summary_large_image">',
    ].join(''), { html: true }) }).transform(result)
}

function chunk(type, bytes) {
  const result = new Uint8Array(bytes.length + 12)
  const view = new DataView(result.buffer)
  view.setUint32(0, bytes.length)
  result.set(encoder.encode(type), 4)
  result.set(bytes, 8)
  let crc = -1
  for (const byte of result.subarray(4, -4)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320)
  }
  view.setUint32(result.length - 4, ~crc)
  return result
}

export async function previewPng(recap) {
  const width = 1200, height = 630, stride = width * 3 + 1
  const raw = new Uint8Array(height * stride)
  const palette = recap.config.theme === 'night' ? [179, 225, 255] : recap.config.theme === 'track' ? [251, 222, 120] : [186, 247, 58]
  const box = (x, y, w, h, [r, g, b]) => {
    for (let row = y; row < Math.min(height, y + h); row++) {
      for (let col = x; col < Math.min(width, x + w); col++) {
        const index = row * stride + col * 3 + 1
        raw[index] = r
        raw[index + 1] = g
        raw[index + 2] = b
      }
    }
  }
  function draw(value, y, maxSize, color) {
    const clean = String(value).normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase().slice(0, 52)
    const size = Math.max(2, Math.min(maxSize, Math.floor(1040 / (6 * (clean.length || 1)))))
    for (const [index, letter] of [...clean].entries()) {
      const glyph = glyphs[charset.indexOf(letter)] ?? glyphs[36]
      for (let row = 0; row < 5; row++) {
        const bits = parseInt(glyph.slice(row * 2, row * 2 + 2), 16)
        for (let col = 0; col < 5; col++) {
          if (bits & (16 >> col)) box(78 + (index * 6 + col) * size, y + row * size, size, size, color)
        }
      }
    }
  }
  box(0, 0, width, height, [21, 25, 18])
  box(0, 0, width, 16, palette)
  box(78, 340, 1044, 3, [74, 88, 53])
  draw(recap.year + ' GRR WRAPPED', 74, 8, palette)
  draw(recap.name, 165, 13, [249, 248, 237])
  const standout = recap.slides.find((item) => item.title === 'Championship winner') ?? recap.slides.find((item) => item.value) ?? recap.slides[0]
  draw(standout.title, 373, 5, [194, 207, 174])
  draw(standout.value || standout.rows?.[0]?.value || '', 425, 11, palette)
  draw('GRASSROOTSRACING.ORG', 550, 5, [249, 248, 237])
  const info = new Uint8Array(13)
  const view = new DataView(info.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  info[8] = 8
  info[9] = 2
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]), chunk('IHDR', info), chunk('IDAT', bytes), chunk('IEND', new Uint8Array())])
}
