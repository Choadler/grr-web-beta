import { useEffect, useState } from 'react'
import { loadSponsorPopup, saveSponsorPopup } from '../../services/sponsorPopup'

export function SponsorPopupSwitch() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    loadSponsorPopup(true, controller.signal).then((value) => {
      if (!controller.signal.aborted) setEnabled(value)
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true)
    })
    return () => controller.abort()
  }, [])

  async function toggle() {
    setSaving(true)
    setMessage('')
    try {
      const saved = await saveSponsorPopup(!enabled)
      setEnabled(saved)
      setMessage(saved ? 'Sponsor popup turned on.' : 'Sponsor popup turned off.')
    } catch {
      setMessage('Could not save the sponsor popup setting. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-card admin-card--standalone" aria-labelledby="sponsor-popup-title">
      <header className="admin-card__standalone-heading">
        <h2 id="sponsor-popup-title">Sponsor Popup</h2>
      </header>
      <div className="admin-card__content">
        <button className={enabled ? 'button' : 'button button--secondary'} type="button"
          role="switch" aria-checked={enabled === true} aria-labelledby="sponsor-popup-title"
          aria-describedby="sponsor-popup-help" disabled={enabled === null || saving}
          onClick={() => void toggle()}>
          {saving ? 'Saving…' : loadError ? 'Unavailable' : enabled === null ? 'Loading…' : enabled ? 'On' : 'Off'}
        </button>
        <p id="sponsor-popup-help">Show the Simpatico announcement once per browser tab when visitors open the public site.</p>
        <p role="status">{loadError ? 'Could not load the sponsor popup setting. Refresh to try again.' : message}</p>
      </div>
    </section>
  )
}
