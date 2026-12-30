import { GalleryImage } from '../gallery/GalleryImage'
import { useEffect, useState, type ReactNode } from 'react'
import { PhotoLightbox } from '../gallery/PhotoLightbox'
import { loadGallery } from '../../services/gallery'
import type { GalleryLeague, GalleryPhoto } from '../../types/gallery'
import { authorBalancedGalleryOrder } from '../../utils/gallerySelection'

type RailProps = {
  league: GalleryLeague
  renderHero?: (photo?: GalleryPhoto) => ReactNode
}

export function LeaguePhotoRails({ league, renderHero }: RailProps) {
  const showHero = Boolean(renderHero)
  const [photos, setPhotos] = useState<GalleryPhoto[]>([])
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)
  const [perSide, setPerSide] = useState(3)

  useEffect(() => {
    const controller = new AbortController()
    const desktop = matchMedia('(min-width: 1560px)')
    // A Rally hero and its wide-screen rails use the same approved showcase list.
    // On smaller screens request just one image until the rails become visible.
    let request = 0
    function load() {
      if (!desktop.matches && !showHero) return
      if (desktop.matches) desktop.removeEventListener('change', load)
      const revision = ++request
      loadGallery(league, desktop.matches ? 30 : 1, true, controller.signal)
        .then(items => {
          if (revision === request && !controller.signal.aborted) setPhotos(authorBalancedGalleryOrder(items))
        })
        .catch(() => { if (revision === request && !controller.signal.aborted) setPhotos([]) })
    }
    desktop.addEventListener('change', load)
    load()
    return () => {
      desktop.removeEventListener('change', load)
      controller.abort()
    }
  }, [league, showHero])

  useEffect(() => {
    const updateCapacity = () => {
      const contentWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--content'))
      const gutterWidth = Math.max(0, (window.innerWidth - contentWidth) / 2 - 32)
      const railWidth = Math.min(300, gutterWidth, Math.max(150, (window.innerHeight - 384) * 0.53))
      const tileHeight = railWidth * (10 / 16)
      const availableHeight = Math.max(tileHeight, window.innerHeight - 348)
      setPerSide(Math.max(1, Math.floor((availableHeight + 12) / (tileHeight + 12))))
    }
    updateCapacity()
    window.addEventListener('resize', updateCapacity)
    return () => window.removeEventListener('resize', updateCapacity)
  }, [])

  const visible = photos.slice(0, perSide * 2)

  const hero = renderHero?.(photos[0])
  if (!visible.length) return hero ?? null
  const leftCount = Math.ceil(visible.length / 2)
  const left = visible.slice(0, leftCount)
  const right = visible.slice(leftCount)
  const rails = (
    <div className="league-photo-rails" aria-label="Community race photos">
      {(
        [
          ['left', left],
          ['right', right],
        ] as const
      ).map(([side, sidePhotos]) =>
        sidePhotos.length ? (
          <div className={`league-photo-stack league-photo-stack--${side}`} key={side}>
            {sidePhotos.map((photo) => (
              <figure className="league-photo-rail" key={photo.id}>
                <button
                  className="league-photo-button"
                  type="button"
                  onClick={() => setSelected(photo)}
                  aria-label={`Enlarge photo by ${photo.photographer}`}
                >
                  <GalleryImage photo={photo} alt={`${league} race submitted by ${photo.photographer}`} />
                </button>
                <figcaption>Photo by {photo.photographer}</figcaption>
              </figure>
            ))}
          </div>
        ) : null,
      )}
      <PhotoLightbox photo={selected} onClose={() => setSelected(null)} />
    </div>
  )
  return <>{hero}{rails}</>
}
