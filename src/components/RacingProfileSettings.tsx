import { useEffect, useState, type FormEvent } from 'react'
import { hometownLabel, racingCountries } from '../services/driverLocation'
import { accountMessage, accountRequest, type Hometown, type RacingProfile } from '../services/memberAccount'
import { DriverLocation } from './DriverLocation'

const emptyProfile: RacingProfile = { hometown: null, countryCode: null, showHometown: false, showFlag: false }

export function RacingProfileSettings({ profile = emptyProfile }: { profile?: RacingProfile }) {
  const [draft, setDraft] = useState(profile)
  const [saved, setSaved] = useState(profile)
  const [name, setName] = useState('')
  const [searchCountry, setSearchCountry] = useState('')
  const [places, setPlaces] = useState<Hometown[]>()
  const [pending, setPending] = useState<'search' | 'save'>()
  const [searchError, setSearchError] = useState('')
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>()
  const changed = draft.hometown?.id !== saved.hometown?.id || draft.countryCode !== saved.countryCode ||
    draft.showHometown !== saved.showHometown || draft.showFlag !== saved.showFlag

  useEffect(() => {
    if (!changed) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  function edit(next: RacingProfile) {
    setFeedback(undefined)
    setDraft(next)
  }

  async function search(event: FormEvent) {
    event.preventDefault()
    if (pending || name.trim().length < 2) return
    setPending('search')
    setSearchError('')
    setPlaces(undefined)
    try {
      const result = await accountRequest<{ places: Hometown[] }>('/api/account/hometowns', { name, countryCode: searchCountry })
      setPlaces(result.places)
    } catch (error) {
      setSearchError(accountMessage((error as Error).message))
    } finally { setPending(undefined) }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (pending || !changed) return
    setPending('save')
    setFeedback(undefined)
    try {
      const result = await accountRequest<{ racingProfile: RacingProfile }>('/api/account/racing-profile', {
        hometownId: draft.hometown?.id ?? null, countryCode: draft.countryCode,
        showHometown: draft.showHometown, showFlag: draft.showFlag,
      })
      setDraft(result.racingProfile)
      setSaved(result.racingProfile)
      setFeedback({ message: 'Racing profile saved.' })
    } catch (error) {
      setFeedback({ message: accountMessage((error as Error).message), error: true })
    } finally { setPending(undefined) }
  }

  return <section className="member-panel racing-profile-settings" aria-labelledby="racing-profile-title">
    <h2 id="racing-profile-title">Racing Profile</h2>
    <div className="racing-profile-fields">
      <div className="racing-profile-field">
        <h3>Hometown</h3>
        <p>Enter at least two characters, then select your city or town and region.</p>
        <form onSubmit={(event) => void search(event)} className="racing-profile-search">
          <label>City or town<input required minLength={2} maxLength={100} value={name} disabled={Boolean(pending)}
            onChange={(event) => { setName(event.target.value); setPlaces(undefined); setSearchError('') }} /></label>
          <label>Hometown country<select value={searchCountry} disabled={Boolean(pending)}
            onChange={(event) => { setSearchCountry(event.target.value); setPlaces(undefined); setSearchError('') }}>
            <option value="">All countries</option>
            {racingCountries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select></label>
          <button type="submit" className="button button--secondary" disabled={Boolean(pending) || name.trim().length < 2}>
            {pending === 'search' ? 'Searching…' : 'Find Hometown'}
          </button>
        </form>
        {searchError && <p role="alert">{searchError}</p>}
        {places && (places.length > 0 ? <fieldset className="racing-profile-results" disabled={Boolean(pending)}>
          <legend>Matching places</legend>
          {places.map((place) => <label key={place.id}>
            <input type="radio" name="hometown" checked={draft.hometown?.id === place.id}
              onChange={() => edit({ ...draft, hometown: place })} />
            {hometownLabel(place)}
          </label>)}
        </fieldset> : <p role="status">No matching places. Try a different spelling or country.</p>)}
        {draft.hometown && <div className="racing-profile-selection">
          <span><strong>Selected</strong> {hometownLabel(draft.hometown)}</span>
          <button type="button" className="button button--secondary" disabled={Boolean(pending)}
            onClick={() => edit({ ...draft, hometown: null, showHometown: false })}>Remove hometown</button>
        </div>}
        <p className="racing-profile-credit">Place data by <a href="https://www.geonames.org/">GeoNames</a>.</p>
      </div>
      <form className="racing-profile-field" onSubmit={(event) => void save(event)}>
        <h3>Racing Flag</h3>
        <label>Country you race under<select value={draft.countryCode ?? ''} disabled={Boolean(pending)}
          onChange={(event) => edit({
            ...draft, countryCode: event.target.value || null, showFlag: Boolean(event.target.value && draft.showFlag),
          })}>
          <option value="">No flag selected</option>
          {racingCountries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select></label>
        <DriverLocation profile={{ hometown: null, countryCode: draft.countryCode }} />
        <fieldset className="racing-profile-visibility" disabled={Boolean(pending)}>
          <legend>Show on my public driver profile</legend>
          <label><input type="checkbox" checked={draft.showHometown} disabled={!draft.hometown}
            onChange={(event) => edit({ ...draft, showHometown: event.target.checked })} /> Hometown</label>
          <label><input type="checkbox" checked={draft.showFlag} disabled={!draft.countryCode}
            onChange={(event) => edit({ ...draft, showFlag: event.target.checked })} /> Racing flag</label>
        </fieldset>
        {changed && !feedback && <p role="status">{pending === 'save' ? 'Saving your racing profile…' : 'You have unsaved changes.'}</p>}
        <div className="member-actions">
          <button type="submit" className="button" disabled={!changed || Boolean(pending)}>
            {pending === 'save' ? 'Saving…' : 'Save Racing Profile'}
          </button>
          {changed && <button type="button" className="button button--secondary" disabled={Boolean(pending)}
            onClick={() => edit(saved)}>Undo changes</button>}
        </div>
        {feedback && <p className="member-message" role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
      </form>
    </div>
  </section>
}
