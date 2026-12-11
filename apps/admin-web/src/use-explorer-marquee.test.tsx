// @vitest-environment jsdom
import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMarqueeRect, getMarqueeSelection, useExplorerMarquee } from './use-explorer-marquee'

const items = [
  { id: 'a', left: 30, top: 40, width: 70, height: 50 },
  { id: 'b', left: 140, top: 40, width: 70, height: 50 },
]

describe('marquee selection geometry', () => {
  it('normalizes rectangles drawn in either direction', () => {
    expect(getMarqueeRect({ x: 200, y: 100 }, { x: 20, y: 10 })).toEqual({ left: 20, top: 10, width: 180, height: 90 })
  })

  it('selects partially intersected items but excludes touching edges and empty boxes', () => {
    expect([...getMarqueeSelection({ left: 25, top: 35, width: 10, height: 10 }, items, new Set(), false)]).toEqual(['a'])
    expect([...getMarqueeSelection({ left: 100, top: 40, width: 40, height: 50 }, items, new Set(), false)]).toEqual([])
    expect([...getMarqueeSelection({ left: 40, top: 40, width: 0, height: 50 }, items, new Set(), false)]).toEqual([])
  })

  it('replaces by default and appends only visible original selections with modifiers', () => {
    const rect = { left: 20, top: 20, width: 90, height: 90 }
    expect([...getMarqueeSelection(rect, items, new Set(['b']), false)]).toEqual(['a'])
    const original = new Set(['b', 'hidden'])
    expect([...getMarqueeSelection(rect, items, original, true)]).toEqual(['b', 'a'])
    expect([...getMarqueeSelection({ left: 0, top: 0, width: 10, height: 10 }, items, original, true)]).toEqual(['b'])
    expect([...original]).toEqual(['b', 'hidden'])
  })
})

describe('marquee gesture lifecycle', () => {
  let host: HTMLDivElement, root: Root, container: HTMLDivElement
  let nextFrame: FrameRequestCallback | null
  const selectableIds = new Set(['a', 'b'])
  const onActiveChange = vi.fn(), onSelection = vi.fn()

  function Harness({ scope = 'bar', enabled = true }) {
    const containerRef = useRef<HTMLDivElement>(null)
    const [ids, setIds] = useState(new Set(['b']))
    const marquee = useExplorerMarquee({
      containerRef, enabled, scope, selectableIds, selectedIds: ids, anchorId: 'b', onActiveChange,
      onSelect: (next, anchor) => { onSelection([...next], anchor); setIds(next) },
    })
    return <div ref={containerRef} data-container onPointerDownCapture={marquee.onPointerDown} onClickCapture={marquee.onClickCapture} onClick={event => { if (event.target === event.currentTarget) setIds(new Set()) }}>
      <span data-current>{[...ids].sort().join(',')}</span>
      <div data-explorer-id="a"><a href="https://example.test">A</a></div>
      <div data-explorer-id="b">B</div>
      <div data-explorer-id="root">Protected root</div>
      {marquee.rectangle && <div data-selection-box style={marquee.rectangle} />}
    </div>
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    nextFrame = null
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { nextFrame = callback; return 1 })
    vi.stubGlobal('cancelAnimationFrame', () => { nextFrame = null })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(<Harness />))
    container = host.querySelector('[data-container]')!
    Object.defineProperties(container, { clientWidth: { value: 300 }, clientHeight: { value: 300 } })
    container.getBoundingClientRect = () => ({ left: 0, top: 0, right: 300, bottom: 300, width: 300, height: 300, x: 0, y: 0, toJSON() {} })
    for (const item of [...items, { id: 'root', left: 30, top: 140, width: 70, height: 50 }]) {
      host.querySelector<HTMLElement>(`[data-explorer-id="${item.id}"]`)!.getBoundingClientRect = () => ({ ...item, x: item.left, y: item.top, right: item.left + item.width, bottom: item.top + item.height, toJSON() {} })
    }
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  function pointer(type: string, x: number, y: number, init: MouseEventInit = {}, target: EventTarget = window, pointerType = 'mouse') {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...init })
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: pointerType }, isPrimary: { value: true } })
    act(() => target.dispatchEvent(event))
  }
  function frame() { act(() => { const callback = nextFrame; nextFrame = null; callback?.(0) }) }
  const selected = () => host.querySelector('[data-current]')!.textContent

  it('keeps completed selections when the browser dispatches a click after pointerup', () => {
    pointer('pointerdown', 10, 20, {}, container)
    pointer('pointermove', 110, 110); frame()
    expect(selected()).toBe('a')
    expect(host.querySelector('[data-selection-box]')).not.toBeNull()
    pointer('pointerup', 110, 110)
    act(() => container.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })))
    expect(selected()).toBe('a')
    expect(host.querySelector('[data-selection-box]')).toBeNull()
    expect(onActiveChange.mock.calls).toEqual([[true], [false]])
  })

  it('appends from a frozen starting selection and removes hits when the box shrinks', () => {
    pointer('pointerdown', 10, 20, { ctrlKey: true }, container)
    pointer('pointermove', 110, 210); frame()
    expect(selected()).toBe('a,b')
    pointer('pointermove', 15, 25); frame()
    expect(selected()).toBe('b')
    pointer('pointerup', 15, 25)
    expect(onSelection.mock.calls.every(([ids]) => !ids.includes('root'))).toBe(true)
  })

  it('restores the prior selection on Escape and cancels pending animation work', () => {
    pointer('pointerdown', 10, 20, {}, container)
    pointer('pointermove', 110, 110); frame()
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(selected()).toBe('b')
    expect(host.querySelector('[data-selection-box]')).toBeNull()
    pointer('pointermove', 240, 210); frame()
    expect(selected()).toBe('b')
    expect(onSelection).toHaveBeenLastCalledWith(['b'], 'b')
  })

  it('ignores clicks, touch, right button and starts on items or links', () => {
    pointer('pointerdown', 10, 20, {}, container)
    pointer('pointermove', 12, 22); frame()
    pointer('pointerup', 12, 22)
    pointer('pointerdown', 10, 20, { button: 2 }, container)
    pointer('pointerdown', 10, 20, {}, container, 'touch')
    pointer('pointerdown', 40, 50, {}, host.querySelector('a')!)
    pointer('pointermove', 110, 110); frame()
    expect(selected()).toBe('b')
    expect(onActiveChange).not.toHaveBeenCalled()
  })

  it.each([{ scope: 'another-directory' }, { enabled: false }])('cleans up an active gesture when the context changes: %j', props => {
    pointer('pointerdown', 10, 20, {}, container)
    pointer('pointermove', 110, 110); frame()
    act(() => root.render(<Harness {...props} />))
    expect(host.querySelector('[data-selection-box]')).toBeNull()
    const calls = onSelection.mock.calls.length
    pointer('pointermove', 240, 210); frame()
    expect(onSelection).toHaveBeenCalledTimes(calls)
    expect(onActiveChange).toHaveBeenLastCalledWith(false)
  })
})
