import { columnAlignment, compareTableCells, headerDescriptions } from '../../services/tablePresentation'
import { DriverProfileLink } from '../DriverProfileLink'
import { Fragment, useEffect, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { DataLoader, DataResult, TableRow } from '../../types/league'
import { copyPng, downloadCsv, type PngExportOptions } from '../../utils/tableExport'
import { DataTable, EmptyTableRow } from './DataTable'
import { ErrorState, LoadingState } from './States'
import { clearSuccessfulResponseCache } from '../../services/http'

export type LiveColumn = {
  driverProfile?: boolean
  key: string
  label: string
  linkKey?: string
  link?: boolean
  expandDetailsKey?: string
  cellClassName?: (value: string | number, row: TableRow) => string
  visibleWhen?: (result: DataResult) => boolean
}

const currentGtColumns = new Set(['position', 'driver', 'interval', 'total'])
const originalGtColumns = new Set(['position', 'driver', 'class', 'total'])

export function LiveDataTable({
  title,
  columns: configuredColumns,
  loader,
  search = false,
  rowClassName,
  toolbarActions,
  tableClassName,
  pngOptions,
  rowLink,
  onResult,
  gtResults,
}: {
  title: string
  columns: LiveColumn[]
  loader: DataLoader
  gtResults?: 'current' | 'original'
  search?: boolean
  rowClassName?: (row: TableRow) => string
  toolbarActions?: ReactNode
  tableClassName?: string
  pngOptions?: PngExportOptions
  rowLink?: (row: TableRow) => string | undefined
  onResult?: (result: DataResult) => void
}) {
  const [result, setResult] = useState<DataResult>()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [retry, setRetry] = useState(0)
  const [sort, setSort] = useState<{ key: string; direction: 1 | -1 } | null>(null)
  const [expandedRow, setExpandedRow] = useState<string | null>(null)
  const tableId = useId().replace(/:/g, '')
  const columns = useMemo(() => configuredColumns.filter((column) =>
    !column.visibleWhen || (result && column.visibleWhen(result)),
  ), [configuredColumns, result])
  const stickyColumn = columns.find((column) => column.key === 'driver')
    ?? columns.find((column) => column.key === 'track')
  const [pngStatus, setPngStatus] = useState<
    'idle' | 'copying' | 'copied' | 'downloaded' | 'error'
  >('idle')

  useEffect(() => {
    const controller = new AbortController()
    loader(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setResult(result)
        setMessage(result.updated || result.label || '')
        setStatus('ready')
        onResult?.(result)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setMessage('This table is temporarily unavailable.')
        setStatus('error')
      })
    return () => controller.abort()
  }, [loader, onResult, retry])

  const reload = () => {
    clearSuccessfulResponseCache()
    setExpandedRow(null)
    setStatus('loading')
    setRetry((value) => value + 1)
  }

  const visibleRows = useMemo(() => {
    const rows = result?.rows ?? []
    const hiddenKeys = new Set(configuredColumns.filter((column) => !columns.includes(column)).map((column) => column.key))
    const needle = query.trim().toLowerCase()
    const filtered = needle
      ? rows.filter((row) =>
          Object.entries(row).some(([key, value]) => !hiddenKeys.has(key) && String(value).toLowerCase().includes(needle)),
        )
      : [...rows]
    if (!sort || hiddenKeys.has(sort.key)) return filtered
    return filtered.sort((left, right) => compareTableCells(left[sort.key], right[sort.key], sort.key, sort.direction))
  }, [columns, configuredColumns, query, result, sort])

  const exportColumns = gtResults && result?.rows.some(row => row.stewardPenalty)
    ? [...columns, { key: 'stewardPenalty', label: 'GT Stewarding' }]
    : columns
  const compactGtColumns = gtResults === 'original' ? originalGtColumns : currentGtColumns
  const detailColumns = gtResults ? columns.filter(column => !compactGtColumns.has(column.key)) : []

  const handleCopyPng = async () => {
    setPngStatus('copying')
    try {
      const result = await copyPng(title, exportColumns, visibleRows, pngOptions)
      setPngStatus(result)
      window.setTimeout(() => setPngStatus('idle'), 2500)
    } catch {
      setPngStatus('error')
      window.setTimeout(() => setPngStatus('idle'), 3000)
    }
  }

  if (status === 'loading') return <LoadingState label={`Loading ${title}…`} />
  if (status === 'error') return <ErrorState message={message} onRetry={reload} />

  return (
    <>
      <div className="data-toolbar">
        {search && (
          <label className="search-field">
            <span>Search table</span>
            <input
              type="search"
              value={query}
              onChange={(event) => { setQuery(event.target.value); setExpandedRow(null) }}
              placeholder="Search…"
            />
          </label>
        )}
        {toolbarActions}
        {gtResults && <label className="search-field gt-result-sort">
          <span>Sort results</span>
          <select value={sort ? sort.key + ':' + sort.direction : ''} onChange={e => {
            const [key, direction] = e.target.value.split(':')
            setSort(key ? { key, direction: direction === '-1' ? -1 : 1 } : null)
          }}>
            <option value="">Finishing order</option>
            {exportColumns.map(c => <optgroup key={c.key} label={c.label}>
              <option value={c.key + ':1'}>{c.label} ↑</option>
              <option value={c.key + ':-1'}>{c.label} ↓</option>
            </optgroup>)}
          </select>
        </label>}
        <div className="export-controls" aria-label="Table export controls">
          <button
            className="button button--compact"
            type="button"
            disabled={!visibleRows.length}
            onClick={() => downloadCsv(title, exportColumns, visibleRows)}
          >
            Export CSV
          </button>
          <button
            className="button button--compact button--secondary"
            type="button"
            disabled={!visibleRows.length || pngStatus === 'copying'}
            onClick={handleCopyPng}
            aria-live="polite"
          >
            {pngStatus === 'copying'
              ? 'Copying...'
              : pngStatus === 'copied'
                ? 'Copied to Clipboard'
                : pngStatus === 'downloaded'
                  ? 'PNG Downloaded'
                  : pngStatus === 'error'
                    ? 'Copy Failed'
                    : 'Copy PNG'}
          </button>
          <button
            className="button button--compact button--secondary"
            type="button"
            onClick={reload}
          >
            Refresh
          </button>
        </div>
      </div>
      {result?.provisional && <p className="data-note"><strong>Provisional championship standings.</strong> These standings include unofficial race results and are subject to change pending stewarding review.</p>}
      <div className="data-summary">
        {message && <p className="data-note">{message}</p>}
        <p role="status"><strong>{visibleRows.length}</strong>{query.trim() && ' of ' + result?.rows.length} {result?.rows.length === 1 ? 'row' : 'rows'}
          {query.trim() && <button type="button" onClick={() => setQuery('')}>Clear search</button>}
        </p>
      </div>
      <DataTable
        caption={title}
        columns={columns.map((column) => column.label)}
        columnKeys={columns.map(column => column.key)}
        className={gtResults === 'original' ? [tableClassName, 'data-table--gt-original'].join(' ') : tableClassName}
        stickyColumn={stickyColumn && columns.indexOf(stickyColumn)}
        sortedColumn={sort ? { index: columns.findIndex(column => column.key === sort.key), direction: sort.direction === 1 ? 'ascending' : 'descending' } : undefined}
        header={(column) => {
          const item = columns.find((candidate) => candidate.label === column)
          if (!item) return column
          const active = sort?.key === item.key
          return (
            <button
              className="sort-button" title={headerDescriptions[column]} aria-description={headerDescriptions[column]}
              type="button"
              onClick={() =>
                setSort(
                  active
                    ? { key: item.key, direction: sort.direction === 1 ? -1 : 1 }
                    : { key: item.key, direction: 1 },
                )
              }
            >
              {column}
              <span aria-hidden="true">{active ? (sort.direction === 1 ? ' ↑' : ' ↓') : ''}</span>
            </button>
          )
        }}
      >
        {visibleRows.map((row, index) => {
          const rowKey = `${String(row.driver ?? row.track ?? 'row')}-${index}`
          const detailColumn = columns.find((column) => column.expandDetailsKey)
          const detailId = `${tableId}-details-${index}`
          const expanded = expandedRow === rowKey
          return (
            <Fragment key={rowKey}>
              <tr className={[rowClassName?.(row), Number(row.champion) === 1 ? 'standings-row--champion' : ''].filter(Boolean).join(' ') || undefined}>
                {columns.map((column) => (
                  <td
                    className={[
                      column === stickyColumn && 'table-name-cell',
                      column.cellClassName?.(row[column.key] ?? '', row),
                    ].filter(Boolean).join(' ') || undefined}
                    data-column={column.key} data-align={columnAlignment(column.key)}
                    key={column.key}
                  >
                {column.expandDetailsKey ? (
                  <button
                    className="data-table__expand"
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={detailId}
                    onClick={() => setExpandedRow(expanded ? null : rowKey)}
                  >
                    <span className="data-table__expand-label">{row[column.key]}</span>
                    <span className="data-table__expand-icon" aria-hidden="true">{expanded ? '−' : '+'}</span>
                  </button>
                ) : rowLink?.(row) && column.key === 'track' ? (
                  <Link className="data-table__race-link" to={rowLink(row)!}>
                    {row[column.key]}
                  </Link>
                ) : column.linkKey && row[column.key] ? <a href={String(row[column.linkKey])}>{row[column.key]}</a> : column.link && row[column.key] ? (
                  <a href={String(row[column.key])} target="_blank" rel="noreferrer">
                    View<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <>
                    {(column.key === 'driver' || column.key === 'winner' || column.driverProfile) && row[column.key] ? <DriverProfileLink name={String(row[column.key])} /> : row[column.key]}
                    {column.key === 'driver' && Number(row.champion) === 1 && <span className="champion-badge"><span aria-hidden="true">★</span> Champion</span>}
                    {column.key === 'driver' && Boolean(row.fastestLap) && (
                      <span className="fastest-lap-dot" title="Fastest lap">
                        <span className="sr-only"> Fastest lap</span>
                      </span>
                    )}
                    {gtResults && column.key === 'driver' && <>
                      {Boolean(row.stewardPenalty) && (row.stewardLink
                        ? <Link className="gt-result-penalty" to={String(row.stewardLink)}
                            aria-label={`View decision for ${row.driver}, ${row.stewardPenalty}`}>{row.stewardPenalty}</Link>
                        : <span className="gt-result-penalty">{row.stewardPenalty}</span>)}
                      <button type="button" className="gt-result-more" aria-controls={detailId}
                        aria-expanded={expanded} aria-label={`Race details for ${row.driver}`}
                        onClick={() => setExpandedRow(expanded ? null : rowKey)}>
                        Race details <span aria-hidden="true">{expanded ? '−' : '+'}</span>
                      </button>
                    </>}
                  </>
                )}
                  </td>
                ))}
              </tr>
              {expanded && gtResults && <tr className="gt-result-detail" id={detailId}>
                <td colSpan={compactGtColumns.size}><dl>
                  {detailColumns.map(column => <div key={column.key}>
                    <dt>{column.label}</dt><dd>{row[column.key] ?? '—'}</dd>
                  </div>)}
                </dl></td>
              </tr>}
              {expanded && detailColumn && <tr className="data-table__details" id={detailId}>
                <td colSpan={columns.length}>
                  <strong>Drivers</strong>
                  <span>{row[detailColumn.expandDetailsKey!] ? String(row[detailColumn.expandDetailsKey!]).split(', ').map((name, index) =>
                    <Fragment key={index}>{index > 0 && ', '}<DriverProfileLink name={name} series="gt" /></Fragment>
                  ) : 'No drivers listed.'}</span>
                </td>
              </tr>}
            </Fragment>
          )
        })}
        {!visibleRows.length && (
          <EmptyTableRow
            columns={columns.length}
            message={query ? 'No rows match your search.' : result?.emptyMessage ?? 'No data is currently available.'}
          />
        )}
      </DataTable>
      {!gtResults && <p className="table-hint">Select a heading to sort · Scroll sideways on narrow screens</p>}
    </>
  )
}
