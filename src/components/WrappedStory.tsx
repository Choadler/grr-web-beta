import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { WrappedPeriod } from './WrappedPeriod'
import { Link } from 'react-router-dom'
import { reportWrapped, wrappedSignIn, wrappedSlideValue } from '../services/wrapped'
import type { WrappedRecap } from '../services/wrapped'
import { wrappedPng } from '../utils/wrappedExport'
import type { WrappedFormat } from '../utils/wrappedExport'
import { loadGallery } from '../services/gallery'
import { authorBalancedGalleryOrder } from '../utils/gallerySelection'
import type { GalleryLeague, GalleryPhoto } from '../types/gallery'

const galleryLeagues: GalleryLeague[] = ['cup', 'gt', 'indycar']
const supportedLeague = (value: string): value is GalleryLeague => galleryLeagues.some((league) => league === value)
const slideLeagues = (slide: WrappedRecap['slides'][number] | undefined, recap: WrappedRecap) => {
  const leagues = (slide?.leagues ?? (slide?.league ? [slide.league] : recap.leagues ?? [])).filter(supportedLeague)
  return leagues.length ? [...new Set(leagues)] : galleryLeagues
}

const pageSize = 4
type WrappedFrame = {
  slide?: WrappedRecap['slides'][number]
  summary?: { label: string; value: string; detail: string }[]
  part?: string
  maximum?: number
}
function pages<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / pageSize) }, (_, index) =>
    items.slice(index * pageSize, (index + 1) * pageSize))
}

function WrappedPortrait({ name, avatar }: { name: string; avatar?: string }) {
  const [loaded, setLoaded] = useState(false)
  const initials = name.trim().split(/\s+/).filter(Boolean)
  const monogram = initials.length > 1 ? initials[0][0] + initials[initials.length - 1][0] : initials[0]?.slice(0, 2)
  return <span className="wrapped-portrait" aria-hidden="true">
    {monogram}
    {avatar && <img src={avatar} alt="" className={loaded ? 'is-loaded' : undefined}
      onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />}
  </span>
}

export default function WrappedStory({ recap, publicLink, target, preview = false }: {
  recap: WrappedRecap; publicLink?: string; target: string; preview?: boolean
}) {
  const [index, setIndex] = useState(0)
  const [play, setPlay] = useState(false)
  const [motion, setMotion] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [format, setFormat] = useState<WrappedFormat>('9:16')
  const [message, setMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [photos, setPhotos] = useState<Partial<Record<GalleryLeague, GalleryPhoto[]>>>({})
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const completed = useRef(false)
  const shareToggle = useRef<HTMLButtonElement>(null)
  const deck = useMemo<WrappedFrame[]>(() => {
    const slides = recap.slides.flatMap<WrappedFrame>((slide) => {
      const rows = slide.rows
      const bars = slide.bars
      if (rows && rows.length > pageSize) return pages(rows).map((group, i, groups) =>
        ({ slide: { ...slide, rows: group }, part: i + 1 + ' / ' + groups.length }))
      if (bars && bars.length > pageSize) return pages(bars).map((group, i, groups) =>
        ({ slide: { ...slide, bars: group }, part: i + 1 + ' / ' + groups.length, maximum: Math.max(...bars.map((bar) => bar.value), 1) }))
      return [{ slide }]
    })
    const highlights = recap.slides.filter((entry) => wrappedSlideValue(entry) && entry.title !== 'Rivals by league' &&
      !entry.title.endsWith(' champions'))
      .slice(0, 6).map((entry) => ({
        label: entry.title,
        value: entry.title === 'Races won' ? entry.rows?.length.toLocaleString() ?? entry.value : wrappedSlideValue(entry),
        detail: entry.rows?.length && entry.title !== 'Races won' ? entry.rows[0].label : '',
      }))
    return [...slides, { summary: highlights }]
  }, [recap])
  const last = deck.length - 1
  const frame = deck[Math.min(index, last)]
  const { slide: current, summary, maximum } = frame
  const personalIntro = index === 0 && current?.title === 'Your GRR Wrapped'
  const intro = personalIntro || (index === 0 && current?.title === 'GRR Community Wrapped')
  const lastSlide = index === last
  const backgrounds = slideLeagues(current, recap)

  // The personal recap object also changes when privacy settings are toggled.
  const galleryKey = [...new Set(recap.slides.flatMap((slide) => slideLeagues(slide, recap)))].join(',')
  useEffect(() => {
    let active = true
    const leagues = galleryKey.split(',').filter(supportedLeague)
    void Promise.allSettled(leagues.map(async (league) => {
      const showcase = await loadGallery(league, 30, true)
      return showcase.length ? showcase : loadGallery(league, 30)
    })).then((groups) => {
      if (!active) return
      setPhotos(Object.fromEntries(groups.flatMap((group, index) =>
        group.status === 'fulfilled' ? [[leagues[index], authorBalancedGalleryOrder(group.value)]] : [])))
    })
    return () => { active = false }
  }, [galleryKey])

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setMotion(!preference.matches)
    preference.addEventListener('change', change)
    return () => preference.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    if (!play || !motion || lastSlide || showShare) return
    const timer = window.setTimeout(() => setIndex((value) => Math.min(last, value + 1)), 6500)
    return () => clearTimeout(timer)
  }, [index, last, lastSlide, motion, play, showShare])
  useEffect(() => {
    if (lastSlide && !preview && !completed.current) {
      completed.current = true
      reportWrapped(recap.year, 'complete', target)
    }
  }, [lastSlide, preview, recap.year, target])

  function go(change: number) {
    setPlay(false)
    setMessage('')
    setIndex((value) => Math.max(0, Math.min(last, value + change)))
  }

  async function share(mode: 'download' | 'copy-image' | 'native' | 'link', summary = false) {
    setMessage('')
    setExporting(true)
    const url = publicLink ? new URL(publicLink, location.origin) : undefined
    if (url && target !== 'community') url.searchParams.set('from', 'share')
    try {
      if (mode === 'link' && url) {
        await navigator.clipboard.writeText(url.href)
        setMessage('Link copied.')
      } else if (mode === 'native') {
        await navigator.share({ title: recap.year + ' GRR Wrapped', url: url?.href })
      } else {
        const png = await wrappedPng(recap, summary || !current ? undefined : current, format)
        if (mode === 'copy-image') {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
          setMessage('Image copied.')
        } else {
          const url = URL.createObjectURL(png)
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = 'grr-wrapped-' + recap.year + '-' + (summary || !current ? 'summary' : index + 1) + '.png'
          anchor.click()
          window.setTimeout(() => URL.revokeObjectURL(url), 1000)
          setMessage('PNG downloaded.')
        }
      }
      if (!preview) reportWrapped(recap.year, mode === 'download' || mode === 'copy-image' ? 'export' : 'share', target)
    } catch (error) {
      setMessage(error instanceof Error && error.name === 'AbortError' ? 'Sharing canceled.' : url ? 'Sharing failed. Try downloading the PNG or copying the link.' : 'Sharing failed. Try downloading the PNG again.')
    } finally { setExporting(false) }
  }

  const finishSwipe = (event: PointerEvent) => {
    const start = pointer.current
    pointer.current = null
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(event.clientY - start.y)) go(dx < 0 ? 1 : -1)
  }

  return <section tabIndex={0} className={'wrapped-story wrapped-theme-' + recap.config.theme} aria-label={recap.year + ' GRR Wrapped'}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && showShare) {
        setShowShare(false)
        shareToggle.current?.focus()
        return
      }
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        go(event.key === 'ArrowLeft' ? -1 : 1)
      }
    }}>
    <div className="wrapped-story-top">
      <p className="eyebrow">{preview ? 'Admin preview · ' : ''}{recap.year} GRR Wrapped</p>
      <WrappedPeriod config={recap.config} />
    </div>
    <progress value={index + 1} max={last + 1} aria-label="Recap progress" />
    <div className={'wrapped-stage wrapped-stage--' + (current?.league ?? 'community') + (intro ? ' wrapped-stage--intro' : '')} onPointerDown={(event) => {
      if (event.isPrimary && event.pointerType === 'touch') pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }} onPointerCancel={() => { pointer.current = null }} onPointerUp={finishSwipe}>
      <div className="wrapped-stage-photos" aria-hidden="true">
        {backgrounds.map((league) => {
          const pool = photos[league]
          const used = deck.slice(0, index).filter((entry) => slideLeagues(entry.slide, recap).includes(league)).length
          const photo = pool?.length ? pool[used % pool.length] : null
          return <div className={'wrapped-stage--' + league} key={league}>
            {photo && <img key={photo.id} src={photo.imageUrl} alt="" decoding="async" onError={(event) => { event.currentTarget.hidden = true }} />}
          </div>
        })}
      </div>
      <div key={index} className="wrapped-reveal">
        <div className="wrapped-driver">
          {(recap.avatar || personalIntro) && <WrappedPortrait key={recap.avatar} avatar={recap.avatar} name={recap.name} />}
          <span>{recap.name}</span>
          {frame.part && <span className="wrapped-frame-part">Part {frame.part}</span>}
        </div>
        {current ? <>
          {intro ? <h1><span>{recap.year}</span> {personalIntro ? 'GRR Wrapped' : 'Community Wrapped'}</h1> : <h1>{current.title}</h1>}
          {current.value && <strong className={'wrapped-value' + (current.value.length > 14 ? ' wrapped-value--text' : '')}>{current.value}</strong>}
          {current.detail && <p>{current.detail}</p>}
          {current.rows && <ul className="wrapped-breakdown">{current.rows.map((row, index) =>
            <li key={index}><span>{row.label}</span><strong>{row.value}</strong>{row.detail && <small>{row.detail}</small>}</li>)}</ul>}
          {current.bars && <div className="wrapped-bars">{current.bars.map((bar) =>
            <div key={bar.label}><span>{bar.label}</span><meter min={0} max={maximum ?? Math.max(...current.bars!.map((entry) => entry.value), 1)}
              value={bar.value} aria-label={bar.label} /><strong>{bar.value.toLocaleString()}</strong></div>)}</div>}
        </> : <>
          <h1>{recap.year} recap</h1>
          <ul className="wrapped-summary wrapped-summary--frame">{summary?.map((entry, number) => <li key={number}>
              <span>{entry.label}</span><strong>{entry.value}</strong>
              {entry.detail && <small>{entry.detail}</small>}
            </li>)}</ul>
          {lastSlide && !preview && target !== 'personal' && <a className="button" href={wrappedSignIn(recap.year)}>Sign in to view your own Wrapped</a>}
        </>}
      </div>
    </div>
    <div className="wrapped-controls">
      <button className="button button--secondary" disabled={index === 0} onClick={() => go(-1)}>Previous</button>
      <span role="status" aria-atomic="true">{index + 1} / {last + 1}<span className="sr-only">, {current?.title ?? 'Recap summary'}</span></span>
      {lastSlide ? <button className="button" onClick={() => { setPlay(false); setIndex(0) }}>Replay</button> :
        <button className="button" onClick={() => go(1)}>{intro ? 'Start recap' : 'Next'}</button>}
      {motion && <button className="button button--secondary" disabled={lastSlide} onClick={() => setPlay(!play)}>{play ? 'Pause' : 'Autoplay'}</button>}
      {!preview && <button ref={shareToggle} className="button button--secondary" aria-expanded={showShare} onClick={() => {
        setPlay(false)
        setMessage('')
        setShowShare(!showShare)
      }}>Share and export</button>}
    </div>
    {showShare && <div className="wrapped-share">
      <label>Image size <select disabled={exporting} value={format} onChange={(event) => setFormat(event.target.value as WrappedFormat)}>
        <option value="9:16">9:16 Story</option><option value="1:1">1:1 Square</option><option value="16:9">16:9 Landscape</option>
      </select></label>
      <div className="wrapped-controls">
        <button className="button" disabled={exporting} onClick={() => void share('download')}>Download {current ? 'slide' : 'summary'} PNG</button>
        {current && <button className="button button--secondary" disabled={exporting} onClick={() => void share('download', true)}>Download summary PNG</button>}
        {typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function' &&
          <button className="button button--secondary" disabled={exporting} onClick={() => void share('copy-image')}>Copy image</button>}
        {publicLink && <><button className="button button--secondary" disabled={exporting} onClick={() => void share('link')}>Copy public link</button>
          {typeof navigator.share === 'function' && <button className="button button--secondary" disabled={exporting} onClick={() => void share('native')}>Share link</button>}</>}
      </div>
      {publicLink && <input readOnly aria-label="Public Wrapped link" value={new URL(publicLink, location.origin).href} onFocus={(event) => event.target.select()} />}
      {(exporting || message) && <p role="status">{exporting ? 'Preparing to share…' : message}</p>}
    </div>}
    {!preview && <Link className="wrapped-all-link" to="/wrapped">Browse GRR Wrapped editions</Link>}
  </section>
}

