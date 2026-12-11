import { useState } from 'react'
import type { DecisionDocument } from '../../types/gtStewarding'
import {
  documentFields,
  eventHeading,
  exportDecision,
  grrMark,
  gtMark,
  introduction,
} from '../../utils/stewardingDocument'

export function StewardDocument({
  document: d,
  status,
  tools = false,
}: {
  document: DecisionDocument
  status: string
  tools?: boolean
}) {
  const [message, setMessage] = useState('')
  return (
    <>
      {tools && (
        <div className="steward-actions">
          {(['pdf', 'png'] as const).map((format) => (
            <button
              className="button button--secondary"
              key={format}
              onClick={() => {
                setMessage('Preparing document…')
                void exportDecision(d, status, format)
                  .then(() => setMessage('Download ready.'))
                  .catch((e) => setMessage(e.message))
              }}
            >
              Download {format.toUpperCase()}
            </button>
          ))}
          <button className="button button--secondary" onClick={() => window.print()}>
            Print
          </button>
          <button
            className="button button--secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(location.href)
                .then(() => setMessage('Link copied.'))
                .catch(() => setMessage('Copy the address from your browser.'))
            }
          >
            Copy link
          </button>
          <span role="status">{message}</span>
        </div>
      )}
      <article className="steward-document" aria-label={'Stewarding decision, ticket ' + d.ticket}>
        <header>
          <img src={grrMark} alt="Grassroots Racing" />
          <div>
            <strong>GRASSROOTS RACING{d.sponsor ? ' × ' + d.sponsor : ''}</strong>
            <h2>GT League</h2>
          </div>
          <img src={gtMark} alt="GT League" />
        </header>
        <h3>{eventHeading(d)}</h3>
        <p className="steward-document__date">
          {d.raceDate} · {d.season}
        </p>
        <dl>
          {[
            ['From', d.from],
            ['To', d.to],
            ['Ticket #', d.ticket],
            ['Date', d.issuedAt.slice(0, 10)],
            ['Time (UTC)', d.issuedAt.slice(11, 19)],
            ['Status', status],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <hr />
        <p>{introduction}</p>
        <dl>
          {documentFields(d).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <footer>
          <div>
            {[1, 2].map((column) => (
              <div key={column}>
                {d.stewards
                  .filter((s) => s.column === column)
                  .map((s) => (
                    <p key={s.name}>{s.name}</p>
                  ))}
              </div>
            ))}
          </div>
          <strong>The Stewards</strong>
        </footer>
      </article>
    </>
  )
}
