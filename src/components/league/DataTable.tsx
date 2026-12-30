import { columnAlignment } from '../../services/tablePresentation'
import type { ReactNode } from 'react'

export function DataTable({
  caption,
  columns,
  children,
  header,
  className,
  stickyColumn,
  sortedColumn,
  columnKeys,
}: {
  caption: string
  columns: string[]
  columnKeys?: string[]
  children?: ReactNode
  header?: (column: string) => ReactNode
  className?: string
  stickyColumn?: number
  sortedColumn?: { index: number; direction: 'ascending' | 'descending' }
}) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={columnKeys ? caption : `${caption}, scrollable`}>
      <table className={className ? `data-table ${className}` : 'data-table'}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={column} data-column={columnKeys?.[index]} data-align={columnAlignment(columnKeys?.[index])} scope="col" aria-sort={sortedColumn?.index === index ? sortedColumn.direction : undefined}
                className={index === stickyColumn ? 'table-name-cell' : undefined}>
                {header ? header(column) : column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function EmptyTableRow({ columns, message }: { columns: number; message: string }) {
  return (
    <tr>
      <td className="table-empty" colSpan={columns}>
        {message}
      </td>
    </tr>
  )
}
