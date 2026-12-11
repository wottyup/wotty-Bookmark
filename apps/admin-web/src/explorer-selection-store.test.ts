import { expect, it, vi } from 'vitest'
import { createExplorerSelectionStore } from './explorer-selection-store'

it('notifies only changed items, with the full next selection visible to listeners', () => {
  const store = createExplorerSelectionStore()
  const a = vi.fn(() => [store.has('a'), store.has('b')]), b = vi.fn(), untouched = vi.fn()
  store.subscribe('a', a)
  store.subscribe('b', b)
  store.subscribe('c', untouched)
  store.update(new Set(['a', 'b']))
  expect(a).toHaveReturnedWith([true, true])
  expect(b).toHaveBeenCalledTimes(1)
  store.update(new Set(['a', 'b']))
  expect(a).toHaveBeenCalledTimes(1)
  expect(b).toHaveBeenCalledTimes(1)
  store.update(new Set(['b']))
  expect(a).toHaveLastReturnedWith([false, true])
  expect(b).toHaveBeenCalledTimes(1)
  expect(untouched).not.toHaveBeenCalled()
})

it('cleans up item subscriptions across directory changes and unmounts', () => {
  const store = createExplorerSelectionStore()
  const notify = vi.fn()
  const unsubscribe = store.subscribe('a', notify)
  store.update(new Set(['a']))
  unsubscribe()
  store.update(new Set())
  expect(notify).toHaveBeenCalledTimes(1)
  store.subscribe('a', notify)
  store.update(new Set(['a']))
  expect(notify).toHaveBeenCalledTimes(2)
})
