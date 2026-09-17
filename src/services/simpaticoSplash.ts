export const simpaticoSeenKey = 'grr:simpatico-splash:tab-seen'

// One gate per document; sessionStorage retains the claim only within this tab.
export function createSplashGate(initialPath: string) {
  let attempted = false
  return (currentPath: string, storage: () => Pick<Storage, 'getItem' | 'setItem'>) => {
    if (attempted || !initialPath || currentPath !== initialPath) return false
    attempted = true
    try {
      const persistent = storage()
      if (persistent.getItem(simpaticoSeenKey) !== null) return false
      persistent.setItem(simpaticoSeenKey, '1')
      return persistent.getItem(simpaticoSeenKey) === '1'
    } catch {
      return false
    }
  }
}

export const claimSplash = createSplashGate(typeof window === 'undefined' ? '' : window.location.pathname)
