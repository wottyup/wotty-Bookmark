// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { LibrarySiteIcon } from './LibrarySiteIcon'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExplorerBookmarkItem, type ExplorerBookmarkHandlers } from './ExplorerBookmarkItem'
import { createExplorerSelectionStore } from './explorer-selection-store'

vi.mock('./LibrarySiteIcon', () => ({
  LibrarySiteIcon: vi.fn(() => <svg data-bookmark-icon />),
}))

let host: HTMLDivElement, root: Root
const bookmarks = ['a', 'b', 'c'].map(id => ({ id, title: id, url: `https://${id}.test`, parentId: 'bar', folderPath: '收藏夹栏' }))
const handlers = { current: {} as ExplorerBookmarkHandlers }
let selection: ReturnType<typeof createExplorerSelectionStore>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  selection = createExplorerSelectionStore()
  handlers.current = { select: vi.fn(), toggle: vi.fn(), dragStart: vi.fn(), dragEnd: vi.fn(), dragOver: vi.fn(), dragLeave: vi.fn(), drop: vi.fn(), step: vi.fn(), contextMenu: vi.fn(), remove: vi.fn() }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

function render(selected = new Set<string>(), layout: 'grid' | 'list' = 'grid', moving = false) {
  act(() => {
    selection.update(selected)
    root.render(<>{bookmarks.map((bookmark, index) => <ExplorerBookmarkItem key={bookmark.id} bookmark={bookmark} layout={layout} selection={selection} moving={moving} sortDisabled={moving} filtering={false} first={index === 0} last={index === bookmarks.length - 1} dragging={false} dropPlacement={null} handlers={handlers} />)}</>)
  })
}

it.each(['grid', 'list'] as const)('only renders the changed bookmark while selecting in %s view', layout => {
  render(new Set(), layout)
  expect(LibrarySiteIcon).toHaveBeenCalledTimes(3)
  vi.mocked(LibrarySiteIcon).mockClear()
  render(new Set(['b']), layout)
  expect(LibrarySiteIcon).toHaveBeenCalledTimes(1)
  expect(host.querySelector('[data-explorer-id="b"] input')).toHaveProperty('checked', true)
  vi.mocked(LibrarySiteIcon).mockClear()
  render(new Set(['a', 'b']), layout)
  expect(LibrarySiteIcon).toHaveBeenCalledTimes(1)
  expect(host.querySelectorAll('input:checked')).toHaveLength(2)
})

it('uses current handlers even when the item did not need to render again', () => {
  render()
  const oldToggle = handlers.current.toggle
  handlers.current = { ...handlers.current, toggle: vi.fn() }
  act(() => host.querySelector<HTMLInputElement>('[data-explorer-id="a"] input')!.click())
  expect(oldToggle).not.toHaveBeenCalled()
  expect(handlers.current.toggle).toHaveBeenCalledWith('a', expect.any(MouseEvent))
})

it('still updates all items when the operation or layout changes', () => {
  render()
  render(new Set(), 'list', true)
  expect(host.querySelectorAll('.explorer-bookmark-row')).toHaveLength(3)
  expect(host.querySelectorAll('input:disabled')).toHaveLength(3)
  expect(host.querySelectorAll('[draggable="false"].explorer-bookmark-row')).toHaveLength(3)
})
