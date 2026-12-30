import { useRef, useState } from 'react'

export function useAdminSave() {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState('')

  async function runSave(save: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setSaveError('')
    try {
      await save()
    } catch (error) {
      setSaveError(error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError) ? error.message :
        'Could not confirm the save. Check your connection and try again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { busy, saveError, runSave }
}
