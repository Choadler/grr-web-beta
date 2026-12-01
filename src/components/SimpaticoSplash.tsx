import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { claimSplash } from '../services/simpaticoSplash'
import { loadSponsorPopup } from '../services/sponsorPopup'

export function SimpaticoSplash() {
  const location = useLocation()
  const [enabled, setEnabled] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const initialLocation = useRef(location)
  const claimed = useRef<boolean | null>(null)
  const dismissRef = useRef<() => void>(() => {})

  useEffect(() => {
    if (location !== initialLocation.current || location.pathname === '/admin' || location.pathname.startsWith('/admin/')) return
    const controller = new AbortController()
    loadSponsorPopup(false, controller.signal).then((value) => {
      if (!controller.signal.aborted) setEnabled(value)
    }).catch(() => {
      // Keep the popup off if the setting cannot be read.
    })
    return () => controller.abort()
  }, [location])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || location !== initialLocation.current || location.pathname !== window.location.pathname) return
    if (claimed.current === null) claimed.current = claimSplash(window.location.pathname, () => window.sessionStorage)
    if (!claimed.current) return

    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = document.getElementById('root')
    const previousInert = root?.inert ?? false
    const body = document.body
    const properties = ['position', 'top', 'left', 'width', 'overflow'] as const
    const saved = properties.map((name) => [name, body.style.getPropertyValue(name), body.style.getPropertyPriority(name)] as const)
    const x = window.scrollX
    const y = window.scrollY
    const route = window.location.href
    let cleaned = false
    const pageHide = () => dismissRef.current()
    const cleanup = (restoreFocus: boolean) => {
      if (cleaned) return
      cleaned = true
      window.removeEventListener('pagehide', pageHide)
      if (root) root.inert = previousInert
      // Avoid native focus restoration into a different route.
      if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) document.activeElement.blur()
      dialog.close()
      for (const [name, value, priority] of saved) body.style.setProperty(name, value, priority)
      if (window.location.href === route) {
        window.scrollTo({ left: x, top: y, behavior: 'instant' })
        if (restoreFocus) {
          const fallback = document.getElementById('main-content')
          const target = previous && previous !== body && previous.isConnected ? previous : fallback
          if (target) {
            const tabIndex = target.getAttribute('tabindex')
            target.setAttribute('tabindex', '-1')
            target.focus({ preventScroll: true })
            if (tabIndex === null) target.removeAttribute('tabindex')
            else target.setAttribute('tabindex', tabIndex)
          }
        }
      }
    }
    dismissRef.current = () => { claimed.current = false; cleanup(true) }
    dialog.showModal()
    if (root) root.inert = true
    body.style.position = 'fixed'
    body.style.top = `-${y}px`
    body.style.left = `-${x}px`
    body.style.width = '100%'
    body.style.overflow = 'hidden'
    dialog.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
    window.addEventListener('pagehide', pageHide)
    return () => {
      cleanup(false)
    }
  }, [enabled, location])

  if (!enabled) return null

  return createPortal(
    <dialog ref={dialogRef} className="simpatico-splash" aria-modal="true" aria-labelledby="simpatico-title"
      onCancel={(event) => { event.preventDefault(); dismissRef.current() }}
      onClick={(event) => { if (event.target === event.currentTarget) dismissRef.current() }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return
        const controls = event.currentTarget.querySelectorAll<HTMLElement>('button, a[href]')
        const first = controls[0], last = controls[controls.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }}>
      <div className="simpatico-splash__panel">
        <button className="simpatico-splash__close" type="button" aria-label="Close sponsor announcement" onClick={() => dismissRef.current()}><span aria-hidden="true">×</span></button>
        <div className="simpatico-splash__content">
          <div className="simpatico-splash__logos">
            <img src="/assets/simpatico/grr.png" alt="Grassroots Racing logo" width="4674" height="1623" />
            <span aria-hidden="true">×</span>
            <img src="/assets/simpatico/simpatico.png" alt="Simpatico Sim Shop logo" width="476" height="375" />
          </div>
          <p className="simpatico-splash__label">#1 League Sponsor</p>
          <h2 id="simpatico-title">Grassroots Racing is happy to announce <span>Simpatico Sim Shop</span> as our #1 League sponsor.</h2>
          <p className="simpatico-splash__discount"><em>5% off with code</em> <strong>GRASSROOTS</strong></p>
          <div className="simpatico-splash__actions">
            <a href="https://www.simpaticosims.com" target="_blank" rel="noopener noreferrer" onClick={() => dismissRef.current()}>Shop www.simpaticosims.com<span className="sr-only"> (opens in a new tab)</span></a>
            <a href="https://discord.gg/grassrootsracing" onClick={() => dismissRef.current()}>Join the Discord</a>
          </div>
          <button type="button" className="simpatico-splash__continue" onClick={() => dismissRef.current()}>Continue to grassrootsracing.org</button>
          <div className="simpatico-splash__footer"><span>For sim racers, by sim racers</span><span aria-hidden="true">•</span><span>SIM RACING FOR ALL</span><span aria-hidden="true">•</span><span>BUY WITH CONFIDENCE</span></div>
        </div>
      </div>
    </dialog>, document.body,
  )
}
