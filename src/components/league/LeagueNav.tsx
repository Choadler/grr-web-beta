import { useEffect, useRef } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

export type LeagueNavItem = { label: string; href: string }

export function LeagueNav({ label, items }: { label: string; items: LeagueNavItem[] }) {
  const { pathname } = useLocation()
  const rail = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const nav = rail.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !active) return
    const reveal = () => {
      const offset = active.getBoundingClientRect().left - nav.getBoundingClientRect().left
      if (offset < 0 || offset + active.offsetWidth > nav.clientWidth) {
        nav.scrollLeft += offset - (nav.clientWidth - active.offsetWidth) / 2
      }
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(nav)
    observer.observe(active)
    return () => observer.disconnect()
  }, [pathname])
  return (
    <nav className="league-nav" aria-label={`${label} navigation`}>
      <div ref={rail} className="container league-nav__inner">
        {items.map((item) => (
          <NavLink key={item.href} to={item.href} end={item.href.split('?')[0] === '/grrx-rally'}>
            {item.label}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
