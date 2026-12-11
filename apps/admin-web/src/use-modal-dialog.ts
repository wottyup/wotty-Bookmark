import { useLayoutEffect, useRef } from 'react'

const dialogs: HTMLElement[] = []
const inertElements = new Map<HTMLElement, { count: number; original: boolean }>()
let savedOverflow = ''

/** Shared focus, scroll and background handling, including stacked confirmations. */
export function useModalDialog<T extends HTMLElement = HTMLElement>(open: boolean, onClose: () => void) {
  const dialogRef = useRef<T>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialogs.length === 0) {
      savedOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    dialogs.push(dialog)
    const siblings: HTMLElement[] = []
    let branch: HTMLElement = dialog
    while (branch.parentElement) {
      for (const sibling of branch.parentElement.children) {
        if (!(sibling instanceof HTMLElement) || sibling === branch || sibling.classList.contains('admin-floating-toast-host') || sibling.classList.contains('navigation-scrim')) continue
        const state = inertElements.get(sibling) ?? { count: 0, original: sibling.inert }
        state.count += 1
        inertElements.set(sibling, state)
        sibling.inert = true
        siblings.push(sibling)
      }
      branch = branch.parentElement
      if (branch === document.body) break
    }
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
      .filter((element) => element.getClientRects().length > 0 && !element.closest('[inert]'))
    const initial = dialog.querySelector<HTMLElement>('[data-autofocus]') ?? focusable()[0] ?? dialog
    initial.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogs.at(-1) !== dialog || event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        closeRef.current()
      }
      if (event.key !== 'Tab') return
      const elements = focusable()
      const first = elements[0], last = elements.at(-1)
      if (!first) { event.preventDefault(); dialog.focus(); return }
      if (!dialog.contains(document.activeElement) || (event.shiftKey && document.activeElement === first)) {
        event.preventDefault(); (event.shiftKey ? last : first)?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      dialogs.splice(dialogs.indexOf(dialog), 1)
      for (const sibling of siblings) {
        const state = inertElements.get(sibling)!
        if (--state.count === 0) { sibling.inert = state.original; inertElements.delete(sibling) }
      }
      if (dialogs.length === 0) document.body.style.overflow = savedOverflow
      if (previousFocus?.isConnected && !previousFocus.closest('[inert]')) previousFocus.focus({ preventScroll: true })
    }
  }, [open])
  return dialogRef
}
