import type { LibraryBookmark, LibraryFolder, LibraryTree } from './api'
import { browserBookmarksHtmlToXbel } from './browser-bookmarks'

export const MAX_BOOKMARK_IMPORT_BYTES = 10 * 1024 * 1024

/** Export the current library, preserving mixed folder/bookmark order. */
export function libraryToBrowserBookmarksHtml(library: LibraryTree): string {
  const lines = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">', '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>', '<DL><p>']
  const exported = new Set<string>()
  const visited = new Set<string>()
  const byParent = new Map<string | null, LibraryBookmark[]>()
  library.bookmarks.forEach(item => {
    const siblings = byParent.get(item.parentId) ?? []
    siblings.push(item)
    byParent.set(item.parentId, siblings)
  })
  const bookmark = (item: LibraryBookmark, depth: number) => {
    if (!isWebUrl(item.url) || exported.has(item.id)) return
    exported.add(item.id)
    lines.push(`${'  '.repeat(depth)}<DT><A HREF="${escapeHtml(item.url)}">${escapeHtml(item.title || item.url)}</A>`)
  }
  const children = (folders: LibraryFolder[], parentId: string | null, depth: number) => {
    const nodes: (LibraryFolder | LibraryBookmark)[] = [...folders, ...(byParent.get(parentId) ?? [])]
    nodes.sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER))
    for (const item of nodes) {
      if ('url' in item) bookmark(item, depth)
      else if (!visited.has(item.id)) {
        visited.add(item.id)
        const indent = '  '.repeat(depth)
        lines.push(`${indent}<DT><H3>${escapeHtml(item.title)}</H3>`, `${indent}<DL><p>`)
        children(item.children, item.id, depth + 1)
        lines.push(`${indent}</DL><p>`)
      }
    }
  }
  children(library.folders, null, 1)
  // Preserve links with a missing parent in older data instead of dropping them.
  library.bookmarks.forEach(item => bookmark(item, 1))
  lines.push('</DL><p>', '')
  return lines.join('\n')
}

/** Import ordinary bookmark files directly into the server library. */
export function prepareLibraryImport(source: string, filename: string, mimeType = ''): { xbel: string; count: number } | null {
  if (/\.html?$/i.test(filename) || mimeType === 'text/html' || /NETSCAPE-Bookmark-file|<DT[^>]*>\s*<(?:H3|A)/i.test(source)) {
    const result = browserBookmarksHtmlToXbel(source)
    return result.count ? result : null
  }
  const document = new DOMParser().parseFromString(source, 'application/xml')
  if (document.querySelector('parsererror') || document.documentElement.localName !== 'xbel') return null
  const count = [...document.getElementsByTagName('bookmark')].filter(item => isWebUrl(item.getAttribute('href') ?? '')).length
  return count ? { xbel: source, count } : null
}

function isWebUrl(value: string) {
  try { const url = new URL(value); return url.protocol === 'http:' || url.protocol === 'https:' } catch { return false }
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
