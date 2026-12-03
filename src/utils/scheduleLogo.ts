export async function optimizeLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, or WebP image under 8 MB.')
  }
  const source = await createImageBitmap(file)
  try {
    if (source.width > 4096 || source.height > 4096) throw new Error('The original logo must be 4096 pixels or smaller in each direction.')
    const ratio = Math.min(1, 640 / Math.max(source.width, source.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(source.width * ratio))
    canvas.height = Math.max(1, Math.round(source.height * ratio))
    canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
    if (!blob || blob.type !== 'image/webp') throw new Error('This browser could not optimize the logo as WebP.')
    return blob
  } finally {
    source.close()
  }
}
