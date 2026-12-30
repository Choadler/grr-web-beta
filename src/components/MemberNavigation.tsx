import { useLocation } from 'react-router-dom'
import { isPagesPreview } from '../../functions/_shared/siteRoutes.js'
import { wrappedSignIn } from '../services/wrapped'
import { useEffect, useId, useRef, useState } from 'react'
import { accountRequest, adminPanel } from '../services/memberAccount'
import type { MemberProfile } from '../services/memberAccount'

interface MemberNavigationProps {
  member: MemberProfile | null | undefined
  placement: 'mobile' | 'desktop'
  onNavigate?: () => void
}

export function MemberNavigation({ member, placement, onNavigate }: MemberNavigationProps) {
  const [expanded, setExpanded] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const wrappedYear = /^\/wrapped\/(20\d{2})(?:\/|$)/.exec(useLocation().pathname)?.[1]
  const desktop = placement === 'desktop'
  const className = 'member-nav member-nav--' + placement

  useEffect(() => {
    if (!expanded) return
    function dismissOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setExpanded(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [expanded])

  const preview = isPagesPreview(window.location.hostname)
  if (member === undefined && !preview) return <span className={className} aria-hidden="true" />
  if (!member) return (
    <a
      className={className + ' member-nav-signin'}
      href={preview ? undefined : wrappedYear ? wrappedSignIn(Number(wrappedYear)) : '/api/account/auth/start'}
      role={preview ? 'link' : undefined}
      aria-disabled={preview || undefined}
      title={preview ? 'Sign-in is unavailable on this preview' : undefined}
    >
      Sign In
    </a>
  )

  function closeAfterSelection() {
    setExpanded(false)
    onNavigate?.()
  }

  return <div
    className={className + (desktop ? ' nav-group' : '')}
    ref={root}
    onPointerEnter={(event) => { if (desktop && event.pointerType === 'mouse') setExpanded(true) }}
    onPointerLeave={(event) => { if (desktop && event.pointerType === 'mouse') setExpanded(false) }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false) }}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && expanded) {
        event.stopPropagation()
        setExpanded(false)
        trigger.current?.focus()
      }
    }}
  >
    <button className="member-nav-trigger" ref={trigger} type="button" aria-expanded={expanded} aria-controls={panelId} onClick={(event) => {
      const mouse = event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'mouse'
      setExpanded(desktop && mouse ? true : !expanded)
    }}>
      {member.avatar && <img src={member.avatar} width="26" height="26" alt="" onError={event => { event.currentTarget.hidden = true }} referrerPolicy="no-referrer" />}
      <span>My GRR</span>
      <span className="member-nav-chevron" aria-hidden="true">{desktop ? '▾' : expanded ? '−' : '+'}</span>
    </button>
    <ul id={panelId} className={desktop ? 'dropdown member-nav-menu' : 'mobile-nav-submenu member-nav-menu'} hidden={!expanded}>
      <li><a href="/my-grr" onClick={closeAfterSelection}>My GRR</a></li>
      {member.driver && <li><a href={'/driver-profile?' + new URLSearchParams({ name: member.driver })} onClick={closeAfterSelection}>My Driver Profile</a></li>}
      <li><a href="/my-grr/settings" onClick={closeAfterSelection}>Account Settings</a></li>
      {member.admin && <li><a href={adminPanel} onClick={closeAfterSelection}>Admin Panel</a></li>}
      <li><button type="button" onClick={() => {
        closeAfterSelection()
        void accountRequest('/api/account/sign-out', {}).then(() => window.location.assign('/')).catch(() => window.location.assign('/my-grr/settings'))
      }}>Sign Out</button></li>
    </ul>
  </div>
}
