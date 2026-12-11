import { ApiRequestError, resolveLibraryFavicons } from './api'
import { getLibraryFaviconOrigin, isLocalLibraryFavicon, rememberLibraryFavicon } from './library-favicon'
import { fetchBrowserLibraryIcons } from './browser-library-icons'

export type IconRefreshProgress = { total: number; completed: number; succeeded: number; failed: number }
export type IconFetchResult = { origin: string; state: 'pending' | 'running' | 'success' | 'failed' | 'needs-browser' | 'cancelled'; message?: string }

/** Keep requests small enough for the API timeout and the rest of the workspace responsive. */
export async function refreshLibraryIcons(token: string, urls: string[], options: {
  signal: AbortSignal
  onProgress: (progress: IconRefreshProgress) => void
  onResult?: (result: IconFetchResult) => void
}) {
  const origins = [...new Set(urls.map(getLibraryFaviconOrigin).filter((origin): origin is string => origin !== null))]
  const progress: IconRefreshProgress = { total: origins.length, completed: 0, succeeded: 0, failed: 0 }
  options.signal.throwIfAborted()
  options.onProgress({ ...progress })
  for (let offset = 0; offset < origins.length; offset += 8) {
    options.signal.throwIfAborted()
    const batch = origins.slice(offset, offset + 8)
    const local = batch.filter(isLocalLibraryFavicon)
    const remote = batch.filter(origin => !isLocalLibraryFavicon(origin))
    batch.forEach(origin => options.onResult?.({ origin, state: 'running' }))
    let icons: Record<string, string> = {}
    const failures = new Map<string, IconFetchResult>()
    try {
      if (remote.length) icons = await resolveLibraryFavicons(token, remote, { forceRefresh: true, signal: options.signal })
    } catch (error) {
      options.signal.throwIfAborted()
      if (error instanceof ApiRequestError && (error.status === 401 || error.status === 403)) throw error
    }
    if (local.length) {
      const results = await fetchBrowserLibraryIcons(token, local, options.signal)
      options.signal.throwIfAborted()
      const ready = results.filter(result => result.status === 'success').map(result => result.origin)
      results.forEach(result => { if (result.status !== 'success') failures.set(result.origin, { origin: result.origin, state: result.status, message: result.message }) })
      if (ready.length) {
        try { Object.assign(icons, await resolveLibraryFavicons(token, ready, { forceRefresh: true, signal: options.signal })) }
        catch (error) {
          options.signal.throwIfAborted()
          if (error instanceof ApiRequestError && (error.status === 401 || error.status === 403)) throw error
        }
      }
    }
    options.signal.throwIfAborted()
    for (const origin of batch) {
      if (icons[origin]) {
        rememberLibraryFavicon(origin, icons[origin], token)
        progress.succeeded++
        options.onResult?.({ origin, state: 'success' })
      } else {
        progress.failed++
        options.onResult?.(failures.get(origin) ?? { origin, state: 'failed', message: '网站无法访问或未提供可用图标，原图已保留' })
      }
      progress.completed++
    }
    options.onProgress({ ...progress })
  }
  return progress
}
