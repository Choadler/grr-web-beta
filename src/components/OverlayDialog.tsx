import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react'

type Props = Pick<ComponentPropsWithoutRef<'dialog'>, 'children' | 'aria-label' | 'aria-labelledby' | 'className' | 'onKeyDown'> & {
  onDismiss: () => void
}

export function OverlayDialog({ onDismiss, ...props }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const trigger = document.activeElement
    element.showModal()
    document.body.classList.add('has-overlay-dialog')
    return () => {
      element.close()
      document.body.classList.remove('has-overlay-dialog')
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  return <dialog {...props} ref={dialog} onCancel={event => { event.preventDefault(); onDismiss() }}
    onMouseDown={event => { if (event.target === event.currentTarget) onDismiss() }} />
}
