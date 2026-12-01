import { useState } from 'react'
import { useLeagueStatus, type LeagueKey } from '../../services/leagueStatus'

export function LeagueStatusSwitch({ league }: { league: LeagueKey }) {
  const { isActive, ready, loadError, saveStatus } = useLeagueStatus()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const active = isActive(league)

  async function toggle() {
    setSaving(true)
    setMessage('')
    try {
      await saveStatus(league, !active)
      setMessage('League status saved.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save league status.')
    } finally {
      setSaving(false)
    }
  }

  return <section className="admin-card admin-card--standalone" aria-labelledby="league-status-title">
    <header className="admin-card__standalone-heading"><h2 id="league-status-title">League Status</h2></header>
    <div className="admin-card__content">
      <button className={active ? 'button' : 'button button--secondary'} type="button" role="switch" aria-checked={active}
        aria-labelledby="league-status-title" aria-describedby="league-status-help"
        disabled={!ready || loadError || saving} onClick={toggle}>
        {saving ? 'Saving…' : loadError ? 'Unavailable' : !ready ? 'Loading…' : active ? 'Active' : 'Inactive'}
      </button>
      <p id="league-status-help">Deactivation hides this league from active website sections and preserves its historical data.</p>
      <p role="status">{loadError ? 'League status could not be loaded. Refresh to try again.' : message}</p>
    </div>
  </section>
}
