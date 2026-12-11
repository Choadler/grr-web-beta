export function pdfFromJpegs(
  images: Uint8Array[],
  width = 1650,
  height = 1275,
  pageWidth = 792,
  pageHeight = 612,
) {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  let offset = 0
  const offsets: number[] = [0]
  const append = (value: string | Uint8Array) => {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value
    chunks.push(bytes)
    offset += bytes.length
  }
  const object = (id: number, body: string | Uint8Array, suffix = '') => {
    offsets[id] = offset
    append(`${id} 0 obj\n`)
    append(body)
    append(`${suffix}\nendobj\n`)
  }

  append('%PDF-1.4\n%GRR\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  const pageIds = images.map((_, index) => 3 + index * 3)
  object(
    2,
    `<< /Type /Pages /Count ${images.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`,
  )
  images.forEach((image, index) => {
    const pageId = pageIds[index]
    const imageId = pageId + 1
    const contentId = pageId + 2
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Cert ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    offsets[imageId] = offset
    append(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`,
    )
    append(image)
    append('\nendstream\nendobj\n')
    const commands = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Cert Do\nQ\n`
    object(
      contentId,
      `<< /Length ${encoder.encode(commands).length} >>\nstream\n${commands}endstream`,
    )
  })
  const xref = offset
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (let id = 1; id < offsets.length; id += 1)
    append(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  const output = new Uint8Array(offset)
  let cursor = 0
  chunks.forEach((chunk) => {
    output.set(chunk, cursor)
    cursor += chunk.length
  })
  return output
}
