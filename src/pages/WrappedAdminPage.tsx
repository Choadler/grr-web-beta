import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import WrappedStory from '../components/WrappedStory'
import { adminFetch } from '../services/adminSession'
import { wrappedRequest } from '../services/wrapped'
import type { WrappedCampaign, WrappedConfig, WrappedRecap } from '../services/wrapped'
import { WrappedCampaignBanner } from './WrappedPage'

type Edition = {
  year: number; state: WrappedCampaign['state']; config: string; banner: number
  draft: string | null; published: string | null; published_at: string | null; generated_at: string | null
  generation_error: string | null
  eligible: number | null; generated: number; pending: number; unlocked: number; coverage: string | null
  analytics?: Record<string, number>
}
const api = '/admin/api/wrapped'
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const read = <T,>(suffix = '', input?: object) => wrappedRequest<T>(api + suffix, input, adminFetch)
const categories = { performance: 'Competitive results', rankings: 'Rankings and superlatives', rivals: 'Rivals', history: 'Historical comparisons and milestones' }
const analytics = {
  personal_view: 'Unique signed-in personal recap viewers', public_view: 'Public driver recap visits',
  community_view: 'Community recap visits', complete: 'Completed recap experiences', share: 'Sharing actions',
  export: 'Image export actions', registration: 'New accounts attributed to Wrapped', claim: 'Driver claims attributed to Wrapped',
  shared_entry: 'Visits from marked share links',
}
const defaults = (year: number): WrappedConfig => ({
  start: year + '-01-01', cutoff: today().startsWith(String(year)) ? today() : year + '-12-31',
  release: '', campaignEnd: '', headline: '', description: '', theme: 'grid', minimum: 1,
  rivalMinimum: 5, personalityMinimum: 5, categories: Object.keys(categories),
})

export function WrappedAdminPage() {
  const [editions, setEditions] = useState<Edition[]>([])
  const [year, setYear] = useState(Number(today().slice(0, 4)))
  const [error, setError] = useState('')
  useEffect(() => { void read<Edition[]>().then(setEditions).catch((failure: Error) => setError(failure.message)) }, [])
  return <section className="admin-dashboard"><div className="container">
    <div className="admin-page-heading"><div><p className="eyebrow">Grassroots Racing Administration</p><h1>GRR Wrapped</h1></div>
      <Link className="button button--secondary" to="/admin">Dashboard</Link></div>
    <div className="wrapped-admin-fields">
      <label>Edition year<input type="number" min="2000" max="2099" value={year} onChange={(event) => setYear(Number(event.target.value))} /></label>
      {editions.length > 0 && <label>Existing editions<select value={editions.some((edition) => edition.year === year) ? year : ''}
        onChange={(event) => setYear(Number(event.target.value))}><option value="" disabled>Select an edition</option>
        {editions.map((edition) => <option key={edition.year} value={edition.year}>{edition.year} · {edition.state}</option>)}</select></label>}
    </div>
    {error && <p role="alert">{error}</p>}
    {year >= 2000 && year <= 2099 && <EditionEditor key={year} year={year} onSave={(saved) =>
      setEditions((rows) => [...rows.filter((item) => item.year !== saved.year), saved].sort((a, b) => b.year - a.year))} />}
  </div></section>
}

function EditionEditor({ year, onSave }: { year: number; onSave: (edition: Edition) => void }) {
  const [edition, setEdition] = useState<Edition>()
  const [config, setConfig] = useState<WrappedConfig>(() => defaults(year))
  const [busy, setBusy] = useState(false)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [searched, setSearched] = useState(false)
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [banner, setBanner] = useState(false)
  const [preview, setPreview] = useState<WrappedRecap>()
  const [version, setVersion] = useState('draft')
  const [driverQuery, setDriverQuery] = useState('')
  const [drivers, setDrivers] = useState<{ id: string; name: string }[]>([])
  const [selectedDriver, setSelectedDriver] = useState('')
  const [confirmation, setConfirmation] = useState<'launch' | 'correct'>()
  const suffix = '?year=' + year

  useEffect(() => {
    let active = true
    void read<Edition>(suffix).then((data) => {
      if (!active) return
      setConfig(JSON.parse(data.config))
      setEdition(data)
      setReady(true)
    }).catch((failure: Error) => {
      if (!active) return
      if (failure.message === 'Edition unavailable.') setReady(true)
      else setError(failure instanceof SyntaxError || failure instanceof TypeError ? 'Could not load the edition. Check your admin session.' : failure.message)
    })
    return () => { active = false }
  }, [suffix, attempt])

  const settingsDirty = edition ? JSON.stringify(config) !== JSON.stringify(JSON.parse(edition.config)) : true
  const warnings: string[] = edition?.coverage ? JSON.parse(edition.coverage).warnings : []
  const canLaunch = Boolean(edition?.eligible && edition.generated === edition.eligible && !edition.pending && !edition.generation_error && !settingsDirty)
  const setField = <K extends keyof WrappedConfig>(key: K, value: WrappedConfig[K]) => setConfig((previous) => ({ ...previous, [key]: value }))

  async function mutate(action: string, input: object = {}) {
    if (busy || !ready) return
    setBusy(true)
    setConfirmation(undefined)
    setError('')
    setNotice('')
    try {
      let saved = await read<Edition>('', { year, action, ...input })
      setEdition(saved)
      const generating = ['generate', 'resume', 'regenerate_driver'].includes(action)
      while (generating && saved.pending) {
        saved = await read<Edition>('', { year, action: 'resume', version: saved.draft })
        setEdition(saved)
      }
      if (action === 'save') setConfig(JSON.parse(saved.config))
      if (generating) { setPreview(undefined); setDrivers([]); setSelectedDriver(''); setSearched(false) }
      setNotice(generating ? 'Generation finished. Review the warnings and preview both recaps.' : 'Edition updated.')
      onSave(saved)
    } catch (failure) {
      setError((failure as Error).message)
      await read<Edition>(suffix).then(setEdition).catch(() => {})
    }
    finally { setBusy(false) }
  }

  async function loadPreview(id: string) {
    if (previewBusy || busy) return
    setPreviewBusy(true)
    setPreview(undefined)
    setSelectedDriver(id === 'community' ? '' : id)
    setError('')
    try { setPreview(await read<WrappedRecap>(suffix + '&' + new URLSearchParams({ version, preview: id }))) }
    catch (failure) { setError((failure as Error).message); setSelectedDriver('') }
    finally { setPreviewBusy(false) }
  }

  if (!ready) return error ? <p role="alert">{error} <button className="button button--secondary" onClick={() => { setError(''); setAttempt(v => v + 1) }}>Try again</button></p> : <p role="status">Loading edition settings…</p>
  return <>
    {error && <p className="admin-notice admin-notice--error" role="alert">{error}</p>}
    {(busy || notice) && <p className="admin-notice" role="status">{busy ? 'Updating edition…' : notice}</p>}
    <form className="admin-card wrapped-admin-card" inert={busy} onSubmit={(event) => {
      event.preventDefault()
      void mutate('save', { config: { ...config, enabled: config.categories } })
    }}>
      <h2>{year} edition settings</h2>
      <div className="wrapped-admin-fields">
        <label>Reporting start (ET)<input type="date" required value={config.start} disabled={Boolean(edition?.published)} onChange={(event) => setField('start', event.target.value)} /></label>
        <label>Reporting cutoff (ET)<input type="date" required value={config.cutoff} disabled={Boolean(edition?.published)} onChange={(event) => setField('cutoff', event.target.value)} /></label>
        <label>Teaser countdown date (ET)<input type="date" value={config.release} onChange={(event) => setField('release', event.target.value)} /></label>
        <label>Last day of homepage promotion (ET)<input type="date" value={config.campaignEnd} onChange={(event) => setField('campaignEnd', event.target.value)} /></label>
        <label>Visual theme<select value={config.theme} onChange={(event) => setField('theme', event.target.value)}>
          <option value="grid">GRR Green</option><option value="night">Night Race</option><option value="track">Track Gold</option></select></label>
        <label>Starts required<input type="number" min="1" max="100" required value={config.minimum} onChange={(event) => setField('minimum', Number(event.target.value))} /></label>
        <label>Shared races for rivals<input type="number" min="5" max="100" required value={config.rivalMinimum} onChange={(event) => setField('rivalMinimum', Number(event.target.value))} /></label>
        <label>Starts for participation superlatives<input type="number" min="5" max="100" required value={config.personalityMinimum} onChange={(event) => setField('personalityMinimum', Number(event.target.value))} /></label>
        <label>Homepage headline<input value={config.headline ?? ''} maxLength={100} onChange={(event) => setField('headline', event.target.value)} /></label>
        <label>Homepage description<textarea value={config.description ?? ''} maxLength={320} onChange={(event) => setField('description', event.target.value)} /></label>
      </div>
      <fieldset><legend>Optional slide categories</legend><div className="wrapped-admin-switches">
        {Object.entries(categories).map(([key, label]) => <label key={key}><input type="checkbox" checked={config.categories.includes(key)}
          onChange={(event) => setField('categories', event.target.checked ? [...config.categories, key] : config.categories.filter((item) => item !== key))} /> {label}</label>)}
      </div></fieldset>
      <div className="wrapped-controls"><button className="button" type="submit" disabled={busy || !settingsDirty || Boolean(edition?.pending)}>Save edition</button>
        <button type="button" className="button button--secondary" onClick={() => setBanner(!banner)}>{banner ? 'Close banner preview' : 'Preview homepage banner'}</button></div>
    </form>
    {banner && <WrappedCampaignBanner edition={{ year, config, state: edition?.state === 'soon' ? 'soon' : 'live', banner: true }} preview />}
    {edition && <section className="admin-card wrapped-admin-card" aria-busy={busy} inert={previewBusy}>
      <h2>Generation and publication</h2>
      <div className="wrapped-admin-fields">
        <p>Campaign <strong>{edition.state === 'soon' ? 'Coming soon' : edition.state}</strong></p>
        <p>Eligible drivers <strong>{edition.eligible ?? '—'}</strong></p>
        <p>Generated <strong>{edition.generated}</strong></p>
        <p>Pending batches <strong>{edition.pending}</strong></p>
        <p>Generation errors <strong>{edition.generation_error ? 1 : 0}</strong></p>
        <p>Unlocked <strong>{edition.unlocked}</strong></p>
        <p>Homepage banner <strong>{edition.banner ? 'Enabled' : 'Hidden'}</strong></p>
        <p>Community recap <strong>{edition.draft ? 'Generated' : 'Awaiting generation'}</strong></p>
        <p>Published <strong>{edition.published_at ? edition.published_at + ' UTC' : 'Unpublished'}</strong></p>
      </div>
      {edition.pending > 0 && <progress value={edition.generated} max={edition.eligible ?? 1} aria-label="Recaps generated" />}
      {edition.generation_error && <p className="admin-notice admin-notice--error">{edition.generation_error}</p>}
      {edition.published && <p>Published version <code>{edition.published}</code></p>}
      {edition.draft && <p>Draft version <code>{edition.draft}</code></p>}
      {warnings.length > 0 && <ul aria-label="Generation warnings">{warnings.map((message) => <li key={message}>{message}</li>)}</ul>}
      <div className="wrapped-controls">
        {edition.pending ? <button className="button" disabled={busy} onClick={() => void mutate('resume', { version: edition.draft })}>Resume generation</button> :
          <button className="button button--secondary" disabled={busy || settingsDirty} onClick={() => void mutate('generate')}>
            {edition.draft ? 'Regenerate edition' : 'Generate GRR Wrapped'}</button>}
        {!['live','archived'].includes(edition.state) && <button className="button" disabled={busy || !canLaunch} onClick={() => setConfirmation('launch')}>Launch GRR Wrapped</button>}
        {['live','archived'].includes(edition.state) && <button className="button" disabled={busy || !canLaunch || edition.draft === edition.published}
          onClick={() => setConfirmation('correct')}>Publish corrected recaps</button>}
        {edition.state === 'archived' && <button className="button button--secondary" disabled={busy || !canLaunch} onClick={() => setConfirmation('launch')}>Restore live campaign</button>}
        <button className="button button--secondary" disabled={busy} onClick={() => void mutate('banner', { visible: !edition.banner })}>{edition.banner ? 'Hide' : 'Restore'} homepage banner</button>
        {edition.state === 'draft' && <button className="button button--secondary" disabled={busy} onClick={() => void mutate('state', { state: 'soon', confirm: true })}>Enable coming soon</button>}
        {edition.state === 'live' && <button className="button button--secondary" disabled={busy} onClick={() => {
          if (window.confirm('Archive the campaign and keep the published recaps available?')) void mutate('state', { state: 'archived', confirm: true })
        }}>Archive campaign</button>}
        {edition.state !== 'draft' && <button className="button button--secondary" disabled={busy} onClick={() => {
          if (window.confirm('Remove public access to this edition and its recaps?')) void mutate('state', { state: 'draft', confirm: true })
        }}>{edition.state === 'soon' ? 'Disable teaser' : 'Unpublish edition'}</button>}
      </div>
      {confirmation && <div className="member-panel" role="alert">
        <h3>{confirmation === 'launch' ? 'Confirm launch' : 'Confirm corrected publication'}</h3>
        <p>{year} · {config.start} to {config.cutoff} ET · {edition.eligible} eligible · {edition.generated} generated.</p>
        <p>{warnings.length} generation warnings. Homepage banner {edition.banner ? 'enabled' : 'hidden'}. Community Wrapped generated.</p>
        <div className="wrapped-controls"><button className="button" disabled={busy || !canLaunch} onClick={() => {
          const action = confirmation
          setConfirmation(undefined)
          void mutate(action, { version: edition.draft, confirm: true })
        }}>Confirm publication</button><button className="button button--secondary" onClick={() => setConfirmation(undefined)}>Cancel</button></div>
      </div>}
    </section>}
    {edition?.draft && <section className="admin-card wrapped-admin-card">
      <h2>Preview a recap</h2>
      <div className="wrapped-controls">
        <label>Snapshot <select disabled={busy || previewBusy} value={version} onChange={(event) => { setVersion(event.target.value); setPreview(undefined); setDrivers([]); setSelectedDriver(''); setSearched(false) }}>
          <option value="draft">Draft</option>{edition.published && <option value="published">Published</option>}</select></label>
        <button className="button button--secondary" disabled={busy || previewBusy} onClick={() => void loadPreview('community')}>Preview Community Wrapped</button>
      </div>
      <form className="wrapped-controls" onSubmit={(event) => {
        event.preventDefault()
        if (busy || previewBusy) return
        setError('')
        setSearched(false)
        setPreviewBusy(true)
        setPreview(undefined)
        setSelectedDriver('')
        setDrivers([])
        void read<typeof drivers>(suffix + '&' + new URLSearchParams({ version, drivers: driverQuery }))
          .then(items => { setDrivers(items); setSearched(true) }).catch((failure: Error) => setError(failure.message))
          .finally(() => setPreviewBusy(false))
      }}><label>Driver name<input disabled={busy || previewBusy} value={driverQuery} onChange={(event) => setDriverQuery(event.target.value)} /></label>
        <button className="button button--secondary" disabled={busy || previewBusy}>Find recaps</button></form>
      {previewBusy && <p role="status">Loading recaps…</p>}
      {searched && !drivers.length && <p role="status">No driver recaps match this search.</p>}
      {drivers.length > 0 && <div className="wrapped-controls"><label>Preview driver<select disabled={busy || previewBusy} value={selectedDriver} onChange={(event) => {
        void loadPreview(event.target.value)
      }}>
        <option value="" disabled>Select driver</option>{drivers.map((driver) => <option value={driver.id} key={driver.id}>{driver.name}</option>)}</select></label>
        {version === 'draft' && <button className="button button--secondary" disabled={busy || previewBusy || !selectedDriver || Boolean(edition.pending) || settingsDirty}
          onClick={() => void mutate('regenerate_driver', { driver: selectedDriver })}>Regenerate selected driver</button>}</div>}
      {preview && <WrappedStory key={version + preview.name} recap={preview} target="preview" preview />}
    </section>}
    {edition && <section className="admin-card wrapped-admin-card"><h2>Campaign analytics</h2>
      <div className="wrapped-admin-fields"><p>Unlock rate <strong>{edition.eligible ? (edition.unlocked / edition.eligible * 100).toFixed(1) + '%' : '—'}</strong></p>
        {Object.entries(analytics).map(([key, label]) => <p key={key}>{label} <strong>{edition.analytics?.[key] ?? 0}</strong></p>)}</div>
      <p>Counts deduplicate repeat actions. Anonymous visit counts use a campaign-scoped network estimate.</p>
    </section>}
  </>
}
