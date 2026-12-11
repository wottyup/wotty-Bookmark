import type { BookmarkTree, LibraryNodeOrderGroup } from './api'
import { getChangedNodeOrderGroups } from './category-order'

type Options = {
  save: (groups: LibraryNodeOrderGroup[]) => Promise<unknown>
  onPending: (pending: boolean) => void
  onSaved: (groups: LibraryNodeOrderGroup[]) => void
  onError: (error: unknown) => void
  delay?: number
}

/** Coalesce edits while keeping each request based on the last acknowledged order. */
export function createCategoryOrderSaveQueue(options: Options) {
  let original: BookmarkTree | null = null
  let acknowledged: BookmarkTree | null = null
  let latest: BookmarkTree | null = null
  const parents = new Set<string | null>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<void> | null = null
  let paused = false
  let disposed = false

  function clearTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  function reset() {
    clearTimer()
    original = acknowledged = latest = null
    parents.clear()
    paused = false
    if (!disposed) options.onPending(false)
  }

  function complete() {
    const groups = getChangedNodeOrderGroups(original!, latest!, parents)
    reset()
    if (!disposed && groups.length) options.onSaved(groups)
  }

  function run(): Promise<void> {
    if (inFlight) return inFlight
    if (paused || !latest) return Promise.resolve()
    clearTimer()
    const snapshot = latest
    const groups = getChangedNodeOrderGroups(acknowledged!, snapshot, parents)
    if (!groups.length) {
      complete()
      return Promise.resolve()
    }
    inFlight = Promise.resolve().then(() => options.save(groups)).then(() => {
      inFlight = null
      acknowledged = snapshot
      if (paused || timer !== undefined) return
      if (latest === snapshot) complete()
      else return run()
    }, (error: unknown) => {
      inFlight = null
      reset()
      if (!disposed) options.onError(error)
    })
    return inFlight
  }

  function schedule() {
    clearTimer()
    if (latest && !paused) timer = setTimeout(() => { timer = undefined; void run() }, options.delay ?? 400)
  }

  return {
    activate() { disposed = false },
    update(before: BookmarkTree, after: BookmarkTree, changedParents: Iterable<string | null>) {
      if (disposed) return
      if (!latest) {
        original = acknowledged = before
        options.onPending(true)
      }
      latest = after
      for (const parent of changedParents) parents.add(parent)
      schedule()
    },
    pause() { paused = true; clearTimer() },
    resume() { paused = false; schedule() },
    async flush() {
      paused = false
      clearTimer()
      while (latest && !paused) await run()
    },
    dispose() {
      disposed = true
      return this.flush()
    },
  }
}
