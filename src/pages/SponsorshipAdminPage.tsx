import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { deleteSponsorshipInquiry, loadSponsorshipInquiries, updateSponsorshipInquiry } from '../services/sponsorship'
import type { SponsorshipInquiry, SponsorshipStatus } from '../types/sponsorship'

const statusLabels: Record<SponsorshipStatus, string> = { new: 'New', contacted: 'Contacted', closed: 'Closed', declined: 'Declined' }

export function SponsorshipAdminPage() {
  const [inquiries, setInquiries] = useState<SponsorshipInquiry[]>([])
  const [filter, setFilter] = useState<'all' | SponsorshipStatus>('new')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    loadSponsorshipInquiries().then((items) => {
      if (!active) return
      setInquiries(items)
      setNotes(Object.fromEntries(items.map((item) => [item.id, item.adminNotes || ''])))
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load sponsorship inquiries.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [attempt])

  const save = async (item: SponsorshipInquiry, status = item.status) => {
    setBusyId(item.id)
    setError('')
    setNotice('')
    try {
      setInquiries(await updateSponsorshipInquiry(item.id, status, notes[item.id] ?? ''))
      setNotice('Inquiry saved for ' + item.brandName + '.')
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The inquiry update failed.') }
    finally { setBusyId('') }
  }
  const remove = async (item: SponsorshipInquiry) => {
    if (!confirm(`Permanently delete the sponsorship inquiry from ${item.brandName}?`)) return
    setBusyId(item.id)
    setError('')
    setNotice('')
    try { setInquiries(await deleteSponsorshipInquiry(item.id)); setNotice('Inquiry deleted.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The inquiry could not be deleted.') }
    finally { setBusyId('') }
  }

  const visible = inquiries.filter((item) => filter === 'all' || item.status === filter)
  const newCount = inquiries.filter((item) => item.status === 'new').length
  return (
    <section className="admin-dashboard sponsorship-admin">
      <div className="container">
        <div className="admin-page-heading">
          <div><p className="eyebrow">Business inquiries</p><h1>Sponsorship Inquiries</h1>{!loading && (!error || inquiries.length > 0) && <p>{newCount} new sponsorship request{newCount === 1 ? '' : 's'} awaiting review.</p>}</div>
          <Link className="button button--secondary" to="/admin">Dashboard</Link>
        </div>
        {error && <p className="admin-notice admin-notice--error" role="alert">{error}</p>}
        {(busyId || notice) && <p className={busyId ? 'admin-notice' : 'admin-notice admin-notice--success'} role="status">{busyId ? 'Updating inquiry…' : notice}</p>}
        <div className="sponsorship-admin__filters" role="group" aria-label="Inquiry status">
          {(['new', 'contacted', 'closed', 'declined', 'all'] as const).map((status) => <button className={filter === status ? 'filter-button is-active' : 'filter-button'} type="button" key={status} aria-pressed={filter === status} onClick={() => setFilter(status)}>{status === 'all' ? 'All' : statusLabels[status]}</button>)}
        </div>
        {loading ? <p role="status">Loading sponsorship inquiries…</p> : error && !inquiries.length ? (
          <button className="button button--secondary" type="button" onClick={() => {
            setError(''); setLoading(true); setAttempt(value => value + 1)
          }}>Try again</button>
        ) : visible.length ? <div className="sponsorship-admin__list">{visible.map((item) => (
          <article className="sponsorship-inquiry" key={item.id}>
            <header><div><span className={`sponsorship-status sponsorship-status--${item.status}`}>{statusLabels[item.status]}</span><h2>{item.brandName}</h2><p>{item.league} · {item.raceName}</p></div><strong>{item.bid}</strong></header>
            <div className="sponsorship-inquiry__grid">
              <section><h3>Contact</h3><p><strong>{item.contactName}</strong><br /><a href={`mailto:${item.contactEmail}`}>{item.contactEmail}</a></p>{item.brandWebsite && <a href={item.brandWebsite} target="_blank" rel="noreferrer">Visit brand website ↗</a>}</section>
              <section><h3>Submitted</h3><p>{Number.isFinite(Date.parse(item.submittedAt)) ? new Date(item.submittedAt).toLocaleString() : 'Date unavailable'}</p>{item.reviewedBy && <small>Last reviewed by {item.reviewedBy}</small>}</section>
              <section className="sponsorship-inquiry__details"><h3>Brand &amp; sponsorship details</h3><p>{item.brandInfo}</p></section>
              <section className="sponsorship-inquiry__logos"><h3>Logos</h3><div>{item.logos.map((logo) => <a href={logo.url} target="_blank" rel="noreferrer" key={logo.id}><img loading="lazy" onError={event => { event.currentTarget.hidden = true }} src={logo.url} alt={`${item.brandName} logo`} /><span>{logo.fileName}</span></a>)}</div></section>
            </div>
            <label className="sponsorship-inquiry__notes">Internal notes<textarea disabled={busyId === item.id} rows={4} maxLength={4000} value={notes[item.id] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} /></label>
            <div className="sponsorship-inquiry__actions">
              <a className="button button--compact" href={`mailto:${item.contactEmail}?subject=${encodeURIComponent(`GRR race sponsorship — ${item.raceName}`)}`}>Email Sponsor</a>
              <label>Status<select value={item.status} disabled={Boolean(busyId)} onChange={(event) => void save(item, event.target.value as SponsorshipStatus)}>{Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <button className="button button--compact button--secondary" type="button" disabled={Boolean(busyId)} onClick={() => void save(item)}>{busyId === item.id ? 'Saving…' : 'Save Notes'}</button>
              <button className="button button--compact sponsorship-inquiry__delete" type="button" disabled={Boolean(busyId)} onClick={() => void remove(item)}>Delete</button>
            </div>
          </article>
        ))}</div> : <p className="gallery-empty">No {filter === 'all' ? '' : `${filter} `}sponsorship inquiries.</p>}
      </div>
    </section>
  )
}
