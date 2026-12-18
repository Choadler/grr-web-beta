import { useEffect, useState } from 'react'
import { PartnerTile } from '../components/PartnerTile'
import { loadPartners, type Partner } from '../services/partners'

export function PartnersPage() {
  const [partners, setPartners] = useState<Partner[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    loadPartners(controller.signal).then(rows => {
      if (!controller.signal.aborted) setPartners(rows)
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [attempt])
  return (
    <section className="container partners-page" aria-labelledby="partners-title">
      <header className="partners-heading">
        <h1 id="partners-title">Official Partners</h1>
        <p>Thank you to the businesses that support Grassroots Racing and our racing community.</p>
      </header>
      {error ? <div className="partner-state"><p role="alert">The partner directory could not be loaded.</p>
        <button type="button" className="button button--secondary" onClick={() => { setError(false); setAttempt(n => n + 1) }}>Try again</button>
      </div> : partners === null ? <p className="partner-state" role="status">Loading partners…</p>
        : partners.length ? <div className="partner-grid">{partners.map(partner => <PartnerTile key={partner.id} partner={partner} />)}</div>
        : <p className="partner-state">There are currently no active partners.</p>}
    </section>
  )
}
