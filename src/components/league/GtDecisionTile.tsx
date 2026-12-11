import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { decisionLabels, type DecisionDocument } from '../../types/gtStewarding'

type TileDocument = Pick<DecisionDocument, 'ticket' | 'kind' | 'driver'> &
  Partial<
    Pick<
      DecisionDocument,
      | 'carNumber'
      | 'classLabel'
      | 'team'
      | 'decision'
      | 'infringement'
      | 'season'
      | 'round'
      | 'track'
      | 'issuedAt'
    >
  >

export function GtDecisionTile({
  document: d,
  status,
  href,
  showEvent = false,
  children,
}: {
  document: TileDocument
  status: string
  href?: string
  showEvent?: boolean
  children?: ReactNode
}) {
  return (
    <li className="gt-ticket" data-status={status}>
      <div className="gt-ticket__header">
        <span className="gt-ticket__number">
          Ticket <b>{d.ticket}</b>
        </span>
        <span className="gt-ticket__status">{status}</span>
      </div>
      <div className="gt-ticket__body">
        <div className="gt-ticket__driver">
          {d.carNumber && <span className="gt-ticket__car">#{d.carNumber}</span>}
          <strong>
            {href ? (
              <Link to={href} aria-label={'Ticket ' + d.ticket + ' · ' + d.driver}>
                {d.driver}
              </Link>
            ) : (
              d.driver
            )}
          </strong>
        </div>
        {(d.classLabel || d.team) && (
          <p className="gt-ticket__meta">{[d.classLabel, d.team].filter(Boolean).join(' · ')}</p>
        )}
        <p className="gt-ticket__ruling">
          <b>{decisionLabels[d.kind]}</b>
          {d.decision && <span>{d.decision}</span>}
        </p>
        {d.infringement && <p className="gt-ticket__fact">{d.infringement}</p>}
      </div>
      {(showEvent || d.issuedAt) && (
        <p className="gt-ticket__event">
          {showEvent && [d.season, 'R' + d.round + ' ' + d.track].filter(Boolean).join(' · ')}
          {showEvent && d.issuedAt && ' · '}
          {d.issuedAt && <time dateTime={d.issuedAt}>{d.issuedAt.slice(0, 10)}</time>}
        </p>
      )}
      {children && <div className="gt-ticket__actions">{children}</div>}
    </li>
  )
}
