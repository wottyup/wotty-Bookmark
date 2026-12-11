import { createContext } from 'react'
import { resolveLibraryFavicons } from './api'
import { getLibraryFaviconOrigin, isLocalLibraryFavicon, rememberLibraryFavicon } from './library-favicon'

export const LibraryFaviconAccount = createContext('')
const requests = new Map<string, { time: number; pending: boolean; request: Promise<void> }>()
const batches = new Map<string, Array<{ origin: string; resolve: () => void }>>()
const work: Array<() => Promise<void>> = []
let active = 0

function run() {
  while (active < 2 && work.length) {
    active++
    void work.shift()!().finally(() => { active--; run() })
  }
}

/** Visible icons share bounded requests; failed lookups can retry after a sidebar upload. */
export function loadLocalLibraryFavicon(token: string, url: string): Promise<void> {
  const origin = getLibraryFaviconOrigin(url)
  if (!token || !origin || !isLocalLibraryFavicon(origin)) return Promise.resolve()
  const key = JSON.stringify([token, origin])
  const previous = requests.get(key)
  if (previous && (previous.pending || Date.now() - previous.time < 10_000)) return previous.request
  const request = new Promise<void>(resolve => {
    let pending = batches.get(token)
    if (!pending) {
      pending = []
      batches.set(token, pending)
      queueMicrotask(() => {
        batches.delete(token)
        for (let offset = 0; offset < pending!.length; offset += 8) {
          const batch = pending!.slice(offset, offset + 8)
          work.push(async () => {
            try {
              const icons = await resolveLibraryFavicons(token, batch.map(item => item.origin))
              batch.forEach(item => { if (icons[item.origin]) rememberLibraryFavicon(item.origin, icons[item.origin], token) })
            } catch { /* Missing/offline icons must not interrupt the workspace. */ }
            finally { batch.forEach(item => item.resolve()) }
          })
        }
        run()
      })
    }
    pending.push({ origin, resolve })
  })
  const entry = { time: Date.now(), pending: true, request }
  requests.set(key, entry)
  if (requests.size > 512) requests.delete(requests.keys().next().value!)
  void request.then(() => { entry.pending = false; entry.time = Date.now() })
  return request
}
