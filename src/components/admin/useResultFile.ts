import { useRef, useState } from 'react'

// The chosen filename, raw audit source and preview must describe the same file.
export function useResultFile() {
  const fileInput = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [fileError, setFileError] = useState('')

  async function readFile(input: HTMLInputElement, reset: () => void, preview: (payload: unknown, filename: string) => void) {
    const file = input.files?.[0]
    if (reading || !file) return
    reset()
    setReading(true)
    setFileError('')
    try {
      preview(JSON.parse(await file.text()), file.name)
    } catch (reason) {
      input.value = ''
      reset()
      setFileError(reason instanceof SyntaxError ? 'Invalid JSON. Choose the original iRacing results file.'
        : reason instanceof Error && !(reason instanceof DOMException || reason instanceof TypeError)
          ? reason.message : 'Could not read the results file. Choose it again.')
    } finally {
      setReading(false)
    }
  }
  function clearFile() {
    if (fileInput.current) fileInput.current.value = ''
  }
  return { reading, fileError, readFile, fileInput, clearFile }
}
