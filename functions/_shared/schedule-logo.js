export class ScheduleInputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}
const uploadLimit = 1024 * 1024

export async function readForm(request, subject = 'event') {
  const type = request.headers.get('Content-Type') ?? ''
  if (!type.startsWith('multipart/form-data;')) throw new ScheduleInputError('Expected a multipart ' + subject + ' form.')
  if (Number(request.headers.get('Content-Length')) > uploadLimit) throw new ScheduleInputError('The optimized logo exceeds 1 MB.', 413)
  const reader = request.body?.getReader()
  if (!reader) throw new ScheduleInputError('The ' + subject + ' form is missing.')
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > uploadLimit) {
      await reader.cancel()
      throw new ScheduleInputError('The optimized logo exceeds 1 MB.', 413)
    }
    chunks.push(value)
  }
  try {
    return await new Response(new Blob(chunks), { headers: { 'Content-Type': type } }).formData()
  } catch {
    throw new ScheduleInputError('The ' + subject + ' form is invalid.')
  }
}

export function checkLogo(bytes) {
  const tag = (offset) => String.fromCharCode(...bytes.slice(offset, offset + 4))
  if (bytes.length < 30 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return false
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (data.getUint32(4, true) + 8 !== bytes.length) return false
  let canvas, frame
  let offset = 12
  while (offset + 8 <= bytes.length) {
    const size = data.getUint32(offset + 4, true)
    const content = offset + 8
    const next = content + size + (size % 2)
    if (next > bytes.length) return false
    const type = tag(offset)
    if (type === 'VP8X') {
      if (offset !== 12 || size !== 10 || bytes[content] & 2) return false
      const dimension = (i) => 1 + bytes[i] + (bytes[i + 1] << 8) + (bytes[i + 2] << 16)
      canvas = [dimension(content + 4), dimension(content + 7)]
    } else if (type === 'VP8L') {
      if (frame || size < 5 || bytes[content] !== 47) return false
      const packed = data.getUint32(content + 1, true)
      frame = [1 + (packed & 16383), 1 + ((packed >>> 14) & 16383)]
    } else if (type === 'VP8 ') {
      if (frame || size < 10 || bytes[content + 3] !== 157 || bytes[content + 4] !== 1 || bytes[content + 5] !== 42) return false
      frame = [data.getUint16(content + 6, true) & 16383, data.getUint16(content + 8, true) & 16383]
    } else if (type === 'ANIM' || type === 'ANMF') return false
    offset = next
  }
  return offset === bytes.length && frame?.every((value, index) => value > 0 && value <= 640 && (!canvas || canvas[index] === value))
}
