import { useEffect, useState } from 'react'
import { CupRaceCard } from '../league/CupSchedule'
import { adminFetch } from '../../services/adminSession'
import { cupLogoUrl, cupScheduleState, cupStart, type CupOverrideKey, type CupOverrides, type CupScheduleEvent } from '../../services/cupSchedule'

type Season = { id: string; name: string; status: string; syncError?: string }
type SavedEvent = { eventId: string; overrides: CupOverrides; logoId: string | null; revision: string | null }
type AdminEvent = CupScheduleEvent & SavedEvent & {
  sourceName: string | null; sourceTrack: string; sourceDate: string | null
  sourceTime: string; sourceStartTime: string | null; sourceDistance: string | null; sourceMissing: number
}
type SeasonSchedule = { schedule: AdminEvent[]; missing: SavedEvent[] }

const fields: { key: CupOverrideKey; label: string; type?: string; max?: number }[] = [
  { key: 'eventName', label: 'Race display name', max: 160 },
  { key: 'track', label: 'Track display name', max: 160 },
  { key: 'date', label: 'Race date', type: 'date' },
  { key: 'time', label: 'Start time (Eastern)', type: 'time' },
  { key: 'distance', label: 'Distance', max: 80 },
  { key: 'description', label: 'Description', max: 1000 },
  { key: 'status', label: 'Event status' },
]
const scheduleEndpoint = (season: string) => '/admin/api/cup/schedule?' + new URLSearchParams({ season })

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await adminFetch(path, init)
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) throw new Error(body?.error ?? 'The schedule request failed. Check your admin session.')
  return body
}

async function optimizeLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, or WebP image under 8 MB.')
  }
  const source = await createImageBitmap(file)
  try {
    if (source.width > 4096 || source.height > 4096) throw new Error('The original logo must be 4096 pixels or smaller in each direction.')
    const ratio = Math.min(1, 640 / Math.max(source.width, source.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(source.width * ratio))
    canvas.height = Math.max(1, Math.round(source.height * ratio))
    canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
    if (!blob || blob.type !== 'image/webp') throw new Error('This browser could not optimize the logo as WebP.')
    return blob
  } finally {
    source.close()
  }
}

function saveEvent(season: string, event: SavedEvent, overrides: CupOverrides, logo: Blob | null, removeLogo: boolean) {
  const form = new FormData()
  form.set('eventId', event.eventId)
  form.set('revision', event.revision ?? '')
  form.set('overrides', JSON.stringify(overrides))
  form.set('removeLogo', String(removeLogo))
  if (logo) form.set('logo', logo, 'logo.webp')
  return request(scheduleEndpoint(season), { method: 'POST', body: form })
}

function RaceEditor({ event, season, close, saved }: {
  event: AdminEvent; season: string; close: () => void; saved: () => void
}) {
  const [draft, setDraft] = useState(event.overrides)
  const [logo, setLogo] = useState<{ file: Blob; url: string } | null>(null)
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const dirty = fields.some(({ key }) => event.overrides[key] !== draft[key]) || Boolean(logo) || remove
  useEffect(() => () => { if (logo) URL.revokeObjectURL(logo.url) }, [logo])
  useEffect(() => {
    if (!dirty) return
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    const link = (e: MouseEvent) => {
      const target = e.target instanceof Element && e.target.closest('a[href]')
      if (target && !e.ctrlKey && !e.metaKey && !e.shiftKey && !confirm('Discard unsaved race changes?')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', link, true)
    return () => {
      window.removeEventListener('beforeunload', unload)
      document.removeEventListener('click', link, true)
    }
  }, [dirty])

  const source = {
    eventName: event.sourceName?.trim() || event.sourceTrack.trim() || 'Round ' + event.round,
    track: event.sourceTrack, date: event.sourceDate ?? '', time: event.sourceTime,
    distance: event.sourceDistance ?? '',
    description: '', status: 'scheduled',
  }
  const status = (draft.status || source.status) as CupScheduleEvent['eventStatus']
  const track = draft.track?.trim() || source.track
  const effective: CupScheduleEvent = {
    ...event, track, eventName: draft.eventName?.trim() || source.eventName,
    date: (draft.date ?? (status === 'postponed' ? '' : source.date)) || null,
    time: draft.time || source.time, description: draft.description || null,
    distance: draft.distance || source.distance, eventStatus: status,
    status: event.winnerId ? 'completed' : status, logoId: remove ? null : event.logoId,
  }

  function change(key: CupOverrideKey, value?: string) {
    setDraft((current) => {
      const next = { ...current }
      if (value === undefined) delete next[key]
      else next[key] = value
      return next
    })
  }

  return <form className="cup-schedule-editor" onSubmit={async (e) => {
    e.preventDefault()
    if (busy) return
    if (effective.date && !Number.isFinite(cupStart(effective))) {
      setError('Enter a start time that exists on the selected date in Eastern Time.')
      return
    }
    setError('')
    setBusy(logo ? 'Uploading logo and saving…' : 'Saving…')
    try {
      await saveEvent(season, event, draft, logo?.file ?? null, remove)
      saved()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy('')
    }
  }}>
    <h3>Edit round {event.round}</h3>
    <p>Changes affect GRR’s published schedule. Update SimRacerHub separately when needed.</p>
    {event.winnerId && status !== 'scheduled' && <p role="status">Official results exist for this race. Review the conflicting event status.</p>}
    <fieldset disabled={Boolean(busy)}>
      <legend>Event overrides</legend>
      <div className="cup-schedule-fields">
        {fields.map(({ key, label, type, max }) => <div key={key}>
          <label>{label}
            {key === 'status' ? <select value={draft[key] ?? ''} onChange={(e) => change(key, e.target.value || undefined)}>
              <option value="">Inherit scheduled status</option>
              <option value="scheduled">Scheduled</option><option value="postponed">Postponed</option><option value="cancelled">Cancelled</option>
            </select> : key === 'description' ? <textarea maxLength={max} value={draft[key] ?? ''} onChange={(e) => change(key, e.target.value || undefined)} /> :
              <input type={type ?? 'text'} maxLength={max} value={draft[key] ?? source[key]} onChange={(e) => change(key, e.target.value || (key === 'date' ? '' : undefined))} />}
          </label>
          <div className="cup-schedule-field-note">
            <small>{key === 'status' || key === 'time' && !event.sourceStartTime ? 'Default' : 'Source'} · {source[key] || 'None'}</small>
            <button type="button" className="button button--secondary" disabled={draft[key] === undefined} onClick={() => change(key)}>Reset</button>
          </div>
          {key === 'date' && <button type="button" className="button button--secondary" onClick={() => change(key, '')}>Set date TBD</button>}
        </div>)}
      </div>
      <label>Race logo
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setBusy('Optimizing logo…')
          setError('')
          try {
            const optimized = await optimizeLogo(file)
            setLogo({ file: optimized, url: URL.createObjectURL(optimized) })
            setRemove(false)
          }
          catch (reason) { setError((reason as Error).message) }
          finally { setBusy('') }
        }} />
      </label>
      {(event.logoId || logo) && !remove && <button type="button" className="button button--secondary" onClick={() => { setLogo(null); setRemove(Boolean(event.logoId)) }}>Remove logo</button>}
      {remove && <button type="button" className="button button--secondary" onClick={() => setRemove(false)}>Restore current logo</button>}
    </fieldset>
    <h4>Public schedule preview</h4>
    <CupRaceCard event={effective} season={season} preview logo={logo?.url} />
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">{busy} <progress aria-label={busy} /></p>}
    <div className="cup-schedule-actions">
      <button type="submit" className="button" disabled={!dirty || Boolean(busy)}>Save changes</button>
      <button type="button" className="button button--secondary" disabled={Boolean(busy)} onClick={() => {
        if (!dirty || confirm('Discard unsaved race changes?')) close()
      }}>Cancel</button>
      <button type="button" className="button button--secondary" disabled={Boolean(busy)} onClick={() => {
        if (confirm('Reset all overrides and remove the logo? Save changes to publish the reset.')) {
          setDraft({}); setLogo(null); setRemove(Boolean(event.logoId))
        }
      }}>Reset all</button>
    </div>
  </form>
}

export function CupScheduleAdmin() {
  const [now] = useState(Date.now)
  const [seasons, setSeasons] = useState<Season[]>()
  const [season, setSeason] = useState('')
  const [payload, setPayload] = useState<SeasonSchedule>()
  const [editing, setEditing] = useState<AdminEvent>()
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [resetting, setResetting] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    request<{ seasons: Season[] }>('/admin/api/cup', { signal: controller.signal }).then(({ seasons }) => {
      setSeasons(seasons)
      setSeason(seasons.find((item) => item.status === 'active')?.id ?? seasons[0]?.id ?? '')
    }).catch((reason) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!season) return
    const controller = new AbortController()
    request<SeasonSchedule>(scheduleEndpoint(season), { signal: controller.signal }).then(setPayload)
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [season, revision])

  const reload = () => { setError(''); setPayload(undefined); setRevision((value) => value + 1) }
  const saved = () => { setEditing(undefined); setNotice('Schedule changes saved.'); reload() }
  const syncError = seasons?.find((item) => item.id === season)?.syncError
  return <section className="cup-season-manager cup-schedule-admin">
    <h2>Schedule Management</h2>
    {seasons?.length ? <label>Season <select value={season} disabled={Boolean(editing) || resetting} onChange={(e) => {
      setError(''); setNotice(''); setPayload(undefined); setSeason(e.target.value)
    }}>{seasons.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label> : null}
    {syncError && <p role="status">Latest SRH sync reported an issue. {syncError}</p>}
    {error && <p role="alert">{error} {season && <button className="button button--secondary" onClick={reload}>Reload events</button>}</p>}
    {notice && <p role="status">{notice}</p>}
    {!error && (!seasons || (season && !payload)) && <p role="status">Loading schedule…</p>}
    {seasons && !seasons.length && <p>Discover a Cup season in Season Manager first.</p>}
    {editing ? <RaceEditor key={editing.eventId} event={editing} season={season} close={() => setEditing(undefined)} saved={saved} /> :
      payload && <>
        {payload.schedule.length === 0 && <p>Sync this season to import its schedule.</p>}
        <ul className="cup-schedule-admin__events">
          {payload.schedule.map((event) => <li key={event.eventId}>
            <div><small>Round {event.round}</small><strong>{event.eventName}</strong><span>{event.track}</span></div>
            <div><span>{event.date ? event.date + ' · ' + event.time + ' ET' : 'Date TBD'}</span>
              <span>{cupScheduleState(event, now)}</span>
              {event.sourceMissing ? <small>Missing from latest SRH schedule</small> : null}
              {event.winnerId && event.eventStatus !== 'scheduled' && <small>Official results conflict with {event.eventStatus} status</small>}</div>
            <div><span>{event.logoId || Object.keys(event.overrides).length ? 'Customized' : 'Source values'}</span>
              {event.logoId && <img className="cup-race__logo" alt="Race logo" src={cupLogoUrl(event.logoId)} width="64" height="40" loading="lazy" />}</div>
            <button type="button" className="button button--secondary" onClick={() => { setNotice(''); setEditing(event) }} aria-label={'Edit ' + event.eventName}>Edit</button>
          </li>)}
        </ul>
        {payload.missing.length > 0 && <section>
          <h3>Events missing from SimRacerHub</h3>
          <p>These overrides are still linked to their original events.</p>
          <ul className="cup-schedule-admin__events">{payload.missing.map((event) => <li key={event.eventId}>
            <div><strong>{event.overrides.eventName || event.eventId}</strong><small>{event.eventId}</small></div>
            {event.logoId && <img className="cup-race__logo" alt="Race logo" src={cupLogoUrl(event.logoId)} width="64" height="40" loading="lazy" />}
            <button type="button" className="button button--secondary" disabled={resetting} onClick={async () => {
              if (!confirm('Reset the overrides for this removed event?')) return
              setResetting(true)
              try { await saveEvent(season, event, {}, null, true); saved() }
              catch (reason) { setError((reason as Error).message) }
              finally { setResetting(false) }
            }}>Reset overrides</button>
          </li>)}</ul>
        </section>}
      </>}
  </section>
}
