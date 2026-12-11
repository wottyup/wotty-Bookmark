import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookmarkTree, LibraryNodeOrderGroup } from './api'
import { moveSelectedNodesOneStep } from './category-order'
import { createCategoryOrderSaveQueue } from './category-order-save-queue'

const makeTree = (): BookmarkTree => ({
  status: 'ready', etag: null, version: null,
  folders: [{ id: 'bar', title: 'Bar', position: 0, bookmarkCount: 4, children: [], systemRoot: 'bookmark_bar' }],
  bookmarks: ['a', 'b', 'c', 'd'].map((id, position) => ({ id, position, parentId: 'bar', title: id, url: `https://${id}.test`, folderPath: 'Bar' })),
})
function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function setup(save = vi.fn<(_: LibraryNodeOrderGroup[]) => Promise<unknown>>().mockResolvedValue(undefined)) {
  const onPending = vi.fn(), onSaved = vi.fn(), onError = vi.fn()
  const queue = createCategoryOrderSaveQueue({ save, onPending, onSaved, onError })
  let tree = makeTree()
  const step = (direction: 'up' | 'down', id = 'd') => {
    const next = moveSelectedNodesOneStep(tree, new Set([id]), direction)
    if (next.changedParentIds.size) queue.update(tree, next.tree, next.changedParentIds)
    tree = next.tree
  }
  return { queue, save, onPending, onSaved, onError, step }
}

describe('continuous category order saving', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('coalesces repeated clicks into the final order after the idle delay', async () => {
    const s = setup()
    s.step('up')
    await vi.advanceTimersByTimeAsync(250)
    s.step('up')
    await vi.advanceTimersByTimeAsync(250)
    s.step('up')
    await vi.advanceTimersByTimeAsync(399)
    expect(s.save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(s.save).toHaveBeenCalledExactlyOnceWith([{ parentId: 'bar', originalNodeIds: ['a', 'b', 'c', 'd'], nodeIds: ['d', 'a', 'b', 'c'] }])
    expect(s.onSaved).toHaveBeenCalledOnce()
    expect(s.onPending.mock.calls).toEqual([[true], [false]])
  })

  it('accepts edits during saving and uses the acknowledged order for the next request', async () => {
    const first = deferred(), second = deferred()
    const s = setup(vi.fn<(_: LibraryNodeOrderGroup[]) => Promise<unknown>>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise))
    s.step('up')
    await vi.advanceTimersByTimeAsync(400)
    s.step('up')
    s.step('up')
    await vi.advanceTimersByTimeAsync(400)
    expect(s.save).toHaveBeenCalledTimes(1)
    first.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.save).toHaveBeenNthCalledWith(2, [{ parentId: 'bar', originalNodeIds: ['a', 'b', 'd', 'c'], nodeIds: ['d', 'a', 'b', 'c'] }])
    expect(s.onSaved).not.toHaveBeenCalled()
    second.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.onSaved).toHaveBeenCalledExactlyOnceWith([{ parentId: 'bar', originalNodeIds: ['a', 'b', 'c', 'd'], nodeIds: ['d', 'a', 'b', 'c'] }])
  })

  it('does not write or show a saved notification when direction changes cancel out', async () => {
    const s = setup()
    s.step('up')
    s.step('down')
    await vi.advanceTimersByTimeAsync(400)
    expect(s.save).not.toHaveBeenCalled()
    expect(s.onSaved).not.toHaveBeenCalled()
    expect(s.onPending).toHaveBeenLastCalledWith(false)
  })

  it('restores the initial order if the user reverses a move during its request', async () => {
    const first = deferred()
    const s = setup(vi.fn<(_: LibraryNodeOrderGroup[]) => Promise<unknown>>().mockReturnValueOnce(first.promise).mockResolvedValue(undefined))
    s.step('up')
    await vi.advanceTimersByTimeAsync(400)
    s.step('down')
    await vi.advanceTimersByTimeAsync(400)
    first.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.save).toHaveBeenNthCalledWith(2, [{ parentId: 'bar', originalNodeIds: ['a', 'b', 'd', 'c'], nodeIds: ['a', 'b', 'c', 'd'] }])
    expect(s.onSaved).not.toHaveBeenCalled()
  })

  it('pauses saving through a long hold, then submits once after release', async () => {
    const s = setup()
    s.queue.pause()
    s.step('up')
    await vi.advanceTimersByTimeAsync(1000)
    s.step('up')
    await vi.advanceTimersByTimeAsync(1000)
    expect(s.save).not.toHaveBeenCalled()
    s.queue.resume()
    await vi.advanceTimersByTimeAsync(400)
    expect(s.save).toHaveBeenCalledOnce()
  })

  it('does not complete or overwrite a new hold when an earlier response arrives', async () => {
    const first = deferred()
    const s = setup(vi.fn<(_: LibraryNodeOrderGroup[]) => Promise<unknown>>().mockReturnValueOnce(first.promise).mockResolvedValue(undefined))
    s.step('up')
    await vi.advanceTimersByTimeAsync(400)
    s.queue.pause()
    s.step('up')
    first.resolve()
    await vi.advanceTimersByTimeAsync(500)
    expect(s.save).toHaveBeenCalledTimes(1)
    expect(s.onSaved).not.toHaveBeenCalled()
    s.queue.resume()
    await vi.advanceTimersByTimeAsync(400)
    expect(s.save).toHaveBeenCalledTimes(2)
    expect(s.onSaved).toHaveBeenCalledOnce()
  })

  it('clears pending edits on failure and reports the error for authoritative reload', async () => {
    const request = deferred(), error = new Error('Order conflict')
    const s = setup(vi.fn<(_: LibraryNodeOrderGroup[]) => Promise<unknown>>().mockReturnValueOnce(request.promise))
    s.step('up')
    await vi.advanceTimersByTimeAsync(400)
    s.step('up')
    request.reject(error)
    await vi.advanceTimersByTimeAsync(1000)
    expect(s.save).toHaveBeenCalledOnce()
    expect(s.onError).toHaveBeenCalledExactlyOnceWith(error)
    expect(s.onSaved).not.toHaveBeenCalled()
    expect(s.onPending).toHaveBeenLastCalledWith(false)
  })

  it('flushes on navigation and finishes queued edits serially without updating an unmounted page', async () => {
    const first = deferred()
    const s = setup(vi.fn<(_: LibraryNodeOrderGroup[]) => Promise<unknown>>().mockReturnValueOnce(first.promise).mockResolvedValue(undefined))
    s.step('up')
    await vi.advanceTimersByTimeAsync(400)
    s.step('up')
    const leaving = s.queue.dispose()
    first.resolve()
    await leaving
    expect(s.save).toHaveBeenCalledTimes(2)
    expect(s.onSaved).not.toHaveBeenCalled()
    expect(s.onError).not.toHaveBeenCalled()
  })
})
