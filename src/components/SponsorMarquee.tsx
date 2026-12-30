import { useLayoutEffect, useRef, useState } from 'react'

const sponsorMessage = 'Simpatico Sim Shop – Proud Sponsor of GRR – Use Code "GRASSROOTS" for 5% off at Checkout'

export function SponsorMarquee() {
  const [paused, setPaused] = useState(false)
  const windowRef = useRef<HTMLSpanElement>(null)
  const messageRef = useRef<HTMLSpanElement>(null)
  const [loop, setLoop] = useState({ copies: 4, seconds: 128 })

  useLayoutEffect(() => {
    const viewport = windowRef.current
    const message = messageRef.current
    if (!viewport || !message) return
    const measure = () => {
      const width = message.getBoundingClientRect().width
      if (!width) return
      const copies = Math.max(1, Math.ceil(viewport.clientWidth / width))
      const seconds = (width * copies) / 30
      setLoop((current) => current.copies === copies && current.seconds === seconds ? current : { copies, seconds })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    observer.observe(message)
    measure()
    return () => observer.disconnect()
  }, [])

  return (
    <aside className="sponsor-marquee" data-paused={paused} aria-label="League sponsor">
      <a className="sponsor-marquee__link" href="https://simpaticosims.com/" target="_blank" rel="noopener noreferrer" aria-label={`${sponsorMessage} (opens in a new tab)`}>
        <span className="sponsor-marquee__window" ref={windowRef}>
          <span className="sponsor-marquee__track" style={{ animationDuration: `${loop.seconds}s` }} aria-hidden="true">
            {[0, 1].map((group) => (
              <span className="sponsor-marquee__group" key={group}>
                {Array.from({ length: loop.copies }, (_, copy) => (
                  <span className="sponsor-marquee__message" key={copy} ref={group === 0 && copy === 0 ? messageRef : undefined}>
                    <img className="sponsor-marquee__logo" src="/assets/simpatico/simpatico-marquee-204.webp" alt="" width="204" height="164" />
                    <strong>Simpatico Sim Shop</strong><span>– Proud Sponsor of GRR –</span>
                    <span>Use Code <strong>"GRASSROOTS"</strong> for 5% off at Checkout</span>
                    <span className="sponsor-marquee__separator">◆</span>
                  </span>
                ))}
              </span>
            ))}
          </span>
        </span>
      </a>
      <button type="button" className="sponsor-marquee__toggle" onClick={() => setPaused(!paused)}
        aria-label={paused ? 'Play sponsor message' : 'Pause sponsor message'}>
        <span aria-hidden="true">{paused ? '▶' : 'Ⅱ'}</span>
      </button>
    </aside>
  )
}
