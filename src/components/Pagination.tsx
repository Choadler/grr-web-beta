import { Fragment } from 'react'

type Props = {
  label: string
  page: number
  count: number
  busy?: boolean
  onChange: (page: number) => void
}

export function Pagination({ label, page, count, busy, onChange }: Props) {
  if (count < 2) return null
  const numbers = [...new Set([1, page - 1, page, page + 1, count])]
    .filter(n => n >= 1 && n <= count)
  return <nav className="pagination" aria-label={label} aria-busy={busy}>
    <button type="button" disabled={busy || page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
    <div>
      {numbers.map((n, i) => <Fragment key={n}>
        {i > 0 && n > numbers[i - 1] + 1 && <span aria-hidden="true">…</span>}
        <button type="button" disabled={busy} aria-current={n === page ? 'page' : undefined}
          aria-label={n === 1 ? 'First page, 1' : n === count ? 'Last page, ' + n : 'Page ' + n}
          onClick={() => { if (n !== page) onChange(n) }}>{n}</button>
      </Fragment>)}
    </div>
    <button type="button" disabled={busy || page >= count} onClick={() => onChange(page + 1)}>Next</button>
  </nav>
}
