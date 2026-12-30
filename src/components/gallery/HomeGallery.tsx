import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLeagueStatus } from '../../services/leagueStatus'
import { loadGallery } from '../../services/gallery'
import type { GalleryLeague, GalleryPhoto } from '../../types/gallery'
import { galleryAuthorKey, selectAuthorBalancedPhotos } from '../../utils/gallerySelection'
import { PhotoLightbox } from './PhotoLightbox'

const leagues: GalleryLeague[] = ['cup', 'gt', 'indycar', 'grrx-rally']
const labels: Record<GalleryLeague, string> = {
  cup: 'Cup Series',
  gt: 'GT League',
  indycar: 'IndyCar',
  'grrx-rally': 'GRRx Rally Pictures',
}

export function HomeGallery() {
  const { isActive } = useLeagueStatus()
  const activeLeagueCount = leagues.filter(isActive).length
  const [photos, setPhotos] = useState<GalleryPhoto[]>([])
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)

  useEffect(() => {
    if (!activeLeagueCount) return
    const photosPerLeague = Math.ceil(6 / activeLeagueCount)
    let active = true
    Promise.all(leagues.map((league) => loadGallery(league, 30, true)))
      .then((groups) => {
        if (!active) return
        const usedAuthors = new Set<string>()
        const balanced = groups.flatMap((group) => {
          const selected = selectAuthorBalancedPhotos(group, photosPerLeague, usedAuthors)
          selected.forEach((photo) => usedAuthors.add(galleryAuthorKey(photo)))
          return selected
        })
        setPhotos(balanced)
      })
      .catch(() => {
        if (active) setPhotos([])
      })
    return () => {
      active = false
    }
  }, [activeLeagueCount])

  const visiblePhotos = photos.filter((photo) => isActive(photo.league))
  if (!visiblePhotos.length) return null

  return (
    <section className="home-gallery-section section" aria-labelledby="home-gallery-title">
      <div className="container">
        <div className="home-gallery-heading">
          <div>
            <p className="eyebrow">Community race photos</p>
            <h2 id="home-gallery-title">From the Gallery</h2>
          </div>
          <Link className="button button--outline" to="/gallery">
            View Gallery
          </Link>
        </div>
        <div className="home-gallery-grid">
          {visiblePhotos.map((photo) => (
            <figure key={photo.id}>
              <button
                className="gallery-photo-button"
                type="button"
                onClick={() => setSelected(photo)}
                aria-label={`Enlarge photo by ${photo.photographer}`}
              >
                <img
                  src={photo.thumbnailUrl || photo.imageUrl}
                  alt={`${labels[photo.league]} race submitted by ${photo.photographer}`}
                  loading="lazy"
                  decoding="async"
                />
              </button>
              <figcaption>
                <strong>{labels[photo.league]}</strong>
                <span>Photo by {photo.photographer}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
      <PhotoLightbox photo={selected && isActive(selected.league) ? selected : null} onClose={() => setSelected(null)} />
    </section>
  )
}
