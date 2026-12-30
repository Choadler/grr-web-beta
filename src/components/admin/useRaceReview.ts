import { useEffect, useRef, useState } from 'react'

// The editor follows the entire race list. Keep its trigger and heading together
// so keyboard navigation works even when a season has dozens of rounds.
export function useRaceReview() {
  const [selection, setSelection] = useState<{ id: string; trigger: HTMLButtonElement }>()
  const title = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (selection) title.current?.focus()
  }, [selection])

  function openRace(id: string, trigger: HTMLButtonElement) {
    setSelection({ id, trigger })
  }

  function closeRace() {
    // A save can complete after another race was opened.
    setSelection(current => current === selection ? undefined : current)
    if (selection?.trigger.getAttribute('aria-expanded') === 'true') selection.trigger.focus()
  }

  return { viewId: selection?.id, title, openRace, closeRace }
}
