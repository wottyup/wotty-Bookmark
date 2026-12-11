/** Item subscriptions keep a large directory out of the selection render path. */
export function createExplorerSelectionStore() {
  let selected: ReadonlySet<string> = new Set()
  const listeners = new Map<string, Set<() => void>>()
  return {
    has: (id: string) => selected.has(id),
    subscribe(id: string, listener: () => void) {
      const itemListeners = listeners.get(id) ?? new Set()
      itemListeners.add(listener)
      listeners.set(id, itemListeners)
      return () => {
        itemListeners.delete(listener)
        if (!itemListeners.size) listeners.delete(id)
      }
    },
    update(next: ReadonlySet<string>) {
      const previous = selected
      selected = next
      for (const id of previous) if (!next.has(id)) listeners.get(id)?.forEach(listener => listener())
      for (const id of next) if (!previous.has(id)) listeners.get(id)?.forEach(listener => listener())
    },
  }
}

export type ExplorerSelectionStore = ReturnType<typeof createExplorerSelectionStore>
