import { useEffect, useState } from 'react'
import type { ComparisonDataset } from '../types/driverComparison'
import { loadDriverComparisonData } from './driverComparison'

export function useMemberDriverHistory(hasLinks: boolean) {
  const [history, setHistory] = useState<ComparisonDataset | 'unavailable'>()

  useEffect(() => {
    if (!hasLinks) return
    const controller = new AbortController()
    void loadDriverComparisonData(controller.signal)
      .then((dataset) => { if (!controller.signal.aborted) setHistory(dataset) })
      .catch(() => { if (!controller.signal.aborted) setHistory('unavailable') })
    return () => controller.abort()
  }, [hasLinks])

  return history
}
