export type AdminSectionControl = {
  open?: boolean
  onToggle?: (open: boolean) => void
  standalone?: boolean
}

export function AdminSection({
  eyebrow,
  title,
  summary,
  open,
  onToggle,
  standalone,
  children,
}: {
  eyebrow: string
  title: string
  summary?: string
  children: React.ReactNode
} & AdminSectionControl) {
  if (standalone) return <section className="admin-card admin-card--standalone">
    <header className="admin-card__standalone-heading"><small>{eyebrow}</small><h2>{title}</h2>{summary ? <p>{summary}</p> : null}</header>
    <div className="admin-card__content">{children}</div>
  </section>
  return (
    <details
      className="admin-card admin-card--collapsible"
      open={open}
      onToggle={(event) => onToggle?.(event.currentTarget.open)}
    >
      <summary>
        <span>
          <small>{eyebrow}</small>
          <strong>{title}</strong>
          {!open && summary ? <span className="admin-card__summary">{summary}</span> : null}
        </span>
        <span className="admin-card__toggle" aria-hidden="true">
          Open
        </span>
      </summary>
      <div className="admin-card__content">{children}</div>
    </details>
  )
}

export function AdminNotice({ error, saved }: { error?: string; saved?: string }) {
  if (error) return <p className="admin-notice admin-notice--error" role="alert">{error}</p>
  if (saved) return <p className="admin-notice admin-notice--success" role="status">{saved}</p>
  return null
}

export function AdminLoadState({ league, error, retry }: { league: string; error: string; retry: () => void }) {
  return <section className="admin-dashboard">
    <div className="container">
      <h1>{league} administration</h1>
      {error ? <>
        <AdminNotice error={error} />
        <button type="button" className="button button--secondary" onClick={retry}>Try again</button>
      </> : <p role="status">Loading {league} administration…</p>}
    </div>
  </section>
}
