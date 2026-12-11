export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'))
}

export function shortcutAction(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'repeat'>, typing: boolean, dialogOpen: boolean) {
  if (event.isComposing || event.repeat || event.altKey) return null
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'k') return dialogOpen ? null : 'search'
  if (typing || dialogOpen || event.ctrlKey || event.metaKey) return null
  if (key === '/' && !event.shiftKey) return 'search'
  if (key === 'n' && !event.shiftKey) return 'create'
  if (key === '?') return 'help'
  return null
}
