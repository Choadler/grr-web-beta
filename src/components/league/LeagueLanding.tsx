import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { externalLinks } from '../../config/site'
import type { LeagueKey } from '../../services/leagueStatus'
import type { LeagueNavItem } from './LeagueNav'

type HeroProps = {
  league: LeagueKey
  eyebrow: string
  title: string
  compact?: boolean
  image?: string
  imagePosition?: string
}

export function LeagueHero({ league, eyebrow, title, compact, image, imagePosition }: HeroProps) {
  const layers = ['linear-gradient(90deg, rgba(3, 8, 3, 0.9), rgba(8, 16, 8, 0.7) 52%, rgba(8, 16, 8, 0.5))']
  if (image) layers.push('url(' + JSON.stringify(image) + ')')
  if (league === 'grrx-rally' && !compact) layers.push('repeating-linear-gradient(-55deg, #375535 0 2rem, #304b2c 2rem 4rem)')
  return (
    <header
      className={'page-hero page-hero--' + league + (compact ? ' page-hero--compact' : '')}
      style={layers.length > 1 ? { backgroundImage: layers.join(', '), backgroundPosition: imagePosition } : undefined}
    >
      <div className="container">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
      </div>
    </header>
  )
}

export function DiscordCallout() {
  return (
    <aside className="league-callout">
      <h2>Wanna race? Register in our Discord for free!</h2>
      <a
        className="button discord-button"
        href={externalLinks.discord}
        target="_blank"
        rel="noreferrer"
      >
        GRR Discord<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </aside>
  )
}

export function LinkGrid({ links }: { links: LeagueNavItem[] }) {
  return (
    <div className="league-link-grid">
      {links.map((item) => (
        <Link key={item.href} to={item.href}>
          {item.label}
          <span aria-hidden="true">→</span>
        </Link>
      ))}
    </div>
  )
}

type BriefProps = {
  eyebrow: string
  title: string
  href: string
  linkLabel: string
  children: ReactNode
}

export function LeagueBrief({ eyebrow, title, href, linkLabel, children }: BriefProps) {
  return (
    <article className="league-brief">
      <div className="league-brief__heading">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
        <Link to={href}>{linkLabel}</Link>
      </div>
      {children}
    </article>
  )
}
