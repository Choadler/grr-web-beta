import { useEffect, useState } from 'react'
import { gtAdminLogoUrl, saveGtEventLogo } from '../../services/gtAdmin'
import type { GtScheduledEvent } from '../../types/gtAdmin'
import { optimizeLogo } from '../../utils/scheduleLogo'

export function GtScheduleLogoEditor({ event, onClose, onSaved }: {
  event: GtScheduledEvent
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}) {
  const [draft, setDraft] = useState<{ blob: Blob; url: string }>()
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const preview = remove ? '' : draft?.url ?? (event.logoId ? gtAdminLogoUrl(event) : '')
  const dirty = Boolean(draft) || remove
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.url) }, [draft])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return <fieldset className="gt-logo-editor" disabled={busy}>
    <legend>Round {event.round} race logo</legend>
    <div className="gt-logo-editor__preview">
      {preview ? <img key={preview} src={preview} alt={`${event.track} race logo preview`} /> : <span>No race logo</span>}
    </div>
    <label>
      Choose an optional logo
      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (change) => {
        const file = change.currentTarget.files?.[0]
        change.currentTarget.value = ''
        if (!file) return
        setBusy(true)
        setError('')
        try {
          const blob = await optimizeLogo(file)
          setDraft({ blob, url: URL.createObjectURL(blob) })
          setRemove(false)
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Could not prepare the race logo.')
        } finally {
          setBusy(false)
        }
      }} />
    </label>
    {error && <p role="alert">{error}</p>}
    <div className="cup-schedule-actions">
      <button type="button" className="button" disabled={!dirty} onClick={async () => {
        setBusy(true)
        setError('')
        try {
          await saveGtEventLogo(event, remove ? null : draft?.blob ?? null)
          await onSaved(remove ? 'GT race logo removed.' : 'GT race logo saved.')
          onClose()
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Could not update the race logo.')
        } finally {
          setBusy(false)
        }
      }}>{remove ? 'Save removal' : 'Save logo'}</button>
      {event.logoId && !remove && <button type="button" onClick={() => { setDraft(undefined); setRemove(true) }}>Remove logo</button>}
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  </fieldset>
}
