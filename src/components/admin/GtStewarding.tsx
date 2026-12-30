import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  decisionLabels,
  type ClassificationRow,
  type Decision,
  type DecisionDocument,
  type DecisionFields,
  type Impact,
  type PrivateInfo,
  type RaceReview,
  type RaceSummary,
  type StewardSettings,
} from '../../types/gtStewarding'
import { docHref, stewardRequest } from '../../services/gtStewarding'
import { GtDecisionTile } from '../league/GtDecisionTile'
import { StewardDocument } from '../league/StewardDocument'
const api = '/admin/api/gt/stewarding'
type Preview = {
  document: DecisionDocument
  impact: Impact
  token: string
  duplicateIncident: boolean
}
type Overview = { races: RaceSummary[]; settings: StewardSettings }
const emptyPrivate: PrivateInfo = { notes: '', replay: '', video: '', appeal: '' }
const today = () => new Date().toISOString().slice(0, 16) + 'Z'
function Classification({
  original,
  current,
  proposed = current,
}: {
  original: ClassificationRow[]
  current: ClassificationRow[]
  proposed?: ClassificationRow[]
}) {
  const byKey = (rows: ClassificationRow[]) => new Map(rows.map((r) => [r.key, r]))
  const baseline = byKey(original),
    before = byKey(current)
  return (
    <div className="admin-table-wrap" role="region" aria-label="Classification changes" tabIndex={0}>
      <table className="admin-table">
        <thead>
          <tr>
            {[
              'Driver',
              'Class',
              'Original → current → proposed overall',
              'Class position',
              'Time penalty (s)',
              'Race points incl. bonuses',
              'Championship deduction',
              'Net points',
            ].map((v) => (
              <th scope="col" key={v}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {proposed.map((row) => {
            const a = baseline.get(row.key) ?? row,
              b = before.get(row.key)!
            return (
              <tr key={row.key}>
                <td>{row.driver}</td>
                <td>{row.classLabel ?? row.classKey}</td>
                <td>
                  {[a.overallPosition, b.overallPosition, row.overallPosition]
                    .map((v) => v ?? 'DSQ')
                    .join(' → ')}
                </td>
                <td>
                  {[a.classPosition, b.classPosition, row.classPosition]
                    .map((v) => v ?? 'DSQ')
                    .join(' → ')}
                </td>
                <td>
                  {b.timeSeconds ?? 0} → {row.timeSeconds ?? 0}
                </td>
                <td>{[a, b, row].map((r) => r.racePoints + r.bonus).join(' → ')}</td>
                <td>
                  {b.deduction ?? 0} → {row.deduction ?? 0}
                </td>
                <td>{[a.total, b.total, row.total].join(' → ')}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function Settings({ settings: s, refresh }: { settings: StewardSettings; refresh: () => void }) {
  const [roster, setRoster] = useState(s.roster),
    [sponsor, setSponsor] = useState(s.sponsor),
    [announcements, setAnnouncements] = useState(s.announcements),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <details className="admin-card">
      <summary>Steward roster and announcements</summary>
      <div className="steward-form">
        <label>
          Document sponsor (optional)
          <input value={sponsor} onChange={(e) => setSponsor(e.target.value)} />
        </label>
      </div>
      {roster.map((r, i) => (
        <div className="steward-actions" key={i}>
          <label>
            Steward name
            <input
              value={r.name}
              onChange={(e) =>
                setRoster(roster.map((v, j) => (j === i ? { ...v, name: e.target.value } : v)))
              }
            />
          </label>
          <label>
            Column
            <select
              value={r.column}
              onChange={(e) =>
                setRoster(
                  roster.map((v, j) => (j === i ? { ...v, column: Number(e.target.value) } : v)),
                )
              }
            >
              <option value="1">Left</option>
              <option value="2">Right</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={r.active}
              onChange={(e) =>
                setRoster(roster.map((v, j) => (j === i ? { ...v, active: e.target.checked } : v)))
              }
            />{' '}
            Active
          </label>
          <button
            disabled={!i}
            onClick={() => {
              const list = [...roster]
              ;[list[i], list[i - 1]] = [list[i - 1], list[i]]
              setRoster(list)
            }}
          >
            Move up
          </button>
          <button onClick={() => setRoster(roster.filter((_, j) => i !== j))}>Remove</button>
        </div>
      ))}
      <button onClick={() => setRoster([...roster, { name: '', column: 1, active: true }])}>
        Add steward
      </button>
      <fieldset>
        <legend>Discord announcements</legend>
        {Object.entries({
          publish: 'Decision submitted',
          amend: 'Decision amended',
          rescind: 'Decision rescinded',
          official: 'Classification finalized',
          reopen: 'Classification reopened',
        }).map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={!!announcements[key]}
              onChange={(e) => setAnnouncements({ ...announcements, [key]: e.target.checked })}
            />{' '}
            {label}{' '}
          </label>
        ))}
      </fieldset>
      <button
        className="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await stewardRequest(api, {
              action: 'settings',
              roster,
              sponsor,
              announcements,
              version: s.version,
              requestId: crypto.randomUUID(),
            })
            refresh()
            setMsg('Settings saved.')
          } catch (e) {
            setMsg((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        Save settings
      </button>
      <span role="status">{msg}</span>
    </details>
  )
}

function ScoringImpact({ race, impact }: { race: RaceReview; impact: Impact }) {
  return (
    <>
      {' '}
      <h3>Projected race classification</h3>
      <Classification
        original={race.imported}
        current={impact.current}
        proposed={impact.proposed}
      />
      <h3>Championship impact</h3>
      {impact.championshipChange && (
        <p role="alert">This changes a completed championship winner in {race.event.seasonName}.</p>
      )}
      {impact.changes.length ? (
        <ul>
          {impact.changes.map((c) => (
            <li key={c.type + c.group + c.name}>
              {c.name} · {c.group} · P{c.from?.rank} → P{c.to.rank} · {c.from?.points} →{' '}
              {c.to.points} pts · Wins {c.from?.wins} → {c.to.wins} · Podiums {c.from?.podiums} →{' '}
              {c.to.podiums}
              {c.to.drops && ' · Drops ' + c.from?.drops + ' → ' + c.to.drops}
            </li>
          ))}
        </ul>
      ) : (
        <p>No championship changes.</p>
      )}
    </>
  )
}

type BatchPreview = {
  tickets: { id: string; document: DecisionDocument }[]
  overlaps: string[]
  impact: Impact
  token: string
}

function BatchDrafts({
  race,
  refresh,
  busy,
  setBusy,
}: {
  race: RaceReview
  refresh: (message?: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
}) {
  const [preview, setPreview] = useState<BatchPreview>()
  const [requestId, setRequestId] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [error, setError] = useState('')
  const feedback = useRef<HTMLDivElement>(null)
  const count = race.decisions.filter((d) => d.status === 'draft').length
  useEffect(() => {
    if (preview || error) {
      feedback.current?.focus({ preventScroll: true })
      feedback.current?.scrollIntoView({ block: 'start' })
    }
  }, [preview, error])
  async function submit(commit: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const key = commit ? requestId : crypto.randomUUID()
      const body = {
        action: 'publishAll',
        eventId: race.event.id,
        version: race.event.version,
        requestId: key,
      }
      if (commit) {
        await stewardRequest(api, {
          ...body,
          token: preview?.token,
          confirmAdditional: acknowledged,
        })
        refresh(count === 1 ? 'Published 1 decision.' : 'Published all ' + count + ' decisions.')
      } else {
        setRequestId(key)
        setAcknowledged(false)
        setPreview(await stewardRequest<BatchPreview>(api, { ...body, preview: true }))
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!count || race.event.official) return null
  return (
    <div className="steward-batch">
      {!preview && (
        <button
          className="button button--compact"
          disabled={busy}
          onClick={() => void submit(false)}
        >
          {busy ? 'Preparing drafts…' : 'Submit all drafts (' + count + ')'}
        </button>
      )}
      {(preview || error) && (
        <div ref={feedback} tabIndex={-1} className="steward-editor-feedback">
          {error && <p role="alert">{error}</p>}
          {preview && (
            <fieldset disabled={busy}>
              <legend>Review all drafts</legend>
              {preview.tickets.map(({ id, document }) => (
                <details key={id}>
                  <summary>
                    Ticket {document.ticket} · {document.driver} · {decisionLabels[document.kind]}
                  </summary>
                  <StewardDocument document={document} status="Draft preview" />
                </details>
              ))}
              <ScoringImpact race={race} impact={preview.impact} />
              {preview.overlaps.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                  />
                  I reviewed overlapping tickets ({preview.overlaps.join(', ')}) and confirm the
                  additional sanctions.
                </label>
              )}
              <div className="steward-actions">
                <button
                  className="button"
                  disabled={!!preview.overlaps.length && !acknowledged}
                  onClick={() => void submit(true)}
                >
                  Publish {preview.tickets.length}{' '}
                  {preview.tickets.length === 1 ? 'decision' : 'decisions'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreview(undefined)
                    setError('')
                  }}
                >
                  Cancel
                </button>
              </div>
            </fieldset>
          )}
        </div>
      )}
    </div>
  )
}

function Review({
  race,
  refresh,
  notice,
}: {
  race: RaceReview
  refresh: (message?: string) => void
  notice: string
}) {
  const [edit, setEdit] = useState<Decision>(),
    [id, setId] = useState(() => crypto.randomUUID() as string),
    [mode, setMode] = useState('publish'),
    [open, setOpen] = useState(false)
  const initial = (): DecisionFields => ({
    driverKey: '',
    kind: 'warning',
    amount: 0,
    from: 'The Stewards',
    to: '',
    ticket: '',
    issuedAt: today(),
    incidentTime: '',
    session: 'Race',
    fact: '',
    reason: '',
    infringement: '',
    rule: '',
    details: '',
    stewards: race.settings.roster.filter((r) => r.active).map((r) => r.name),
  })
  const [fields, setFields] = useState(initial),
    [priv, setPriv] = useState(emptyPrivate),
    [reason, setReason] = useState(''),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [preview, setPreview] = useState<Preview>(),
    [previewPending, setPreviewPending] = useState(false),
    [editorError, setEditorError] = useState(''),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false),
    [auditRows, setAuditRows] = useState(race.audit)
  const feedbackRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (preview || editorError) {
      feedbackRef.current?.focus({ preventScroll: true })
      feedbackRef.current?.scrollIntoView({ block: 'start' })
    }
  }, [preview, editorError])
  const change = <K extends keyof DecisionFields>(k: K, v: DecisionFields[K]) => {
    setEditorError('')
    setFields({ ...fields, [k]: v })
    setPreview(undefined)
  }
  const start = (d?: Decision, action = 'publish') => {
    setEdit(d)
    setId(d?.id ?? crypto.randomUUID())
    setMode(action)
    setOpen(true)
    setEditorError('')
    setSearch('')
    setReason('')
    setMsg('')
    setPreview(undefined)
    setFields(d ? { ...d.document, stewards: d.document.stewards.map((s) => s.name) } : initial())
    setPriv(d?.privateInfo ?? emptyPrivate)
  }
  const act = async (action: string, extras: Record<string, unknown> = {}) => {
    if (busy) return
    setBusy(true)
    setMsg('')
    setEditorError('')
    setPreviewPending(Boolean(extras.preview))
    if (extras.preview) setPreview(undefined)
    try {
      const body = {
        action,
        id: ['official', 'reopen', 'retry'].includes(action) ? undefined : id,
        requestId: crypto.randomUUID(),
        eventId: race.event.id,
        version: race.event.version,
        fields,
        privateInfo: priv,
        changeReason: reason,
        ...extras,
      }
      if (extras.preview) {
        const result = await stewardRequest<Preview>(api, body)
        setPreview(result)
      } else {
        await stewardRequest(api, body)
        setOpen(false)
        refresh()
        setMsg('Saved.')
      }
    } catch (e) {
      if (['draft', 'publish', 'amend', 'rescind', 'discard'].includes(action))
        setEditorError((e as Error).message)
      else setMsg((e as Error).message)
      setPreview(undefined)
    } finally {
      setPreviewPending(false)
      setBusy(false)
    }
  }
  const evidence = async (url: string, file?: File) => {
    setBusy(true)
    try {
      const res = await fetch('/admin/api/gt/evidence?' + url, {
        method: 'POST',
        ...(file ? { body: file, headers: { 'Content-Type': file.type } } : {}),
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error)
      refresh()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const participant = race.original.find((r) => r.key === fields.driverKey)
  const text = (
    k:
      | 'from'
      | 'to'
      | 'ticket'
      | 'incidentTime'
      | 'fact'
      | 'reason'
      | 'infringement'
      | 'rule'
      | 'details',
    label: string,
    large = false,
  ) => (
    <label key={k}>
      {label}
      {large ? (
        <textarea rows={3} value={fields[k]} onChange={(e) => change(k, e.target.value)} />
      ) : (
        <input
          value={fields[k]}
          readOnly={k === 'ticket' && !!edit && edit.status !== 'draft'}
          onChange={(e) => change(k, e.target.value)}
        />
      )}
    </label>
  )
  return (
    <section className="admin-card steward-section">
      <h2>
        Round {race.event.round} · {race.event.track}
      </h2>
      <p>
        <strong>{race.event.official ? 'Official results' : 'Unofficial results'}</strong> ·{' '}
        {race.event.raceDate} · {race.event.seasonName}
      </p>
      <div className="steward-actions">
        <button className="button" disabled={busy || !!race.event.official} onClick={() => start()}>
          Issue decision
        </button>
        {race.event.official ? (
          <button
            disabled={busy}
            onClick={() => {
              const why = prompt('Reason for reopening this classification')
              if (why?.trim()) void act('reopen', { changeReason: why })
            }}
          >
            Reopen classification
          </button>
        ) : (
          <button
            disabled={busy || race.decisions.some((d) => d.status === 'draft')}
            onClick={() => {
              const pending = race.appeals.filter((a) => a.status === 'pending').length
              if (
                confirm(
                  'Finalize this classification with ' +
                    race.decisions.length +
                    ' decisions and ' +
                    pending +
                    ' pending appeals?',
                )
              )
                void act('official', { confirm: true, ackAppeals: true })
            }}
          >
            Mark race as official
          </button>
        )}
      </div>
      <p role="status">{msg || notice}</p>
      <details>
        <summary>Original and adjusted classification</summary>
        <Classification original={race.imported} current={race.current} />
      </details>
      <h3>Race decisions</h3>
      {!open && <BatchDrafts race={race} refresh={refresh} busy={busy} setBusy={setBusy} />}
      <label>
        Filter by driver, class, ticket, type or status
        <input value={filter} onChange={(e) => setFilter(e.target.value)} />
      </label>
      <ul className="gt-tickets">
        {race.decisions
          .filter((d) =>
            [
              d.document.ticket,
              d.document.driver,
              d.document.classLabel,
              decisionLabels[d.document.kind],
              d.status,
            ]
              .join(' ')
              .toLowerCase()
              .includes(filter.toLowerCase()),
          )
          .map((d) => (
            <GtDecisionTile key={d.id} document={d.document} status={d.status}>
              <div className="steward-actions">
                {d.status !== 'draft' && <Link to={docHref(d.id)}>Published document</Link>}
                {!race.event.official && d.status !== 'rescinded' && (
                  <button
                    disabled={busy}
                    onClick={() => start(d, d.status === 'draft' ? 'publish' : 'amend')}
                  >
                    {d.status === 'draft' ? 'Edit draft' : 'Amend'}
                  </button>
                )}
                {!race.event.official && ['published', 'amended'].includes(d.status) && (
                  <button disabled={busy} onClick={() => start(d, 'rescind')}>
                    Rescind
                  </button>
                )}
              </div>
            </GtDecisionTile>
          ))}
      </ul>
      {open && (
        <fieldset className="steward-editor" disabled={busy}>
          <legend>
            {mode === 'amend'
              ? 'Amend decision'
              : mode === 'rescind'
                ? 'Rescind decision'
                : 'Stewarding decision'}
          </legend>
          {mode !== 'rescind' && (
            <>
              <h3>Document and competitor</h3>
              <div className="steward-form">
                <label>
                  Find participant
                  <input value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
                <label>
                  Race participant
                  <select
                    value={fields.driverKey}
                    disabled={!!edit && edit.status !== 'draft'}
                    onChange={(e) => {
                      const r = race.original.find((v) => v.key === e.target.value)
                      setFields({ ...fields, driverKey: e.target.value, to: r?.driver ?? '' })
                      setPreview(undefined)
                    }}
                  >
                    <option value="">Select driver</option>
                    {race.original
                      .filter(
                        (r) =>
                          r.key === fields.driverKey ||
                          [r.driver, r.carNumber, r.team, r.classKey]
                            .join(' ')
                            .toLowerCase()
                            .includes(search.toLowerCase()),
                      )
                      .map((r) => (
                        <option key={r.id} value={r.key}>
                          {r.driver} · {r.classLabel}
                        </option>
                      ))}
                  </select>
                </label>
                {text('ticket', 'Ticket #')}
                {text('from', 'From')}
                {text('to', 'To')}
                <label>
                  Issued (UTC)
                  <input
                    type="datetime-local"
                    value={fields.issuedAt.slice(0, 16)}
                    onChange={(e) => change('issuedAt', e.target.value + 'Z')}
                  />
                </label>
              </div>
              {participant && (
                <p>
                  {[
                    participant.carNumber && '#' + participant.carNumber,
                    participant.team,
                    participant.classLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              <h3>Incident and decision</h3>
              <div className="steward-form">
                <label>
                  Session
                  <select
                    value={fields.session}
                    onChange={(e) => change('session', e.target.value)}
                  >
                    {['Race', 'Qualifying', 'Practice', 'Other'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                {text('incidentTime', 'Time of incident (session clock)')}
                {text('fact', 'Fact', true)}
                {text('infringement', 'Infringement', true)}
                {text('rule', 'Sporting code reference (optional)')}
                <label>
                  Decision
                  <select
                    aria-label="Decision type"
                    value={fields.kind}
                    onChange={(e) => change('kind', e.target.value as DecisionFields['kind'])}
                  >
                    {Object.entries(decisionLabels).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {['points', 'time'].includes(fields.kind) && (
                  <label>
                    {fields.kind === 'time' ? 'Additional seconds' : 'Championship points'}
                    <input
                      type="number"
                      min={fields.kind === 'time' ? 0.0001 : 1}
                      step={fields.kind === 'time' ? 0.0001 : 1}
                      value={fields.amount || ''}
                      onChange={(e) => change('amount', Number(e.target.value))}
                    />
                  </label>
                )}
                {fields.kind === 'time' && (
                  <div className="steward-actions">
                    {[5, 10, 15, 30, 60].map((n) => (
                      <button key={n} onClick={() => change('amount', n)}>
                        +{n}s
                      </button>
                    ))}
                  </div>
                )}
                {['served', 'other'].includes(fields.kind) &&
                  text('details', 'Written decision', true)}
                {text('reason', 'Reason', true)}
              </div>
              <fieldset>
                <legend>Participating stewards</legend>
                {[
                  ...new Set([
                    ...race.settings.roster.filter((r) => r.active).map((s) => s.name),
                    ...(edit?.document.stewards.map((s) => s.name) ?? []),
                  ]),
                ].map((s) => (
                  <label key={s}>
                    <input
                      type="checkbox"
                      checked={fields.stewards.includes(s)}
                      onChange={(e) =>
                        change(
                          'stewards',
                          e.target.checked
                            ? [...fields.stewards, s]
                            : fields.stewards.filter((v) => v !== s),
                        )
                      }
                    />{' '}
                    {s}{' '}
                  </label>
                ))}
              </fieldset>
              <details>
                <summary>Private notes and references</summary>
                <div className="steward-form">
                  {Object.entries({
                    notes: 'Private steward notes',
                    replay: 'Replay and timestamp',
                    video: 'Video link (HTTPS)',
                    appeal: 'Protest or appeal reference',
                  }).map(([k, l]) => (
                    <label key={k}>
                      {l}
                      <textarea
                        value={priv[k as keyof PrivateInfo]}
                        onChange={(e) => setPriv({ ...priv, [k]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              </details>
            </>
          )}
          {mode !== 'publish' && (
            <label>
              Reason for {mode === 'amend' ? 'amendment' : 'rescission'}
              <textarea
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value)
                  setPreview(undefined)
                }}
              />
            </label>
          )}
          <div className="steward-actions">
            {mode === 'publish' && <button onClick={() => void act('draft')}>Save draft</button>}
            <button onClick={() => void act(mode, { preview: true })}>
              {previewPending ? 'Preparing preview…' : 'Preview decision and impact'}
            </button>
            {edit?.status === 'draft' && (
              <button
                onClick={() => {
                  if (confirm('Discard this draft?')) void act('discard')
                }}
              >
                Discard draft
              </button>
            )}
            <button onClick={() => setOpen(false)}>Close</button>
          </div>
          {(editorError || preview) && (
            <div className="steward-editor-feedback" ref={feedbackRef} tabIndex={-1}>
              {editorError ? <p role="alert">{editorError}</p> : <h3>Decision preview</h3>}
            </div>
          )}
          {preview && (
            <>
              <StewardDocument document={preview.document} status={'Preview · ' + mode} />
              {preview.duplicateIncident && (
                <p role="alert">Another ticket refers to this driver, session and incident time.</p>
              )}
              <ScoringImpact race={race} impact={preview.impact} />
              <button
                className="button"
                onClick={() => {
                  const duplicate =
                    preview.duplicateIncident &&
                    mode !== 'rescind' &&
                    ['time', 'dsq', 'points'].includes(fields.kind)
                  if (
                    !duplicate ||
                    confirm(
                      'A ticket already covers this incident. Confirm this is an additional sanction after checking the existing ticket and the imported result.',
                    )
                  )
                    void act(mode, { token: preview.token, confirmAdditional: duplicate })
                }}
              >
                {mode === 'publish'
                  ? 'Submit decision'
                  : mode === 'amend'
                    ? 'Submit amendment'
                    : 'Confirm rescission'}
              </button>
            </>
          )}
        </fieldset>
      )}
      {race.decisions.length > 0 && (
        <details>
          <summary>Evidence attachments</summary>
          {race.decisions.map((d) => (
            <div key={d.id}>
              <h4>Ticket {d.document.ticket}</h4>
              <label>
                Private screenshot (PNG/JPEG, 5 MiB)
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f)
                      void evidence(
                        new URLSearchParams({ decision: d.id, name: f.name }).toString(),
                        f,
                      )
                  }}
                />
              </label>
              {race.evidence
                .filter((f) => f.decision_id === d.id)
                .map((f) => (
                  <div className="steward-actions" key={f.id}>
                    <a href={'/admin/api/gt/evidence?id=' + f.id}>{f.filename}</a>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!f.public}
                        disabled={busy}
                        onChange={(e) =>
                          void evidence(
                            'decision=' +
                              d.id +
                              '&id=' +
                              f.id +
                              '&public=' +
                              (e.target.checked ? '1' : '0'),
                          )
                        }
                      />{' '}
                      Public with decision
                    </label>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm('Remove this attachment?'))
                          void evidence('decision=' + d.id + '&id=' + f.id + '&remove=1')
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
            </div>
          ))}
        </details>
      )}
      {race.appeals.length > 0 && (
        <details open>
          <summary>Appeals</summary>
          {race.appeals.map((a) => (
            <div key={a.id}>
              Ticket {race.decisions.find((d) => d.id === a.decision_id)?.document.ticket} ·{' '}
              {a.status} · {a.statement} {a.outcome}
              {a.status === 'pending' && (
                <button
                  onClick={() => {
                    const why = prompt(
                      'Record the appeal outcome. Use Amend or Rescind to change the decision.',
                    )
                    if (why)
                      void act('resolveAppeal', {
                        id: a.decision_id,
                        appealId: a.id,
                        changeReason: why,
                      })
                  }}
                >
                  Resolve appeal
                </button>
              )}
            </div>
          ))}
        </details>
      )}
      <details>
        <summary>Administrative audit history</summary>
        <ul>
          {auditRows.map((a) => (
            <li key={a.id}>
              {a.created_at} · {a.actor} · {a.action} {a.reason}
              <details>
                <summary>Record</summary>
                <pre>{JSON.stringify(JSON.parse(a.details), null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
        {auditRows.length >= 51 && (
          <button
            onClick={async () => {
              try {
                const next = await stewardRequest<RaceReview>(
                  api + '?event=' + race.event.id + '&before=' + auditRows.at(-1)?.id,
                )
                setAuditRows([...auditRows, ...next.audit])
              } catch (e) {
                setMsg((e as Error).message)
              }
            }}
          >
            Earlier activity
          </button>
        )}
      </details>
      {race.deliveries.length > 0 && (
        <details>
          <summary>Discord delivery history</summary>
          {race.deliveries.map((d) => (
            <p key={d.id}>
              {d.status} {d.error}{' '}
              {['pending', 'failed'].includes(d.status) && (
                <button onClick={() => void act('retry', { deliveryId: d.id })}>Retry</button>
              )}
              {['uncertain', 'sending'].includes(d.status) && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        'Check the Discord channel first. Retry only if the message is missing. In-flight deliveries become eligible after ten minutes.',
                      )
                    )
                      void act('retry', { deliveryId: d.id, checkedChannel: true })
                  }}
                >
                  Confirm missing and retry
                </button>
              )}
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
function SeasonDecisions({
  seasonId,
  races,
  select,
}: {
  seasonId: string
  races: RaceSummary[]
  select: (id: string) => void
}) {
  type Entry = {
    id: string
    status: string
    ticket: string
    eventId: string
    round: number
    track: string
    kind: DecisionFields['kind']
    driver: string
  }
  const [opened, setOpened] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [page, setPage] = useState(0),
    [list, setList] = useState<{ rows: Entry[]; more: boolean }>(),
    [error, setError] = useState('')
  const query = new URLSearchParams({
    ...filters,
    season: seasonId,
    archive: '1',
    page: String(page),
  }).toString()

  useEffect(() => {
    if (!opened) return
    const c = new AbortController()
    const timer = window.setTimeout(() => {
      stewardRequest<NonNullable<typeof list>>(api + '?' + query, undefined, c.signal)
        .then((v) => {
          if (c.signal.aborted) return
          if (!v.rows.length && page > 0) setPage(0)
          else setList(v)
        })
        .catch((e) => {
          if (!c.signal.aborted) setError(e.message)
        })
    }, 250)
    return () => { window.clearTimeout(timer); c.abort() }
  }, [query, opened, page, attempt])
  const goToPage = (value: number) => {
    setList(undefined)
    setError('')
    setPage(value)
  }
  const update = (key: string, value: string) => {
    setFilters({ ...filters, [key]: value })
    goToPage(0)
  }
  return (
    <details className="admin-card" onToggle={event => { if (event.currentTarget.open) setOpened(true) }}>
      <summary>Season decisions and drafts</summary>
      <div className="steward-form">
        {['ticket', 'driver', 'class'].map((k) => (
          <label key={k}>
            {k}
            <input value={filters[k] ?? ''} onChange={(e) => update(k, e.target.value)} />
          </label>
        ))}
        <label>
          Race
          <select value={filters.race ?? ''} onChange={(e) => update('race', e.target.value)}>
            <option value="">All races</option>
            {races.map((r) => (
              <option value={r.id} key={r.id}>
                R{r.round} · {r.track}
              </option>
            ))}
          </select>
        </label>
        <label>
          Decision
          <select value={filters.kind ?? ''} onChange={(e) => update('kind', e.target.value)}>
            <option value="">All types</option>
            {Object.entries(decisionLabels).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Publication
          <select value={filters.status ?? ''} onChange={(e) => update('status', e.target.value)}>
            <option value="">All statuses</option>
            {['draft', 'published', 'amended', 'rescinded'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Classification
          <select
            value={filters.official ?? ''}
            onChange={(e) => update('official', e.target.value)}
          >
            <option value="">All classifications</option>
            <option value="0">Unofficial</option>
            <option value="1">Official</option>
          </select>
        </label>
      </div>
      {Object.values(filters).some(Boolean) && <button onClick={() => { setFilters({}); goToPage(0) }}>Clear filters</button>}
      {error && <p role="alert">{error} <button onClick={() => { setError(''); setAttempt(value => value + 1) }}>Try again</button></p>}
      {opened && !list && !error && <p role="status">Loading season decisions…</p>}
      <ul className="gt-tickets">
        {list?.rows.map((e) => (
          <GtDecisionTile key={e.id} document={e} status={e.status} showEvent>
            <button
              onClick={() => select(e.eventId)}
              aria-label={'Review race for ticket ' + e.ticket}
            >
              Review race
            </button>
          </GtDecisionTile>
        ))}
      </ul>
      {list && !list.rows.length && <p>No matching decisions.</p>}
      {(page > 0 || list?.more) && (
        <nav className="steward-actions" aria-label="Season decision pages">
          <button disabled={!list || !page} onClick={() => goToPage(page - 1)}>
            Previous
          </button>
          <span aria-current="page">Page {page + 1}</span>
          <button disabled={!list?.more} onClick={() => goToPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
    </details>
  )
}
export function GtStewarding({ seasonId }: { seasonId: string }) {
  const [overview, setOverview] = useState<Overview>(),
    [race, setRace] = useState<RaceReview>(),
    [selected, setSelected] = useState(''),
    [published, setPublished] = useState({ raceId: '', message: '' }),
    [version, setVersion] = useState(0),
    [status, setStatus] = useState(''),
    [raceError, setRaceError] = useState(''),
    [error, setError] = useState('')
  useEffect(() => {
    const c = new AbortController()
    stewardRequest<Overview>(api + '?season=' + encodeURIComponent(seasonId), undefined, c.signal)
      .then((data) => {
        if (c.signal.aborted) return
        setOverview(data)
        setError('')
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message)
      })
    return () => c.abort()
  }, [seasonId, version])
  useEffect(() => {
    if (!selected) return
    const c = new AbortController()
    stewardRequest<RaceReview>(api + '?event=' + encodeURIComponent(selected), undefined, c.signal)
      .then((data) => {
        if (c.signal.aborted) return
        setRace(data)
        setRaceError('')
      })
      .catch((e) => {
        if (!c.signal.aborted) setRaceError(e.message)
      })
    return () => c.abort()
  }, [selected, version])
  const refresh = () => { setError(''); setRaceError(''); setVersion((v) => v + 1) }
  const chooseRace = (id: string) => {
    setRace(undefined)
    setRaceError('')
    setSelected(id)
    if (id === selected) refresh()
  }
  const visible = overview?.races.filter(r => {
    if (!status) return true
    if (status === 'draft') return r.drafts > 0
    if (status === 'reopened') return !!r.reopened
    if (status === 'appeals') return r.pendingAppeals > 0
    return String(r.official) === status
  }) ?? []
  return (
    <div className="steward-admin">
      {error && (
        <p role="alert">
          {error} <button onClick={refresh}>Reload</button>
        </p>
      )}
      {!overview && !error && <p role="status">Loading classifications…</p>}
      {overview && (
        <>
          <section className="admin-card">
            <h2>Classification review</h2>
            <label>
              Status{' '}
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All races</option>
                <option value="0">Awaiting official classification</option>
                <option value="1">Official</option>
                <option value="draft">Outstanding drafts</option>
                <option value="reopened">Reopened</option>
                <option value="appeals">Pending appeals</option>
              </select>
            </label>
            <div className="admin-table-wrap" role="region" aria-label="Race classifications" tabIndex={0}>
              <table className="admin-table">
                <thead>
                  <tr>
                    {[
                      'Race',
                      'Classification',
                      'Decisions',
                      'Drafts',
                      'Pending appeals',
                      'Penalized drivers',
                    ].map((x) => (
                      <th scope="col" key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible
                    .map((r) => (
                      <tr key={r.id}>
                        <td>
                          <button
                            aria-pressed={selected === r.id}
                            onClick={() => chooseRace(r.id)}
                          >
                            R{r.round} · {r.track}
                          </button>
                        </td>
                        <td>{r.official ? 'Official' : 'Unofficial'}</td>
                        <td>{r.decisions - r.drafts}</td>
                        <td>{r.drafts}</td>
                        <td>{r.pendingAppeals}</td>
                        <td>{r.penalized}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {!visible.length && <p role="status">{overview.races.length ? 'No races match this status.' : 'No imported races in this season.'}</p>}
          </section>
          <SeasonDecisions
            key={seasonId + version}
            seasonId={seasonId}
            races={overview.races}
            select={chooseRace}
          />
          {raceError && <p role="alert">{raceError} <button onClick={refresh}>Reload race</button></p>}
          {selected && !raceError && !race && <p role="status">Loading selected race…</p>}
          {race && race.event.id === selected && (
            <Review
              key={selected + '-' + race.event.version}
              race={race}
              notice={published.raceId === selected ? published.message : ''}
              refresh={(message) => {
                setPublished({ raceId: selected, message: message || '' })
                refresh()
              }}
            />
          )}
          <Settings
            key={overview.settings.version}
            settings={overview.settings}
            refresh={refresh}
          />
        </>
      )}
    </div>
  )
}
