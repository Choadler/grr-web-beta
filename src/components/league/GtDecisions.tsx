import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { decisionLabels, type Decision, type DecisionVersion } from '../../types/gtStewarding'
import { docHref, raceHref, stewardRequest } from '../../services/gtStewarding'
import { StewardDocument } from './StewardDocument'

type Original = {
  driver: string
  classKey: string
  overallPosition: number
  classPosition: number
  total: number
  team: string
  status: string
}
type Listing = { rows: Decision[]; more: boolean; original?: Original[] }
export function DecisionList({ rows }: { rows: Decision[] }) {
  return rows.length ? (
    <ul className="steward-list">
      {rows.map(({ id, status, document: d }) => (
        <li key={id}>
          <Link to={docHref(id)}>
            Ticket {d.ticket} · {d.driver}
          </Link>
          <small>
            {status} · {d.issuedAt.slice(0, 10)} · {d.season} · R{d.round} {d.track}
          </small>
          <span>
            {[d.carNumber && '#' + d.carNumber, d.classLabel, d.team].filter(Boolean).join(' · ')}
          </span>
          <span>
            {d.infringement} · {d.decision}
          </span>
        </li>
      ))}
    </ul>
  ) : (
    <p>No stewarding decisions have been published for this selection.</p>
  )
}
export function GtDecisions({
  eventId,
  original = false,
}: {
  eventId?: string
  original?: boolean
}) {
  const [filters, setFilters] = useState<Record<string, string>>(() =>
      eventId ? {} : Object.fromEntries(new URLSearchParams(location.search)),
    ),
    [page, setPage] = useState(0),
    [listing, setListing] = useState<Listing>(),
    [error, setError] = useState('')
  type Option = { id: string; name: string }
  const [catalog, setCatalog] = useState<{ seasons: Option[]; races: Option[]; classes: Option[] }>(
    { seasons: [], races: [], classes: [] },
  )
  const selectedSeason = filters.season ?? ''
  useEffect(() => {
    if (eventId) return
    const c = new AbortController()
    stewardRequest<typeof catalog>(
      '/api/gt-stewarding?catalog=1&season=' + encodeURIComponent(selectedSeason),
      undefined,
      c.signal,
    )
      .then(setCatalog)
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message)
      })
    return () => c.abort()
  }, [eventId, selectedSeason])
  const query = new URLSearchParams({
    ...filters,
    page: String(page),
    ...(eventId ? { event: eventId } : {}),
    ...(original ? { original: '1' } : {}),
  }).toString()
  useEffect(() => {
    const controller = new AbortController()
    stewardRequest<Listing>('/api/gt-stewarding?' + query, undefined, controller.signal)
      .then((data) => {
        setListing(data)
        setError('')
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [query])
  const update = (key: string, value: string) => {
    setFilters({
      ...filters,
      ...(key === 'driver' ? { driverKey: '' } : {}),
      ...(key === 'season' ? { event: '', class: '' } : {}),
      [key]: value,
    })
    setPage(0)
    setListing(undefined)
  }
  if (original)
    return (
      <section>
        <h3>Original imported results</h3>
        {error ? (
          <p role="alert">{error}</p>
        ) : !listing ? (
          <p>Loading original results…</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  {[
                    'Overall',
                    'Class',
                    'Class position',
                    'Driver',
                    'Team',
                    'Race points',
                    'Status',
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {listing.original?.map((r) => (
                  <tr key={r.overallPosition}>
                    <td>{r.overallPosition}</td>
                    <td>{r.classKey}</td>
                    <td>{r.classPosition}</td>
                    <td>{r.driver}</td>
                    <td>{r.team}</td>
                    <td>{r.total}</td>
                    <td>{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )
  return (
    <section className="steward-section" id="stewards-decisions">
      <h2>{eventId ? 'Stewards’ Decisions' : 'GT stewarding archive'}</h2>
      {!eventId && (
        <div className="steward-form">
          {(
            [
              ['season', 'Season', catalog.seasons],
              ['event', 'Race', catalog.races],
              ['class', 'Class', catalog.classes],
            ] as const
          ).map(([key, label, options]) => (
            <label key={key}>
              {label}
              <select
                value={filters[key] ?? ''}
                onChange={(e) => update(key, e.target.value)}
                disabled={key !== 'season' && !selectedSeason}
              >
                <option value="">
                  All {label.toLowerCase()}
                  {key === 'class' ? 'es' : 's'}
                </option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {[
            ['driver', 'Driver name'],
            ['ticket', 'Ticket number'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input value={filters[key] ?? ''} onChange={(e) => update(key, e.target.value)} />
            </label>
          ))}
          <label>
            Decision type
            <select onChange={(e) => update('kind', e.target.value)}>
              <option value="">All decisions</option>
              {Object.entries(decisionLabels).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select onChange={(e) => update('status', e.target.value)}>
              <option value="">All statuses</option>
              {['published', 'amended', 'rescinded'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Order
            <select onChange={(e) => update('sort', e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : listing ? (
        <DecisionList rows={listing.rows} />
      ) : (
        <p role="status">Loading decisions…</p>
      )}
      {(page > 0 || listing?.more) && (
        <div className="steward-actions">
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button disabled={!listing?.more} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  )
}
export function StewardingPage() {
  const { id } = useParams()
  return <StewardingView key={id ?? 'archive'} id={id} />
}

function StewardingView({ id }: { id?: string }) {
  const [result, setResult] = useState<
      Decision & { versions: DecisionVersion[]; files: { id: string; filename: string }[] }
    >(),
    [params, setParams] = useSearchParams(),
    [error, setError] = useState('')
  useEffect(() => {
    if (!id) return
    const c = new AbortController()
    stewardRequest<NonNullable<typeof result>>(
      '/api/gt-stewarding?id=' + encodeURIComponent(id),
      undefined,
      c.signal,
    )
      .then((data) => {
        setResult(data)
        setError('')
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message)
      })
    return () => c.abort()
  }, [id])
  const revision = Number(params.get('version')) || result?.revision
  const version = result?.versions?.find((v) => v.revision === revision),
    d = version?.document
  return (
    <section className="container steward-page">
      {id ? (
        <>
          <Link to="/pages/gt-stewarding">GT stewarding archive</Link>
          {error ? (
            <p role="alert">{error}</p>
          ) : !d || !version || !result ? (
            <p>{result ? 'This decision version is unavailable.' : 'Loading decision…'}</p>
          ) : (
            <>
              <h1>Stewarding decision · {d.ticket}</h1>
              <div className="steward-actions">
                <Link to={raceHref(d.seasonId, d.eventId)}>Race results</Link>
                {d.driverKey.startsWith('id:') && (
                  <Link
                    to={'/driver-profile?' + new URLSearchParams({ name: d.driver, series: 'gt' })}
                  >
                    Driver profile
                  </Link>
                )}
                <label>
                  Document version{' '}
                  <select value={revision} onChange={(e) => setParams({ version: e.target.value })}>
                    {result.versions.map((v) => (
                      <option key={v.revision} value={v.revision}>
                        v{v.revision} · {v.status} · {v.createdAt.slice(0, 10)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {version.reason && (
                <p>
                  {version.status} · {version.reason}
                </p>
              )}
              <StewardDocument
                document={d}
                status={
                  revision === result.revision ? version.status : 'Superseded · ' + version.status
                }
                tools
              />
              {result.files.map((f) => (
                <p key={f.id}>
                  <a href={'/api/gt-evidence/' + f.id}>{f.filename}</a>
                </p>
              ))}
            </>
          )}
        </>
      ) : (
        <GtDecisions />
      )}
    </section>
  )
}
export function MemberStewarding() {
  const [activity, setActivity] = useState<
    {
      id: string
      revision: number
      status: string
      ticket: string
      track: string
      summary: string
      createdAt: string
      seasonId: string
      eventId: string
    }[]
  >([])
  const [rows, setRows] = useState<(Decision & { appeal: string | null; canAppeal: number })[]>([]),
    [page, setPage] = useState(0),
    [more, setMore] = useState(false),
    [version, setVersion] = useState(0),
    [message, setMessage] = useState('')
  useEffect(() => {
    const c = new AbortController()
    stewardRequest<{ rows: typeof rows; more: boolean; activity: typeof activity }>(
      '/api/account/stewarding?page=' + page,
      undefined,
      c.signal,
    )
      .then((data) => {
        setRows(data.rows)
        setMore(data.more)
        setActivity(data.activity)
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message)
      })
    return () => c.abort()
  }, [version, page])
  return (
    <section className="member-panel">
      <h2>Stewarding decisions</h2>
      {activity.length > 0 && (
        <details>
          <summary>Recent notifications ({activity.length})</summary>
          <ul className="steward-list">
            {activity.map((n) => (
              <li key={n.id + n.revision}>
                <Link to={docHref(n.id)}>
                  Ticket {n.ticket} · {n.track} · {n.status}
                </Link>
                <span>
                  {n.createdAt.slice(0, 10)} · {n.summary}
                </span>
                <Link to={raceHref(n.seasonId, n.eventId)}>Race results</Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      {message && <p role="status">{message}</p>}
      {rows.length ? (
        <ul className="steward-list">
          {rows.map((d) => (
            <li key={d.id}>
              <Link to={docHref(d.id)}>
                Ticket {d.document.ticket} · {d.status} · {d.document.track}
              </Link>
              <span>{d.document.decision}</span>
              <Link to={raceHref(d.document.seasonId, d.document.eventId)}>Race results</Link>
              {d.appeal ? (
                <small>Appeal {d.appeal}</small>
              ) : (
                !!d.canAppeal && (
                  <button
                    className="button button--compact"
                    onClick={async () => {
                      const statement = prompt('Grounds for appeal')
                      if (!statement) return
                      try {
                        await stewardRequest('/api/account/stewarding', {
                          id: d.id,
                          revision: d.revision,
                          statement,
                        })
                        setVersion(version + 1)
                        setMessage('Appeal submitted.')
                      } catch (e) {
                        setMessage((e as Error).message)
                      }
                    }}
                  >
                    Submit appeal
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No published decisions for your linked GT driver.</p>
      )}
      {(more || page > 0) && (
        <div className="steward-actions">
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button disabled={!more} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  )
}
