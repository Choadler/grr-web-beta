import { GalleryImage } from './GalleryImage'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLeagueStatus } from '../../services/leagueStatus'
import { loadHomeShowcase } from '../../services/gallery'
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
  const activeLeagues = leagues.filter(isActive).join(',')
  const [photos, setPhotos] = useState<GalleryPhoto[]>([])
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)

  // The first league-status response may enable another series after the
  // initial photos arrive. Keep existing groups only while they remain active.
  const groupsByLeague = useRef(new Map<GalleryLeague, Promise<GalleryPhoto[]>>())
  useEffect(() => {
    const groups = groupsByLeague.current
    const current = activeLeagues ? activeLeagues.split(',') as GalleryLeague[] : []
    for (const league of groups.keys()) if (!current.includes(league)) groups.delete(league)
    if (!current.length) return
    const photosPerLeague = Math.ceil(6 / current.length)
    let active = true
    Promise.all(current.map(league => {
      const previous = groups.get(league)
      if (previous) return previous
      const request = loadHomeShowcase(league).then(items => items.slice(0, 30)).catch(() => {
        if (groups.get(league) === request) groups.delete(league)
        return []
      })
      groups.set(league, request)
      return request
    }))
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
  }, [activeLeagues])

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
                <GalleryImage photo={photo} alt={`${labels[photo.league]} race submitted by ${photo.photographer}`} />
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
