import { useEffect, useMemo, useState } from 'react'
import type { SportingCodeDocument, SportingCodeLeague } from '../../types/sportingCode'
import { loadPublishedSportingCode, parseSportingCodeHtml } from '../../services/sportingCode'

export function SportingCode({ league, defaultHtml }: { league: SportingCodeLeague; defaultHtml: string }) {
  const fallback = useMemo(() => parseSportingCodeHtml(league, defaultHtml), [defaultHtml, league])
  const [document, setDocument] = useState<SportingCodeDocument>(fallback)
  const [query, setQuery] = useState('')
  const [indexOpen, setIndexOpen] = useState(false)
  const needle = query.trim().toLowerCase()
  const sections = useMemo(() => document.sections.map((section, index) => {
    const content = new DOMParser().parseFromString(section.bodyHtml, 'text/html')
    for (const table of content.querySelectorAll('table')) {
      table.tabIndex = 0
      table.setAttribute('aria-label', section.title)
      for (const header of table.querySelectorAll<HTMLTableCellElement>('thead th')) header.scope = 'col'
    }
    return {
      ...section,
      number: index + 1,
      bodyHtml: content.body.innerHTML,
      searchText: (section.title + ' ' + content.body.textContent).toLowerCase(),
    }
  }), [document])
  const matches = sections.filter(section => section.searchText.includes(needle))

  useEffect(() => {
    let active = true
    loadPublishedSportingCode(league).then((value) => {
      if (active && value) setDocument(value)
    }).catch(() => undefined)
    return () => { active = false }
  }, [league])

  return <div className="sporting-layout sporting-layout--full">
    <article className="sporting-code sporting-code--complete">
      {matches.map(section => <section id={section.id} key={section.id}>
        <h2>{section.number}. {section.title}</h2>
        <div className="sporting-body" dangerouslySetInnerHTML={{ __html: section.bodyHtml }} />
      </section>)}
      {!matches.length && <p className="sporting-no-results" role="status">No rules matched your search.</p>}
    </article>
    <aside className="sporting-sidebar">
      <nav className={`sporting-index${indexOpen ? ' is-open' : ''}`} aria-label="Sporting code sections">
        <button className="sporting-index__toggle" type="button" aria-expanded={indexOpen} onClick={() => setIndexOpen(!indexOpen)}>
          <strong>Sporting Code sections</strong><span aria-hidden="true">{indexOpen ? '−' : '+'}</span>
        </button>
        <strong className="sporting-index__desktop-title">Sporting Code</strong>
        <div className="sporting-index__body">
          <label className="sr-only" htmlFor={`${league}-sporting-search`}>Search rules</label>
          <input id={`${league}-sporting-search`} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search rules..." />
          {needle && <button type="button" className="filter-button" onClick={() => setQuery('')}>Clear search</button>}
          {matches.map(section => <a href={`#${section.id}`} onClick={() => setIndexOpen(false)} key={section.id}>{section.number}. {section.title}</a>)}
        </div>
      </nav>
    </aside>
  </div>
}
