import { ApiRequestError, type LibraryBookmark } from './api'

export function normalizeBookmarkUrl(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`)
    return ['http:', 'https:'].includes(url.protocol) && url.hostname ? url.href : null
  } catch { return null }
}

export type LibrarySort = 'saved' | 'title' | 'site'

export function filterLibraryBookmarks(bookmarks: LibraryBookmark[], query: string, folderIds: Set<string> | null, sort: LibrarySort, locale = 'zh-CN') {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const result = bookmarks.filter((bookmark) => {
    if (folderIds && !folderIds.has(bookmark.parentId ?? '')) return false
    const haystack = `${bookmark.title} ${bookmark.url} ${bookmark.folderPath}`.toLocaleLowerCase()
    return words.every((word) => haystack.includes(word))
  })
  if (sort === 'saved') return result
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const host = (url: string) => { try { return new URL(url).hostname } catch { return url } }
  return result.sort((a, b) => collator.compare(sort === 'site' ? host(a.url) : a.title, sort === 'site' ? host(b.url) : b.title))
}

/** Report successful IDs separately so partial failures can be retried safely. */
export async function runLibraryBatch(ids: string[], action: (id: string) => Promise<unknown>) {
  const succeeded: string[] = []
  const failed: string[] = []
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index]
    try { await action(id); succeeded.push(id) }
    catch (error) {
      // A disconnected or expired session cannot recover by trying every item.
      if (error instanceof ApiRequestError && (error.status === 0 || error.status === 401 || error.status === 429 || error.status >= 500)) {
        failed.push(...ids.slice(index))
        break
      }
      failed.push(id)
    }
  }
  return { succeeded, failed }
}
