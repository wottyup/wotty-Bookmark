import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

type Point = { x: number; y: number }
export type MarqueeRect = { left: number; top: number; width: number; height: number }
type ItemRect = MarqueeRect & { id: string }
type Options = {
  containerRef: RefObject<HTMLDivElement | null>
  enabled: boolean
  scope: string
  selectableIds: ReadonlySet<string>
  selectedIds: ReadonlySet<string>
  anchorId: string | null
  onSelect: (ids: Set<string>, anchorId: string | null) => void
  onActiveChange: (active: boolean) => void
}

export function getMarqueeRect(start: Point, end: Point): MarqueeRect {
  return { left: Math.min(start.x, end.x), top: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) }
}

/** Recompute from the original selection so shrinking a box removes prior hits. */
export function getMarqueeSelection(rect: MarqueeRect, items: readonly ItemRect[], original: ReadonlySet<string>, append: boolean) {
  const available = new Set(items.map(item => item.id))
  const ids = new Set(append ? [...original].filter(id => available.has(id)) : [])
  for (const item of items) {
    if (rect.width > 0 && rect.height > 0 && rect.left < item.left + item.width && rect.left + rect.width > item.left && rect.top < item.top + item.height && rect.top + rect.height > item.top) ids.add(item.id)
  }
  return ids
}

export function useExplorerMarquee(options: Options) {
  const latest = useRef(options)
  latest.current = options
  const cancelRef = useRef<((restore: boolean) => void) | null>(null)
  const suppressClickRef = useRef(false)
  const [rectangle, setRectangle] = useState<MarqueeRect | null>(null)

  useEffect(() => () => cancelRef.current?.(false), [options.scope, options.enabled, options.selectableIds])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    suppressClickRef.current = false
    const config = latest.current
    const container = config.containerRef.current
    if (!container || !config.enabled || event.button !== 0 || event.pointerType !== 'mouse' || !event.isPrimary || cancelRef.current) return
    if ((event.target as Element).closest('[data-explorer-id], button, a, input, label, select, textarea, .explorer-list-head')) return
    const bounds = container.getBoundingClientRect()
    const left = bounds.left + container.clientLeft, top = bounds.top + container.clientTop
    if (event.clientX < left || event.clientX >= left + container.clientWidth || event.clientY < top || event.clientY >= top + container.clientHeight) return

    const origin = { x: event.clientX - left + container.scrollLeft, y: event.clientY - top + container.scrollTop }
    const original = new Set(config.selectedIds), originalAnchor = config.anchorId
    const append = event.ctrlKey || event.metaKey || event.shiftKey
    const items: ItemRect[] = [...container.querySelectorAll<HTMLElement>('[data-explorer-id]')].flatMap(element => {
      const id = element.dataset.explorerId!
      if (!config.selectableIds.has(id)) return []
      const rect = element.getBoundingClientRect()
      return [{ id, left: rect.left - left + container.scrollLeft, top: rect.top - top + container.scrollTop, width: rect.width, height: rect.height }]
    })
    let pointer = { x: event.clientX, y: event.clientY }
    const pointerId = event.pointerId
    let active = false, frame: number | null = null, finished = false
    let previousIds = original, previousRect: MarqueeRect | null = null

    const paint = (autoScroll: boolean) => {
      if (!active || finished) return false
      const viewport = container.getBoundingClientRect()
      const x = viewport.left + container.clientLeft, y = viewport.top + container.clientTop
      const previousTop = container.scrollTop
      if (autoScroll) {
        const margin = Math.min(36, container.clientHeight / 4)
        const distance = pointer.y < y + margin ? pointer.y - y - margin : pointer.y > y + container.clientHeight - margin ? pointer.y - y - container.clientHeight + margin : 0
        container.scrollTop += Math.sign(distance) * Math.min(18, Math.ceil(Math.abs(distance) / 2))
      }
      const endpoint = {
        x: Math.max(0, Math.min(container.clientWidth, pointer.x - x)) + container.scrollLeft,
        y: Math.max(0, Math.min(container.clientHeight, pointer.y - y)) + container.scrollTop,
      }
      const rect = getMarqueeRect(origin, endpoint)
      if (!previousRect || rect.left !== previousRect.left || rect.top !== previousRect.top || rect.width !== previousRect.width || rect.height !== previousRect.height) {
        previousRect = rect
        setRectangle(rect)
      }
      const ids = getMarqueeSelection(rect, items, original, append)
      if (ids.size !== previousIds.size || [...ids].some(id => !previousIds.has(id))) {
        previousIds = ids
        latest.current.onSelect(ids, append && originalAnchor && ids.has(originalAnchor) ? originalAnchor : items.find(item => ids.has(item.id))?.id ?? null)
      }
      return previousTop !== container.scrollTop
    }
    const schedule = () => {
      if (frame !== null || finished || !active) return
      frame = requestAnimationFrame(() => {
        frame = null
        if (paint(true)) schedule()
      })
    }
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      pointer = { x: moveEvent.clientX, y: moveEvent.clientY }
      if (!active && Math.hypot(pointer.x - event.clientX, pointer.y - event.clientY) >= 5) {
        active = true
        latest.current.onActiveChange(true)
      }
      if (active) { moveEvent.preventDefault(); schedule() }
    }
    const finish = (restore: boolean) => {
      if (finished) return
      finished = true
      if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', cancelPointer)
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', blur)
      document.removeEventListener('visibilitychange', visibility)
      container.removeEventListener('scroll', schedule)
      cancelRef.current = null
      if (active) {
        suppressClickRef.current = true
        if (restore) latest.current.onSelect(original, originalAnchor)
        setRectangle(null)
        latest.current.onActiveChange(false)
      }
    }
    const release = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return
      pointer = { x: endEvent.clientX, y: endEvent.clientY }
      paint(false)
      finish(false)
    }
    const cancelPointer = (cancelEvent: PointerEvent) => { if (cancelEvent.pointerId === pointerId) finish(true) }
    const keydown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape') return
      keyEvent.preventDefault()
      keyEvent.stopPropagation()
      finish(true)
    }
    const blur = () => finish(false)
    const visibility = () => { if (document.visibilityState !== 'visible') finish(false) }
    cancelRef.current = finish
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', cancelPointer)
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', blur)
    document.addEventListener('visibilitychange', visibility)
    container.addEventListener('scroll', schedule, { passive: true })
  }, [])

  const onClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current || event.detail === 0) return
    suppressClickRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }, [])

  return { rectangle, onPointerDown, onClickCapture }
}
