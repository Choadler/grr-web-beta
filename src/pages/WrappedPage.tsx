import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { WrappedPeriod } from '../components/WrappedPeriod'
import { accountMessage } from '../services/memberAccount'
import WrappedStory from '../components/WrappedStory'
import { reportWrapped, sharedPath, wrappedApi, wrappedClaim, wrappedPath, wrappedRequest, wrappedSignIn, wrappedSlideValue } from '../services/wrapped'
import type { WrappedCampaign, WrappedMine, WrappedRecap } from '../services/wrapped'
import '../styles/wrapped.css'

function wrappedMessage(error: Error) {
  if (/^[a-z_]+$/.test(error.message)) return accountMessage(error.message)
  if (['Wrapped is unavailable.', 'Edition unavailable.', 'A verified driver claim and eligible recap are required.',
    'Confirm the public visibility setting before unlocking.'].includes(error.message)) return error.message
  return 'GRR Wrapped is temporarily unavailable. Please try again.'
}

function useWrappedData<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; value?: T; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!path) return
    let current = true
    wrappedRequest<T>(path).then((value) => { if (current) setResult({ path, value }) })
      .catch((error: Error) => { if (current) setResult({ path, error: wrappedMessage(error) }) })
    return () => { current = false }
  }, [path, attempt])
  return result?.path === path ? { ...result, retry: () => {
    setResult(undefined)
    setAttempt((count) => count + 1)
  } } : undefined
}

function callToAction(year: number, status: WrappedMine['status'], member: boolean, teaser = false) {
  const path = wrappedPath(year)
  if (status === 'guest') return <a className="button" href={wrappedSignIn(year)}>{teaser ? 'Sign in with Discord' : 'Sign in with Discord to view your Wrapped'}</a>
  if (status === 'claim') return <Link className="button" to={wrappedClaim(year)}>Claim your driver profile{teaser ? '' : ' to view your Wrapped'}</Link>
  if (status === 'pending') return <Link className="button button--secondary" to={wrappedClaim(year)}>Driver verification pending</Link>
  if (teaser) return <Link className="button button--secondary" to={path}>View release details</Link>
  if (status === 'ineligible') return <Link className="button" to={path + '/community'}>View Community Wrapped</Link>
  return member ? <Link className="button" to={path}>{status === 'unlocked' ? 'Revisit' : 'View'} your {year} Wrapped</Link> : null
}

export function WrappedCampaignBanner({ edition, status = 'guest', preview = false, homepage = false }: {
  edition: WrappedCampaign; status?: WrappedMine['status']; preview?: boolean; homepage?: boolean
}) {
  const { year, config, state } = edition
  const teaser = state === 'soon'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!teaser || !config.release) return
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [config.release, teaser])
  const dateParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' })
  const date = new Date(config.release + 'T12:00:00Z')
  const offset = Number.isFinite(date.getTime()) && dateParts.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value.slice(3)
  const release = config.release && offset ? Date.parse(config.release + 'T00:00:00' + offset) : NaN
  const days = Math.ceil((release - now) / 86_400_000)
  return <section className={'wrapped-banner wrapped-theme-' + config.theme + (homepage || preview ? ' wrapped-banner--home' : '')}>
    <div className="wrapped-campaign-content">
      {teaser && <p className="eyebrow">Coming soon{days > 0 ? ' · ' + days + (days === 1 ? ' day' : ' days') + ' to planned release' : ''}</p>}
      <h2>{config.headline || year + ' GRR Wrapped'}</h2>
      <p>{config.description || (teaser ? 'Sign in and verify your driver profile before release.' :
        'See how you raced, where you ranked, and how your results compared with previous years.')}</p>
      {!teaser && !preview && status === 'guest' && <p>Drivers who raced with GRR during the reporting period can unlock a personal recap.</p>}
      {status === 'pending' && !preview && <p>Your recap becomes available once your driver profile is verified.</p>}
      {!preview && <div className="wrapped-controls wrapped-campaign-actions">
        {callToAction(year, status, true, teaser)}
        {!teaser && status !== 'ineligible' && <Link className="button" to={wrappedPath(year) + '/community'}>Community Wrapped</Link>}
      </div>}
    </div>
  </section>
}

export function HomeWrapped({ member }: { member: boolean }) {
  const campaigns = useWrappedData<WrappedCampaign[]>(wrappedApi + '/catalog')
  const edition = campaigns?.value?.find((entry) => entry.banner)
  const path = member && edition ? wrappedApi + '/me/' + edition.year : null
  const mine = useWrappedData<WrappedMine>(path)
  return edition ? <div className="container wrapped-home"><WrappedCampaignBanner edition={edition} homepage
    status={member ? mine?.value?.status ?? 'eligible' : 'guest'} /></div> : null
}

export function MyWrapped() {
  const campaigns = useWrappedData<WrappedCampaign[]>(wrappedApi + '/catalog')
  const mine = useWrappedData<WrappedMine>(wrappedApi + '/me')
  const [updates, setUpdates] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const editions = campaigns?.value?.filter((entry) => entry.state !== 'soon') ?? []
  if (!editions.length) return null
  const active = editions[0]
  const rows = mine?.value?.editions ?? []
  const current = rows.filter((row) => row.year === active.year)
  return <section className="member-panel wrapped-member">
    <p className="eyebrow">Annual recaps</p><h2>{active.year} GRR Wrapped</h2>
    {mine?.value && callToAction(active.year, current.some((row) => row.recap) ? 'unlocked' : current.length ? 'eligible' :
      ['claim','pending'].includes(mine.value.status) ? mine.value.status : 'ineligible', true)}
    {mine?.error && <p role="alert">{mine.error} <button type="button" className="button button--secondary" onClick={mine.retry}>Try again</button></p>}
    <ul>{rows.filter((row) => row.recap || row.year !== active.year).map((row) => <li key={row.year + row.driver}>
      <Link to={wrappedPath(row.year)}>{row.year} Wrapped</Link>
      {row.recap && <> · {row.recap.slides.filter(wrappedSlideValue).slice(0, 2).map((slide) => slide.title + ' ' + wrappedSlideValue(slide)).join(' · ')}
        <div className="wrapped-controls"><Link to={wrappedPath(row.year)}>Share or export</Link>
          <label><input type="checkbox" checked={updates[row.year + row.driver] ?? row.visible} disabled={saving} onChange={(event) => {
            const visible = event.target.checked
            setSaving(true)
            setNotice('')
            void wrappedRequest<WrappedMine>(wrappedApi + '/me/' + row.year, { action: 'visibility', driver: row.driver, visible })
              .then((result) => {
                const current = result.editions.find((value) => value.driver === row.driver)
                if (current) setUpdates((previous) => ({ ...previous, [row.year + row.driver]: current.visible }))
                setNotice('Wrapped visibility updated.')
              }).catch((failure: Error) => setNotice(wrappedMessage(failure))).finally(() => setSaving(false))
          }} /> Public Wrapped</label></div></>}
    </li>)}</ul>
    {(saving || notice) && <p role="status">{saving ? 'Updating visibility…' : notice}</p>}
    <Link to="/wrapped">All editions</Link>
  </section>
}

export function WrappedIndex() {
  const campaigns = useWrappedData<WrappedCampaign[]>(wrappedApi + '/catalog')
  const [featured, ...archive] = campaigns?.value ?? []
  return <section className="container wrapped-page">
    <div className="wrapped-launch">
      <div className="wrapped-launch-content">
        <p className="eyebrow">{featured
          ? <WrappedPeriod config={featured.config} />
          : 'Grassroots Racing'}</p>
        <h1>{featured && <span>{featured.year}</span>} GRR Wrapped</h1>
        {featured ? <>
          <p>{featured.config.description || 'Relive your race results, closest rivalries, and the year in Grassroots Racing.'}</p>
          <div className="wrapped-controls">
            <Link className="button" to={wrappedPath(featured.year)}>
              {featured.state === 'soon' ? 'View release details' : 'View your Wrapped'}
            </Link>
            {featured.state !== 'soon' && <Link className="button" to={wrappedPath(featured.year) + '/community'}>Community Wrapped</Link>}
          </div>
        </> : <p role={campaigns?.error ? 'alert' : 'status'}>
          {campaigns?.error ?? (campaigns ? 'No editions have been released.' : 'Loading editions…')}
        </p>}
        {campaigns?.error && <button className="button button--secondary" onClick={campaigns.retry}>Try again</button>}
      </div>
    </div>
    {archive.length > 0 && <section className="wrapped-archive">
      <h2>Previous editions</h2>
      <ul>{archive.map((edition) => <li key={edition.year}>
        <Link className="button button--secondary" to={wrappedPath(edition.year)}>{edition.year} Wrapped</Link>
      </li>)}</ul>
    </section>}
  </section>
}

export function WrappedPersonal() {
  const { year = '' } = useParams()
  return <PersonalEdition key={year} year={Number(year)} />
}

function WrappedSignIn({ edition }: { edition: WrappedCampaign }) {
  const { year, state, config } = edition
  return <section className={'container wrapped-page wrapped-theme-' + config.theme}>
    <div className="wrapped-launch wrapped-launch--signin">
      <div className="wrapped-launch-content">
        <p className="eyebrow">{year} GRR Wrapped</p>
        <h1>Your year on track</h1>
        <p>{state === 'soon'
          ? 'Sign in with Discord to verify your driver profile before Wrapped is released.'
          : 'Sign in with Discord to access your personal racing recap, from your best finishes to your closest rivalries.'}</p>
        <div className="wrapped-controls">
          <a className="button discord-button" href={wrappedSignIn(year)}>Sign in with Discord</a>
          {state !== 'soon' && <Link className="button button--secondary" to={wrappedPath(year) + '/community'}>Community Wrapped</Link>}
        </div>
        <Link className="wrapped-signin-back" to="/wrapped">Back to Wrapped</Link>
      </div>
    </div>
  </section>
}

function PersonalEdition({ year }: { year: number }) {
  const campaigns = useWrappedData<WrappedCampaign[]>(wrappedApi + '/catalog')
  const edition = campaigns?.value?.find((item) => item.year === year)
  const path = edition ? wrappedApi + '/me/' + year : null
  const loaded = useWrappedData<WrappedMine>(path)
  const [updated, setUpdated] = useState<WrappedMine>()
  const mine = updated ?? loaded?.value
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [driver, setDriver] = useState('')
  const [confirm, setConfirm] = useState(false)
  const row = mine?.editions.find((entry) => entry.driver === driver) ?? mine?.editions[0]
  const viewing = Boolean(row?.recap)
  useEffect(() => {
    if (viewing) reportWrapped(year, 'personal_view', 'personal')
  }, [viewing, year])

  async function update(input: object) {
    if (busy || !path || !row) return
    setBusy(true)
    setError('')
    try { setUpdated(await wrappedRequest<WrappedMine>(path, { driver: row.driver, ...input })) }
    catch (failure) { setError(wrappedMessage(failure as Error)) }
    finally { setBusy(false) }
  }

  if (!edition) return <section className="container wrapped-page"><h1>GRR Wrapped</h1>
    <p role={campaigns?.error ? 'alert' : 'status'}>{campaigns ? campaigns.error ?? 'This edition is unavailable.' : 'Loading edition…'}</p>
    {campaigns?.error && <button className="button button--secondary" onClick={campaigns.retry}>Try again</button>}
    <Link to="/wrapped">Browse editions</Link></section>
  if (mine?.status === 'guest') return <WrappedSignIn edition={edition} />
  if (edition.state === 'soon') return <div className="container wrapped-page"><h1 className="sr-only">{year} GRR Wrapped</h1><WrappedCampaignBanner edition={edition} status={mine?.status} /></div>
  return <div className={'container wrapped-page wrapped-theme-' + edition.config.theme}>
    {mine && mine.editions.length > 1 && <label>Driver recap <select disabled={busy} value={row?.driver} onChange={(event) => {
      setConfirm(false); setError(''); setDriver(event.target.value)
    }}>{mine.editions.map((entry) => <option key={entry.driver} value={entry.driver}>{entry.recap?.name ?? (entry.driver.startsWith('cup:') ? 'Cup Series' : 'GT and IndyCar')}</option>)}</select></label>}
    {row?.recap ? <>
      <WrappedStory key={row.driver} recap={{ ...row.recap, avatar: row.avatar ?? undefined }} target="personal"
        publicLink={row.visible && row.slug ? sharedPath(year, row.slug) : undefined} />
      <div className="wrapped-privacy"><label><input type="checkbox" checked={row.visible} disabled={busy}
        onChange={(event) => void update({ action: 'visibility', visible: event.target.checked })} /> Make this Wrapped public</label>
        <p>Downloaded graphics and previews already cached by other services may remain available.</p></div>
    </> : <>
      <h1>{year} GRR Wrapped</h1><p><WrappedPeriod config={edition.config} /></p>
      {row ? <div className="member-panel"><h2>Unlock your Wrapped</h2>
        <label><input type="checkbox" checked={confirm} disabled={busy} onChange={(event) => setConfirm(event.target.checked)} /> I understand my recap and racing profile picture can be shared publicly when I unlock it.</label>
        <p>You can make it private any time and still revisit and export it.</p>
        <button className="button" disabled={busy || !confirm} onClick={() => void update({ action: 'unlock', confirm })}>{busy ? 'Unlocking…' : 'Unlock my Wrapped'}</button>
      </div> : mine ? <div className="wrapped-controls">{callToAction(year, mine.status, false)}
        {mine.status === 'pending' && <p>Your recap becomes available once your driver profile is verified.</p>}
        {mine.status !== 'ineligible' && <Link to={wrappedPath(year) + '/community'}>View Community Wrapped</Link>}
      </div> : <p role={loaded?.error ? 'alert' : 'status'}>{loaded?.error ?? 'Checking recap availability…'}
        {loaded?.error && <button className="button button--secondary" onClick={loaded.retry}>Try again</button>}</p>}
    </>}
    {row?.recap && (busy || updated) && <p role="status">{busy ? 'Updating visibility…' : row.visible ? 'This Wrapped is public.' : 'This Wrapped is private.'}</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}

export function WrappedPublic({ community = false }: { community?: boolean }) {
  const { year = '', slug = '' } = useParams()
  const target = community ? 'community' : slug
  const path = wrappedApi + '/' + (community ? 'community/' + year : 'driver/' + year + '/' + slug)
  const result = useWrappedData<WrappedRecap>(path)
  const ready = Boolean(result?.value)
  useEffect(() => {
    if (!ready) return
    reportWrapped(Number(year), community ? 'community_view' : 'public_view', target)
    if (!community && new URLSearchParams(location.search).get('from') === 'share') reportWrapped(Number(year), 'shared_entry', target)
  }, [community, ready, target, year])
  return <div className="container wrapped-page">
    {result?.value ? <>
      <WrappedStory key={path} recap={result.value} target={target}
        publicLink={community ? wrappedPath(Number(year)) + '/community' : sharedPath(Number(year), slug)} />
      {Boolean(result.value.history?.length && result.value.history.length > 1) && <label className="wrapped-history">Published editions
        <select value={slug} onChange={(event) => {
          const selected = result.value?.history?.find((row) => row.slug === event.target.value)
          if (selected) location.assign(sharedPath(selected.year, selected.slug))
        }}>{result.value.history?.map((row) => <option key={row.year} value={row.slug}>{row.year}</option>)}</select>
      </label>}
    </> : <><h1>GRR Wrapped</h1><p role={result?.error ? 'alert' : 'status'}>{result?.error ?? 'Loading recap…'}</p>
      <div className="wrapped-controls">
        {result?.error && <button className="button button--secondary" onClick={result.retry}>Try again</button>}
        <Link to="/wrapped">Browse editions</Link>
      </div></>}
  </div>
}


export function DriverWrapped({ identities }: { identities: string[] }) {
  const keys = [...new Set(identities)].filter((id) => /^(cup|ir):[1-9]\d{0,11}$/.test(id)).sort().slice(0, 16)
  const path = keys.length ? wrappedApi + '/profile?' + new URLSearchParams({ drivers: keys.join(',') }) : null
  const result = useWrappedData<{ year: number; slug: string; name: string; slides: WrappedRecap['slides'] }[]>(path)
  const [selected, setSelected] = useState('')
  const [notice, setNotice] = useState('')
  const rows = result?.value ?? []
  const edition = rows.find((row) => row.slug === selected) ?? rows[0]
  if (!edition) return null
  const url = sharedPath(edition.year, edition.slug)
  return <section className="comparison-panel wrapped-member">
    <h2>{edition.year} GRR Wrapped</h2>
    {rows.length > 1 && <label>Edition <select value={edition.slug} onChange={(event) => { setSelected(event.target.value); setNotice('') }}>
      {rows.map((row) => <option value={row.slug} key={row.slug}>{row.year} · {row.name}</option>)}</select></label>}
    <ul className="wrapped-summary">{edition.slides.filter(wrappedSlideValue).map((entry, index) => <li key={index}><strong>{wrappedSlideValue(entry)}</strong>{entry.rows?.[0]?.label ?? entry.title}</li>)}</ul>
    <div className="wrapped-controls"><Link className="button" to={url}>View Wrapped</Link>
      {navigator.clipboard && <button className="button button--secondary" onClick={() => {
        void navigator.clipboard.writeText(new URL(url + '?from=share', location.origin).href).then(() => {
          reportWrapped(edition.year, 'share', edition.slug)
          setNotice('Public link copied.')
        }).catch(() => setNotice('Open Wrapped to select and copy its public link.'))
      }}>Copy public link</button>}<span role="status">{notice}</span></div>
  </section>
}
