import { GalleryImage } from './GalleryImage'
import { OverlayDialog } from '../OverlayDialog'
import type { GalleryPhoto } from '../../types/gallery'

export function PhotoLightbox({
  photo,
  onClose,
  onPrevious,
  onNext,
}: {
  photo: GalleryPhoto | null
  onClose: () => void
  onPrevious?: () => void
  onNext?: () => void
}) {
  if (!photo) return null
  return (
    <OverlayDialog onDismiss={onClose}
      className="photo-lightbox"
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' && onPrevious) { event.preventDefault(); onPrevious() }
        if (event.key === 'ArrowRight' && onNext) { event.preventDefault(); onNext() }
      }}
      aria-label={`Photo by ${photo.photographer}`}
    >
      <figure>
        <button
          className="photo-lightbox__close"
          type="button"
          onClick={onClose}
          aria-label="Close enlarged photo"
        >
          ×
        </button>
        {onPrevious && (
          <button
            className="photo-lightbox__arrow photo-lightbox__arrow--previous"
            type="button"
            onClick={onPrevious}
            aria-label="View previous photo"
          >
            <span aria-hidden="true">&#8249;</span>
          </button>
        )}
        <GalleryImage photo={photo} key={photo.id} full alt={`Race photo by ${photo.photographer}`} />
        {onNext && (
          <button
            className="photo-lightbox__arrow photo-lightbox__arrow--next"
            type="button"
            onClick={onNext}
            aria-label="View next photo"
          >
            <span aria-hidden="true">&#8250;</span>
          </button>
        )}
        <figcaption>Photo by {photo.photographer}</figcaption>
      </figure>
    </OverlayDialog>
  )
}
