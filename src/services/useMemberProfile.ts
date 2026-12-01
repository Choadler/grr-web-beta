import { useEffect, useState } from 'react'
import { accountRequest } from './memberAccount'
import type { MemberProfile } from './memberAccount'

export function useMemberProfile(enabled: boolean) {
  const [member, setMember] = useState<MemberProfile | null>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    let generation = 0
    const refresh = () => {
      const current = ++generation
      void accountRequest<MemberProfile>('/api/account/session')
        .then((value) => { if (active && generation === current) setMember(value) })
        .catch(() => { if (active && generation === current) setMember(null) })
    }
    refresh()
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 60_000)
    window.addEventListener('grr-session-change', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('grr-session-change', refresh)
    }
  }, [enabled])
  return member
}
