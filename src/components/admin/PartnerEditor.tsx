import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PartnerTile } from '../PartnerTile'
import { safePartnerWebsite, type ManagedPartner } from '../../services/partners'
import { optimizeLogo } from '../../utils/scheduleLogo'

export function PartnerEditor({ initial, maximum, busy, onSave, onClose }: {
  initial: ManagedPartner
  maximum: number
  busy: boolean
  onSave: (form: FormData) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [image, setImage] = useState<Blob | null>(null)
  const [preview, setPreview] = useState('')
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [imageError, setImageError] = useState('')
  const latestFile = useRef(0)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  useEffect(() => () => { latestFile.current++ }, [])
  async function selectFile(file?: File) {
    const ticket = ++latestFile.current
    setError('')
    setImageError('')
    setImage(null)
    setPreview('')
    setProcessing(!!file)
    if (!file) return
    try {
      const blob = await optimizeLogo(file)
      if (ticket === latestFile.current) {
        setImage(blob)
        setPreview(URL.createObjectURL(blob))
      }
    } catch (cause) {
      if (ticket === latestFile.current) setImageError(cause instanceof Error ? cause.message : 'Choose a valid image.')
    } finally { if (ticket === latestFile.current) setProcessing(false) }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!safePartnerWebsite(draft.website)) { setError('Enter an HTTP or HTTPS website URL without credentials.'); return }
    if (!draft.name.trim() || !draft.description.trim()) { setError('Enter a partner name and description.'); return }
    if (!image && !initial.logo) { setError('Choose a partner logo.'); return }
    const form = new FormData(event.currentTarget)
    form.set('action', 'save')
    form.set('id', initial.id)
    form.set('active', String(draft.active))
    if (image) form.set('logo', image, 'logo.webp')
    onSave(form)
  }
  function field(key: 'name' | 'description' | 'website' | 'offer' | 'code') {
    return { name: key, value: draft[key], onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft({ ...draft, [key]: event.target.value })
    } }
  }
  return <section className="partner-editor" aria-label={initial.id ? 'Edit partner' : 'Add partner'}>
    <form onSubmit={submit} className="admin-card partner-form">
      <h2>{initial.id ? 'Edit partner' : 'Add partner'}</h2>
      <fieldset disabled={busy}>
        <label>Partner name<input {...field('name')} required maxLength={100} autoFocus /></label>
        <label>Partner logo<input type="file" accept="image/png,image/jpeg,image/webp" required={!initial.logo}
          onChange={event => void selectFile(event.target.files?.[0])} /><small>PNG, JPEG, or WebP. Up to 8 MB and 4096 pixels per side.</small></label>
        <label>Description<textarea {...field('description')} rows={3} required maxLength={1200} /></label>
        <label>Website URL<input {...field('website')} type="url" required maxLength={2048} placeholder="https://" /></label>
        <label>Promotional offer (optional)<input {...field('offer')} maxLength={240} /></label>
        <label>Discount code (optional)<input {...field('code')} maxLength={80} /></label>
        <div className="partner-form-pair">
          <label>Display order<input name="position" type="number" min="1" max={maximum} required value={draft.position || ''}
            onChange={event => setDraft({ ...draft, position: Number(event.target.value) })} /></label>
          <label>Status<select value={String(draft.active)} onChange={event => setDraft({ ...draft, active: event.target.value === 'true' })}>
            <option value="true">Active</option><option value="false">Inactive</option></select></label>
        </div>
        {processing && <p role="status">Preparing logo…</p>}
        {(imageError || error) && <p role="alert" className="admin-notice admin-notice--error">{imageError || error}</p>}
        <div className="partner-actions">
          <button className="button" type="submit" disabled={processing || !!imageError}>{busy ? 'Saving…' : 'Save partner'}</button>
          <button className="button button--secondary" type="button" onClick={onClose}>Cancel</button>
        </div>
      </fieldset>
    </form>
    <div className="partner-preview"><h2>Tile preview</h2><PartnerTile key={draft.code} partner={{ ...draft, logo: preview || initial.logo }} /></div>
  </section>
}
