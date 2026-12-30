import { isPagesPreview, legacyDestination } from '../functions/_shared/siteRoutes.js'
import { lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import './styles/donate.css'
import { DriverProfilePage } from './pages/DriverProfilePage'
import { LeagueStatusProvider } from './components/LeagueStatusProvider'
import { useLeagueStatus } from './services/leagueStatus'
import { currentSiteAssets, externalLinks, navigation } from './config/site'
import { useGtSeasonClasses } from './services/useGtSeasonClasses'
import { LeagueCountdown } from './components/league/LeagueCountdown'
import { ChampionshipLeaders } from './components/league/ChampionshipLeaders'
import { cupSchedule, cupStandings, gtSchedule, gtStandings, indySchedule, indyStandings } from './services/dataSources'
import { grrxSchedule, grrxStandings } from './services/grrxRally'
import { StewardingPage } from './components/league/GtDecisions'
import { MemberPage, AccountPrivacyPage } from './pages/MemberPage'
import { MemberNavigation } from './components/MemberNavigation'
import { HomeWrapped, WrappedIndex, WrappedPersonal, WrappedPublic } from './pages/WrappedPage'
import { GrRxRallyHomePage, GrRxRallyResultsPage, GrRxRallyRulesPage, GrRxRallySchedulePage, GrRxRallyStandingsPage } from './pages/GrRxRallyPages'
import { useMemberProfile } from './services/useMemberProfile'
import type { MemberProfile } from './services/memberAccount'
import { PageBoundary } from './components/PageBoundary'
import { Seo } from './components/Seo'
import { HomeGallery } from './components/gallery/HomeGallery'
import { loadHomeShowcase } from './services/gallery'
import type { GalleryLeague, GalleryPhoto } from './types/gallery'
import { selectAuthorBalancedPhotos } from './utils/gallerySelection'
import { HomeStats } from './components/HomeStats'
import { SimpaticoSplash } from './components/SimpaticoSplash'
import { SponsorMarquee } from './components/SponsorMarquee'
import { TurnstileWidget } from './components/gallery/TurnstileWidget'

const leaguePage = (name: keyof typeof import('./pages/league/LeaguePages')) =>
  lazy(async () => ({ default: (await import('./pages/league/LeaguePages'))[name] }))

const CupBroadcastPage = leaguePage('CupBroadcastPage')
const GtBroadcastPage = leaguePage('GtBroadcastPage')
const CupLandingPage = leaguePage('CupLandingPage')
const CupResultsPage = leaguePage('CupResultsPage')
const CupSchedulePage = leaguePage('CupSchedulePage')
const CupSportingCodePage = leaguePage('CupSportingCodePage')
const CupStandingsPage = leaguePage('CupStandingsPage')
const GtLandingPage = leaguePage('GtLandingPage')
const GtResultsPage = leaguePage('GtResultsPage')
const GtRulesPage = leaguePage('GtRulesPage')
const GtSchedulePage = leaguePage('GtSchedulePage')
const GtStandingsPage = leaguePage('GtStandingsPage')
const GtStatsPage = leaguePage('GtStatsPage')
const GtArchivePage = leaguePage('GtArchivePage')
const CupStatsPage = leaguePage('CupStatsPage')
const CupArchivePage = leaguePage('CupArchivePage')
const IndyLandingPage = leaguePage('IndyLandingPage')
const IndyResultsPage = leaguePage('IndyResultsPage')
const IndySchedulePage = leaguePage('IndySchedulePage')
const IndySportingCodePage = leaguePage('IndySportingCodePage')
const IndyStandingsPage = leaguePage('IndyStandingsPage')

const AdminPage = lazy(() => import('./pages/AdminPage').then(module => ({ default: module.AdminPage })))
const IndycarAdminPage = lazy(() => import('./pages/AdminPage').then(module => ({ default: module.IndycarAdminPage })))
const GtAdminPage = lazy(() => import('./pages/GtAdminPage').then(module => ({ default: module.GtAdminPage })))
const CupAdminPage = lazy(() => import('./pages/CupAdminPage').then(module => ({ default: module.CupAdminPage })))
const PartnersAdminPage = lazy(() => import('./pages/PartnersAdminPage').then(module => ({ default: module.PartnersAdminPage })))
const GalleryAdminPage = lazy(() => import('./pages/GalleryAdminPage').then(module => ({ default: module.GalleryAdminPage })))
const SponsorshipAdminPage = lazy(() => import('./pages/SponsorshipAdminPage').then(module => ({ default: module.SponsorshipAdminPage })))
const MemberAdminPage = lazy(() => import('./pages/MemberAdminPage').then(module => ({ default: module.MemberAdminPage })))
const MemberAdminSignIn = lazy(() => import('./pages/MemberAdminPage').then(module => ({ default: module.MemberAdminSignIn })))
const WrappedAdminPage = lazy(() => import('./pages/WrappedAdminPage').then(module => ({ default: module.WrappedAdminPage })))
const GrRxRallyAdminPage = lazy(() => import('./pages/GrRxRallyAdminPage').then(module => ({ default: module.GrRxRallyAdminPage })))

const DriverComparisonPage = lazy(() => import('./pages/DriverComparisonPage').then(module => ({ default: module.DriverComparisonPage })))
const GalleryPage = lazy(() => import('./pages/GalleryPage').then(module => ({ default: module.GalleryPage })))
const PartnersPage = lazy(() => import('./pages/PartnersPage').then(module => ({ default: module.PartnersPage })))
const SchedulePage = lazy(() => import('./pages/SchedulePage').then(module => ({ default: module.SchedulePage })))
const publicHostname = 'www.grassrootsracing.org'
const adminHostname = 'grassrootsracing.org'

function canonicalProductionUrl(location: ReturnType<typeof useLocation>) {
  const { hostname } = window.location
  if (hostname !== publicHostname && hostname !== adminHostname) return null

  if (hostname === publicHostname) return null

  return `https://${publicHostname}${location.pathname}${location.search}${location.hash}`
}

function NavigationBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  const targetUrl = canonicalProductionUrl(location)
  const preserveScroll = Boolean((location.state as { preserveScroll?: boolean } | null)?.preserveScroll)

  useEffect(() => {
    if (targetUrl) window.location.replace(targetUrl)
  }, [targetUrl])

  useEffect(() => {
    if (!targetUrl && !preserveScroll) window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [location.pathname, location.search, preserveScroll, targetUrl])

  // Wait for the canonical origin before rendering routes that call its APIs.
  if (targetUrl) {
    return (
      <main id="main-content" className="container">
        <p role="status">Opening page...</p>
      </main>
    )
  }

  return children
}

const External = ({
  href,
  children,
  className,
  highlightDiscord = true,
}: {
  href: string
  children: React.ReactNode
  className?: string
  highlightDiscord?: boolean
}) => (
  <a
    href={href}
    className={[className, highlightDiscord && href === externalLinks.discord ? 'discord-button' : '']
      .filter(Boolean)
      .join(' ')}
    target="_blank"
    rel="noreferrer"
  >
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
)

const secondaryLinks = navigation.filter(item => item.secondary)

function MoreNavigation() {
  const { pathname } = useLocation()
  const [expanded, setExpanded] = useState(false)
  const group = useRef<HTMLLIElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const current = secondaryLinks.some(item => pathname === item.href)

  useEffect(() => {
    if (!expanded) return
    function outside(event: PointerEvent) {
      if (!group.current?.contains(event.target as Node)) setExpanded(false)
    }
    const trigger = button.current
    if (trigger?.matches(':focus-visible')) group.current?.querySelector('a')?.focus()
    const observer = new ResizeObserver(() => {
      if (!trigger?.getClientRects().length) setExpanded(false)
    })
    if (trigger) observer.observe(trigger)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      observer.disconnect()
    }
  }, [expanded])

  return (
    <li className="nav-more" ref={group}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' && event.target === button.current) {
          event.preventDefault()
          if (expanded) group.current?.querySelector('a')?.focus()
          else setExpanded(true)
        }
        if (expanded && event.key === 'Escape') {
          setExpanded(false)
          button.current?.focus()
        }
      }}
    >
      <button ref={button} type="button" aria-expanded={expanded} aria-controls="more-navigation"
        className={current ? 'is-current-section' : undefined}
        onClick={() => setExpanded(!expanded)}>
        More <span className="nav-chevron" aria-hidden="true" />
      </button>
      <ul className="dropdown" id="more-navigation" hidden={!expanded}>
        {expanded && secondaryLinks.map(item => (
          <li key={item.href}><NavLink to={item.href} end onClick={() => setExpanded(false)}>{item.label}</NavLink></li>
        ))}
        {expanded && <li className="nav-more__wrapped"><NavLink to="/wrapped" onClick={() => setExpanded(false)}>Wrapped</NavLink></li>}
      </ul>
    </li>
  )
}

function WrappedLink() {
  return (
    <NavLink className="wrapped-header-link" to="/wrapped">
      <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true" fill="currentColor">
        <path d="M1 0h1v14H1zM3 1h3v3H3zm6 0h3v3H9zM6 4h3v3H6zm6 0h3v3h-3zM3 7h3v3H3zm6 0h3v3H9z" />
      </svg>
      Wrapped
    </NavLink>
  )
}

function Header({ member }: { member: MemberProfile | null | undefined }) {
  const { isActive } = useLeagueStatus()
  const activeNavigation = navigation.filter(({ league }) => !league || isActive(league))
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null)
  const [dismissedGroup, setDismissedGroup] = useState<string | null>(null)
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = header.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--header-height', element.offsetHeight + 'px')
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const drawer = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeMenu = () => {
    setOpen(false)
    setExpandedGroup(null)
  }
  const closeDesktopMenu = (event: React.MouseEvent<HTMLAnchorElement>) => {
    closeMenu()
    if (event.detail > 0) event.currentTarget.blur()
  }
  const groupIsActive = (href: string, items?: { href: string }[]) =>
    location.pathname === href || items?.some((item) => location.pathname === item.href || location.pathname.startsWith(item.href + '/'))

  useEffect(() => {
    if (!open) return
    const panel = drawer.current
    const toggle = menuButton.current
    const links = () => [...(panel?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled)') ?? [])]
      .filter(control => control.getClientRects().length > 0)
    links()[0]?.focus({ preventScroll: true })
    function dismiss() {
      setOpen(false)
      setExpandedGroup(null)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        dismiss()
        toggle?.focus({ preventScroll: true })
      }
      if (event.key !== 'Tab') return
      const controls = links()
      const first = controls[0]
      const last = controls.at(-1)
      if (document.activeElement === toggle || (event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault()
        const next = document.activeElement === toggle ? (event.shiftKey ? last : first) : toggle
        next?.focus()
      }
    }
    function outside(event: PointerEvent) {
      if (!panel?.contains(event.target as Node) && !toggle?.contains(event.target as Node)) dismiss()
    }
    // Follow the actual drawer breakpoint, including changes to the user's text size.
    const layout = new ResizeObserver(() => {
      if (!toggle?.getClientRects().length) dismiss()
    })
    if (toggle) layout.observe(toggle)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', handleKey)
    window.addEventListener('popstate', dismiss)
    return () => {
      layout.disconnect()
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', handleKey)
      window.removeEventListener('popstate', dismiss)
    }
  }, [open])

  useEffect(() => {
    document.body.classList.toggle('mobile-nav-open', open)
    return () => document.body.classList.remove('mobile-nav-open')
  }, [open])
  return (
    <header ref={header} className="site-header">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <div className="header-inner">
        <div className="header-brand-group">
          <NavLink className="brand" to="/" aria-label="Grassroots Racing home">
            <img src="/assets/branding/grr-logo.webp" alt="Grassroots Racing" />
          </NavLink>
          <WrappedLink />
        </div>
        <nav
          id="main-navigation"
          ref={drawer}
          className={open ? 'main-nav is-open' : 'main-nav'}
          aria-label="Primary"
        >
          <div className="mobile-nav-heading">
            <strong>Navigation</strong>
            <button type="button" onClick={closeMenu} aria-label="Close menu">Close</button>
          </div>
          <ul className="desktop-nav-list" data-leagues={activeNavigation.filter(item => item.league).length}>
            {activeNavigation.filter(g => g.href !== externalLinks.discord).map((g) => (
              <li className={g.items ? 'nav-group' : g.secondary ? 'nav-secondary' : undefined} key={g.label}
                data-dismissed={dismissedGroup === g.label || undefined}
                onPointerEnter={() => setDismissedGroup(null)}
                onFocus={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDismissedGroup(null)
                }}
                onKeyDown={(event) => {
                  if (g.items && event.key === 'Escape') {
                    setDismissedGroup(g.label)
                    event.currentTarget.querySelector('a')?.focus()
                  }
                }}>
                <NavLink
                  className={groupIsActive(g.href, g.items) ? 'is-current-section' : undefined}
                  to={g.href} end
                  onClick={closeDesktopMenu}
                >
                  {g.label}
                  {g.items && <span className="nav-chevron" aria-hidden="true" />}
                </NavLink>
                {g.items && (
                  <ul className="dropdown">
                    {g.items.map((i) => (
                      <li key={i.href}>
                        <NavLink to={i.href} end={i.href === '/grrx-rally'} onClick={closeDesktopMenu}>
                          {i.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            <MoreNavigation key={location.pathname} />
            <li className="nav-wrapped"><WrappedLink /></li>
            <li className="nav-discord">
              <a className="discord-button" href={externalLinks.discord}>Discord</a>
            </li>
          </ul>
          <ul className="mobile-nav-list">
            {activeNavigation.map((group) => {
              const expanded = expandedGroup === group.label
              return (
                <li className={group.items ? 'mobile-nav-group' : ''} key={`mobile-${group.label}`}>
                  <div className="mobile-nav-row">
                    <NavLink
                      className={group.href === externalLinks.discord ? 'discord-button' : groupIsActive(group.href, group.items) ? 'is-current-section' : undefined}
                      to={group.href} end
                      onClick={closeMenu}
                    >
                      {group.label}
                    </NavLink>
                    {group.items && (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${group.label} links`}
                        onClick={() => setExpandedGroup(expanded ? null : group.label)}
                      >
                        <span aria-hidden="true">{expanded ? `\u2212` : '+'}</span>
                      </button>
                    )}
                  </div>
                  {group.items && expanded && (
                    <ul className="mobile-nav-submenu">
                      {group.items.map((item) => (
                        <li key={`mobile-${item.href}`}>
                          <NavLink to={item.href} end={item.href === '/grrx-rally'} onClick={closeMenu}>
                            {item.label}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
          <MemberNavigation key={String(open)} member={member} placement="mobile" onNavigate={closeMenu} />
        </nav>
        {!isPagesPreview(window.location.hostname) && <MemberNavigation member={member} placement="desktop" />}
        <button
          className="menu-toggle"
          ref={menuButton}
          type="button"
          aria-expanded={open}
          aria-controls="main-navigation"
          onClick={() => setOpen(!open)}
        >
          <span className="menu-toggle__icon" aria-hidden="true"><i /><i /><i /></span>
          <span className="menu-toggle__label" aria-hidden="true">{open ? 'Close' : 'Menu'}</span>
          <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
        </button>
      </div>
    </header>
  )
}
function Footer({ showAdmin }: { showAdmin: boolean }) {
  const rallyActive = useLeagueStatus().isActive('grrx-rally')
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <img src="/assets/branding/grr-logo.webp" alt="" />
        <div>
          <strong>Grassroots Racing</strong>
          <p>Free-to-Enter iRacing Leagues by Sim Racers, For Sim Racers</p>
        </div>
        <nav aria-label="Footer">
          <Link to="/">Home</Link>
          <Link to="/schedule">Schedule</Link>
          <Link to="/gallery">Gallery</Link>
          <Link to="/partners">Partners</Link>
          <Link to="/privacy">Account Privacy</Link>
          <Link to="/driver-history">Driver Search</Link>
          <External href={externalLinks.discord} highlightDiscord={false}>Discord</External>
          <External href={externalLinks.twitch}>Cup on Twitch</External>
          <External href={externalLinks.youtube}>GT on YouTube</External>
          {rallyActive && <Link to="/grrx-rally">GRRx Rally</Link>}
          <External href={externalLinks.merchandise}>Merch</External>
          {showAdmin && <Link to="/admin">Admin</Link>}
        </nav>
      </div>
      <p className="copyright">Grassroots Racing © 2026. Website software developed and owned by Corey Mason Knoedler and licensed for use by Grassroots Racing. GRR names, logos, racing content, and other GRR-owned materials remain the property of their respective owners.</p>
    </footer>
  )
}
function League({
  league,
  title,
  href,
  image,
  alt,
  leaders,
  countdown,
}: {
  league: GalleryLeague
  title: string
  href: string
  image?: string
  alt: string
  leaders: React.ReactNode
  countdown: React.ReactNode
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const [photo, setPhoto] = useState<GalleryPhoto | null>(null)

  useEffect(() => {
    let active = true
    loadHomeShowcase(league)
      .then((photos) => {
        if (active) setPhoto(selectAuthorBalancedPhotos(photos, 1)[0] ?? null)
      })
      .catch(() => {
        if (active) setPhoto(null)
      })
    return () => {
      active = false
    }
  }, [league])

  return (
    <article className="league-panel">
      {photo?.imageUrl || (image && !imageFailed) ? <img
        src={photo?.imageUrl || image}
        alt={photo ? `${alt} — photo by ${photo.photographer}` : alt}
        loading="lazy"
        onError={() => {
          if (photo) setPhoto(null)
          else setImageFailed(true)
        }}
      /> : <div className="league-panel__text-art" aria-hidden="true" />}
      <div className="league-panel__content">
        <h2><span>{title.split(' - ')[0]}</span> <small>{title.split(' - ')[1]}</small></h2>
        {leaders}
        {countdown}
        <Link className="button" to={href}>
          Explore the league<span className="sr-only"> {alt}</span><span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  )
}
const cupLeaderSource = [{ loader: cupStandings }]
const rallyLeaderSource = [{ loader: grrxStandings }]
const indyLeaderSource = [{ loader: indyStandings }]

function GtChampionshipLeaders() {
  const classes = useGtSeasonClasses()
  const sources = useMemo(() => classes?.map(item => ({ label: item.label, loader: gtStandings(item.key) })), [classes])
  return sources?.length ? <ChampionshipLeaders sources={sources} /> :
    <p className="championship-leaders" role="status">{classes ? 'No classes listed for this season.' : 'Loading standings…'}</p>
}

function Home({ member }: { member: boolean }) {
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReducedMotion(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const { isActive } = useLeagueStatus()
  return (
    <>
      <section className="hero" aria-labelledby="home-title">
        {!reducedMotion && <video autoPlay muted loop playsInline preload="metadata" aria-hidden="true">
          <source src={currentSiteAssets.heroVideo} type="video/mp4" />
        </video>}
        <div className="hero-overlay">
          <div className="container">
            <div className="hero__content">
              <div>
                <p className="welcome">Welcome to Grassroots Racing</p>
                <h1 id="home-title" tabIndex={-1}>Free-to-enter iRacing leagues <span>by sim racers, for sim racers</span></h1>
              </div>
              <HomeStats />
            </div>
            <div className="hero-actions">
              <External className="button" href={externalLinks.discord}>
                Join our Discord
              </External>
              <External className="button button--outline" href={externalLinks.twitch}>
                Watch Cup on Twitch
              </External>
              <External className="button button--outline" href={externalLinks.youtube}>
                Watch GT on YouTube
              </External>
            </div>
          </div>
        </div>
      </section>
      <section className="league-grid" aria-label="Grassroots Racing leagues">
        {isActive('cup') && <League
          league="cup"
          title="GRR Cup Series - Monday Nights"
          href="/pages/grr-cup-series"
          image="/assets/home/cup-series.webp"
          alt="GRR Cup Series racing"
          leaders={<ChampionshipLeaders sources={cupLeaderSource} />}
          countdown={<LeagueCountdown loader={cupSchedule} />}
        />}
        {isActive('gt') && <League
          league="gt"
          title="GRR GT League - Tuesday Nights"
          href="/pages/gt-league"
          image="/assets/home/gt-league.webp"
          alt="GRR GT League racing"
          leaders={<GtChampionshipLeaders />}
          countdown={<LeagueCountdown loader={gtSchedule} />}
        />}
        {isActive('indycar') && <League
          league="indycar"
          title="GRR IndyCar League - Sunday Nights"
          href="/pages/indycar"
          image="/assets/home/indycar.webp"
          alt="GRR IndyCar League racing"
          leaders={<ChampionshipLeaders sources={indyLeaderSource} />}
          countdown={<LeagueCountdown loader={indySchedule} />}
        />}
        {isActive('grrx-rally') && <League
          league="grrx-rally"
          title="GRRx Rally - Thursday Nights"
          href="/grrx-rally"
          alt="GRRx Rally"
          leaders={<ChampionshipLeaders sources={rallyLeaderSource} />}
          countdown={<LeagueCountdown loader={grrxSchedule} leagueLabel="GRRx Rally" />}
        />}
      </section>
      <section className="home-race-section section">
        <div className="container home-race-callout">
          <div>
            <p className="eyebrow">Join Grassroots Racing</p>
            <h2>Register to race for free in our Discord</h2>
          </div>
          <External className="button discord-button" href={externalLinks.discord}>
            GRR Discord
          </External>
        </div>
      </section>
      <HomeWrapped member={member} />
      <HomeGallery />
      <section className="donation-section section">
        <div className="container donation-callout">
          <div>
            <p className="eyebrow">Support the leagues</p>
            <h2>Support GRR!</h2>
            <p>
              GRR is committed to being free for all to enjoy! Donations help fund league
              broadcasts, hosting, and other expenses.
            </p>
            <p>
              Donations are OPTIONAL and not required in any way to enjoy GRR Leagues. All proceeds
              from donations go directly to supporting GRR Leagues.
            </p>
          </div>
          <div className="donation-callout__actions">
            <Link className="button button--light" to="/donate">
              Donate
            </Link>
            <Link className="button button--outline-light" to="/donate#sponsor-a-race">
              Sponsor a Race
            </Link>
          </div>
        </div>
      </section>
      <section className="section merch-section">
        <div className="container section-heading">
          <p className="eyebrow">Fourthwall storefront</p>
          <h2>Merch</h2>
          <External className="button" href={externalLinks.merchandise}>
            View all
          </External>
        </div>
      </section>
      {/* TODO(content): Restore additional copy only after it is verified on the live site. */}
    </>
  )
}
function SponsorRaceForm() {
  const location = useLocation()
  const [open, setOpen] = useState(location.hash === '#sponsor-a-race')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [challengeVersion, setChallengeVersion] = useState(0)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || !turnstileToken) return
    const formElement = event.currentTarget
    setBusy(true)
    setStatus('')
    setError('')
    const form = new FormData(formElement)
    form.set('cf-turnstile-response', turnstileToken)
    try {
      const response = await fetch('/api/sponsorship', { method: 'POST', body: form })
      const payload = (await response.json().catch(() => ({}))) as { message?: string; error?: string }
      if (!response.ok) throw new Error(payload.error || 'Your sponsorship request could not be sent.')
      setStatus(payload.message || 'Thanks! Your sponsorship request has been sent to GRR.')
      formElement.reset()
    } catch (reason) {
      setError(reason instanceof TypeError ? 'Check your connection and try sending the request again.' :
        reason instanceof Error ? reason.message : 'Your sponsorship request could not be sent.')
    } finally {
      setTurnstileToken('')
      setChallengeVersion((current) => current + 1)
      setBusy(false)
    }
  }

  return (
    <section className="sponsor-card" id="sponsor-a-race" aria-labelledby="sponsor-title">
      <div className="sponsor-card__heading">
        <div>
          <p className="eyebrow">Put your brand on race night</p>
          <h2 id="sponsor-title">Sponsor a Race</h2>
          <p>Tell us what you have in mind. This is an inquiry, not a payment or commitment.</p>
        </div>
        {!open && (
          <button className="button" type="button" onClick={() => setOpen(true)} aria-expanded="false">
            Start a Sponsorship Request
          </button>
        )}
      </div>
      {open && (
        <form className="sponsor-form" onSubmit={(event) => void submit(event)}>
          <div className="sponsor-form__grid">
            <label>
              Your name
              <input name="name" required minLength={2} maxLength={80} autoComplete="name" />
            </label>
            <label>
              Email
              <input name="email" type="email" required maxLength={160} autoComplete="email" />
            </label>
            <label>
              Brand or company
              <input name="brand" required minLength={2} maxLength={100} autoComplete="organization" />
            </label>
            <label>
              <span className="sponsor-form__label">Brand website <small>(optional)</small></span>
              <input name="brandWebsite" type="url" maxLength={300} placeholder="https://" inputMode="url" />
            </label>
            <label>
              League
              <select name="league" required defaultValue="">
                <option value="" disabled>Select a league</option>
                <option value="Cup Series">Cup Series</option>
                <option value="GT League">GT League</option>
                <option value="IndyCar">IndyCar</option>
                <option value="Any league">Any league</option>
              </select>
            </label>
            <label>
              Race or event
              <input name="race" required minLength={2} maxLength={140} placeholder="Race name, track, or date" />
            </label>
            <label className="sponsor-form__wide">
              Sponsorship bid (USD)
              <input name="bid" required maxLength={40} placeholder="$ amount or proposed range" inputMode="decimal" />
            </label>
            <label className="sponsor-form__wide">
              About the brand and sponsorship
              <textarea name="brandInfo" required minLength={20} maxLength={2000} rows={6} placeholder="Tell us about the brand, what you would like included, and any goals or timing we should know about." />
            </label>
            <label className="sponsor-form__wide sponsor-file-picker">
              Brand logos
              <input name="logos" type="file" multiple required accept="image/jpeg,image/png,image/webp" />
              <span>Attach up to 3 JPEG, PNG, or WebP files. 8 MB total.</span>
            </label>
          </div>
          <label className="sponsor-honeypot" aria-hidden="true">
            Company URL
            <input name="companyUrl" tabIndex={-1} autoComplete="off" />
          </label>
          <TurnstileWidget key={challengeVersion} action="sponsorship_inquiry" unavailableMessage="Sponsorship requests are temporarily unavailable." onToken={setTurnstileToken} />
          <div className="sponsor-form__actions">
            <button className="button" type="submit" disabled={busy || !turnstileToken}>
              {busy ? 'Sending Request...' : 'Send Sponsorship Request'}
            </button>
            <button className="button button--ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
              Close
            </button>
          </div>
        </form>
      )}
      {status && <p className="sponsor-notice sponsor-notice--success" role="status">{status}</p>}
      {error && <p className="sponsor-notice sponsor-notice--error" role="alert">{error}</p>}
    </section>
  )
}

function DonatePage() {
  return (
    <div className="donate-page">
      <section className="page-hero page-hero--compact" aria-labelledby="donate-title">
        <div className="container">
          <p className="eyebrow">Support the leagues</p>
          <h1 id="donate-title">Support GRR</h1>
          <p>Help keep Grassroots Racing free for every driver.</p>
        </div>
      </section>
      <section className="section">
        <div className="container donate-page__content">
          <div className="donate-page__intro">
            <h2>Every dollar supports GRR</h2>
            <p>
              GRR is committed to being free for all to enjoy! Donations help fund our league
              broadcasts, hosting, and other expenses.
            </p>
            <p>
              Donations are <strong>optional</strong> and not required in any way to enjoy GRR
              Leagues. Every dollar donated goes directly to supporting GRR Leagues.
            </p>
          </div>
          <div className="donate-options" aria-label="Donation options">
            <article className="donate-option">
              <p className="eyebrow">Cash App</p>
              <h2>$coreykno</h2>
              <External className="button" href="https://cash.app/$coreykno">
                Donate with Cash App
              </External>
            </article>
            <article className="donate-option">
              <p className="eyebrow">Venmo</p>
              <h2>@Corey-Knoedler</h2>
              <External className="button" href="https://venmo.com/u/Corey-Knoedler">
                Donate with Venmo
              </External>
            </article>
          </div>
          <SponsorRaceForm />
        </div>
      </section>
    </div>
  )
}
function Missing() {
  return (
    <section className="not-found container">
      <p className="eyebrow">404</p>
      <h1>Page not found.</h1>
      <p>The page you requested is not available.</p>
      <Link className="button" to="/">
        Go Back Home
      </Link>
    </section>
  )
}
function LegacyLeaguePage() {
  const { pathname, search } = useLocation()
  const destination = legacyDestination(pathname, search)
  return destination ? <Navigate to={destination} replace /> : <Missing />
}

function SiteApp() {
  const member = useMemberProfile(!isPagesPreview(window.location.hostname))
  return (
    <>
      <Seo />
      <Header member={member} />
      <SponsorMarquee />
      <SimpaticoSplash />
      <main id="main-content" tabIndex={-1}>
        <PageBoundary>
        <Routes>
          <Route index element={<Home member={Boolean(member)} />} />
          <Route path="wrapped" element={<WrappedIndex />} />
          <Route path="wrapped/:year" element={<WrappedPersonal />} />
          <Route path="wrapped/:year/community" element={<WrappedPublic community />} />
          <Route path="wrapped/:year/driver/:slug" element={<WrappedPublic />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="donate" element={<DonatePage />} />
          <Route path="pages/grr-cup-series" element={<CupLandingPage />} />
          <Route path="pages/cup-series-sporting-code" element={<CupSportingCodePage />} />
          <Route path="pages/cupstandings" element={<CupStandingsPage />} />
          <Route path="pages/cup-series-schedule" element={<CupSchedulePage />} />
          <Route path="pages/cup-latest-race-results" element={<CupResultsPage />} />
          <Route path="pages/cup-stats" element={<CupStatsPage />} />
          <Route path="pages/cup-archive" element={<CupArchivePage />} />
          <Route path="pages/broadcast" element={<CupBroadcastPage />} />
          <Route path="pages/gt-broadcast" element={<GtBroadcastPage />} />
          <Route path="pages/gt-league" element={<GtLandingPage />} />
          <Route path="pages/gt-rules" element={<GtRulesPage />} />
          <Route path="pages/gt-schedule" element={<GtSchedulePage />} />
          <Route path="pages/gt-standings" element={<GtStandingsPage />} />
          <Route path="pages/gt-league-team-standings" element={<LegacyLeaguePage />} />
          <Route path="pages/gt-team-standings" element={<LegacyLeaguePage />} />
          <Route path="pages/gt-stewarding/:id?" element={<StewardingPage />} />
          <Route path="pages/gt-race-results" element={<GtResultsPage />} />
          <Route path="pages/gt-stats" element={<GtStatsPage />} />
          <Route path="pages/gt-records" element={<LegacyLeaguePage />} />
          <Route path="pages/gt-archive" element={<GtArchivePage />} />
          <Route path="pages/indycar" element={<IndyLandingPage />} />
          <Route path="pages/indycar-sporting-code" element={<IndySportingCodePage />} />
          <Route path="pages/indycar-standings" element={<IndyStandingsPage />} />
          <Route path="pages/indycar-schedule" element={<IndySchedulePage />} />
          <Route path="pages/indycar-results" element={<IndyResultsPage />} />
          <Route path="grrx-rally" element={<GrRxRallyHomePage />} />
          <Route path="grrx-rally/rules" element={<GrRxRallyRulesPage />} />
          <Route path="grrx-rally/schedule" element={<GrRxRallySchedulePage />} />
          <Route path="grrx-rally/standings" element={<GrRxRallyStandingsPage />} />
          <Route path="grrx-rally/results" element={<GrRxRallyResultsPage />} />
          <Route path="gallery" element={<GalleryPage />} />
          <Route path="partners" element={<PartnersPage />} />
          <Route path="driver-comparison" element={<DriverComparisonPage />} />
          <Route path="driver-profile" element={<DriverProfilePage />} />
          <Route path="driver-history" element={<DriverComparisonPage />} />
          <Route path="my-grr" element={<MemberPage key="dashboard" />} />
          <Route path="my-grr/settings" element={<MemberPage key="settings" accountSettings />} />
          <Route path="privacy" element={<AccountPrivacyPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="admin/accounts" element={<MemberAdminPage />} />
          <Route path="admin/wrapped" element={<WrappedAdminPage />} />
          <Route path="admin/sign-in" element={<MemberAdminSignIn />} />
          <Route path="admin/indycar/:tool?" element={<IndycarAdminPage />} />
          <Route path="admin/grrx-rally/:tool?" element={<GrRxRallyAdminPage />} />
          <Route path="admin/cup/:tool?" element={<CupAdminPage />} />
          <Route path="admin/gt/:tool?" element={<GtAdminPage />} />
          <Route path="admin/gallery" element={<GalleryAdminPage />} />
          <Route path="admin/partners" element={<PartnersAdminPage />} />
          <Route path="admin/sponsorships" element={<SponsorshipAdminPage />} />
          <Route path="*" element={<Missing />} />
        </Routes>
        </PageBoundary>
      </main>
      <Footer showAdmin={member?.admin === true} />
    </>
  )
}

export function App() {
  return (
    <NavigationBoundary>
      <LeagueStatusProvider>
        <SiteApp />
      </LeagueStatusProvider>
    </NavigationBoundary>
  )
}
