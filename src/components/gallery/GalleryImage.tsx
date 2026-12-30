import { useState } from 'react'
import type { GalleryPhoto } from '../../types/gallery'

export function GalleryImage({ photo, alt, full = false }: { photo: GalleryPhoto; alt: string; full?: boolean }) {
  const [failed, setFailed] = useState<string[]>([])
  const urls = full ? [photo.imageUrl, photo.thumbnailUrl] : [photo.thumbnailUrl, photo.imageUrl]
  const src = urls.find(url => url && !failed.includes(url))
  if (!src) return <span className="gallery-image-missing" role="img" aria-label={alt + ' unavailable'}>Photo unavailable</span>
  return <img src={src} alt={alt} loading={full ? 'eager' : 'lazy'} decoding="async"
    onError={() => setFailed(previous => [...previous, src])} />
}
