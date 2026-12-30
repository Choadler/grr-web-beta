import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PartnerEditor } from '../components/admin/PartnerEditor'
import { managePartners, type ManagedPartner, type PartnerDirectory } from '../services/partners'

export function PartnersAdminPage() {
  const [list, setList] = useState<PartnerDirectory | null>(null)
  const [edit, setEdit] = useState<ManagedPartner | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    managePartners().then(next => { if (active) setList(next) })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load partners.') })
    return () => { active = false }
  }, [reload])

  async function save(form: FormData, confirmation: string) {
    if (busy || !list) return
    setBusy(true)
    setNotice('')
    setError('')
    form.set('revision', String(list.revision))
    try {
      setList(await managePartners(form))
      setEdit(null)
      setNotice(confirmation)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update partners.') }
    finally { setBusy(false) }
  }

  function action(partner: ManagedPartner, kind: 'move' | 'delete' | 'status', position = partner.position) {
    if (kind === 'delete' && !window.confirm('Permanently delete ' + partner.name + ' and its partner tile?')) return
    const form = new FormData()
    form.set('action', kind)
    form.set('id', partner.id)
    form.set('active', String(!partner.active))
    form.set('position', String(position))
    const message = kind === 'delete' ? 'Partner deleted.' : kind === 'move' ? 'Display order updated.' : partner.active ? 'Partner deactivated.' : 'Partner activated.'
    void save(form, message)
  }
  const locked = busy || !!edit
  function openEditor(partner: ManagedPartner) {
    setEdit(partner)
    setError('')
    setNotice('')
  }
  return <section className="admin-dashboard partners-admin">
    <div className="container">
      <header className="admin-page-heading">
        <div>
          <p className="eyebrow">Grassroots Racing Administration</p>
          <h1>Partners</h1>
          <Link to="/partners">View public Partners page ↗</Link>
        </div>
        <Link to="/admin" className="button button--secondary">Dashboard</Link>
      </header>
      {error && <div className="admin-notice admin-notice--error" role="alert">{error}{' '}
        <button className="button button--secondary" type="button" onClick={() => { setEdit(null); setList(null); setError(''); setReload(n => n + 1) }}>Reload list</button>
      </div>}
      <div role="status">{notice && <p className="admin-notice admin-notice--success">{notice}</p>}{busy && !edit && 'Updating partners…'}</div>
      {!list && !error && <p role="status">Loading partners…</p>}
      {list && <>
        {edit ? <PartnerEditor key={edit.id || 'new'} initial={edit} maximum={list.partners.length + (edit.id ? 0 : 1)} busy={busy}
          onClose={() => setEdit(null)} onSave={form => void save(form, 'Partner saved.')} /> :
          <button type="button" className="button" disabled={busy} onClick={() => openEditor({ id: '', name: '', logo: '', description: '', website: '', offer: '', code: '', active: true, position: list.partners.length + 1 })}>Add partner</button>}
        <h2 className="partners-list-heading">Display order</h2>
        {list.partners.length === 0 && <p className="partner-state">No partners have been added.</p>}
        <ol className="partner-manage-list">{list.partners.map((partner, index) => <li key={partner.id}>
          <img src={partner.logo} alt={partner.name + ' logo'} />
          <div className="partner-summary"><strong>{partner.name}</strong><span>Position {partner.position} · {partner.active ? 'Active' : 'Inactive'}</span></div>
          <div className="partner-actions" role="group" aria-label={partner.name + ' actions'}>
            <button type="button" disabled={locked || !index} aria-label={'Move ' + partner.name + ' up'} onClick={() => action(partner, 'move', partner.position - 1)}>↑</button>
            <button type="button" disabled={locked || index === list.partners.length - 1} aria-label={'Move ' + partner.name + ' down'} onClick={() => action(partner, 'move', partner.position + 1)}>↓</button>
            <button type="button" disabled={locked} onClick={() => openEditor(partner)}>Edit</button>
            <button type="button" disabled={locked} onClick={() => action(partner, 'status')}>{partner.active ? 'Deactivate' : 'Activate'}</button>
            <button type="button" className="partner-delete" disabled={locked} onClick={() => action(partner, 'delete')}>Delete</button>
          </div>
        </li>)}</ol>
      </>}
    </div>
  </section>
}
