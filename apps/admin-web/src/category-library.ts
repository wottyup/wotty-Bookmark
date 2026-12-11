import type { BookmarkTree, LibraryTree } from './api'

/**
 * The category workspace retains its specialised tree interaction UI while
 * reading the server bookmark library.
 */
export function toCategoryTree(library: LibraryTree): BookmarkTree {
  return {
    status: 'ready',
    etag: null,
    version: null,
    folders: library.folders,
    bookmarks: library.bookmarks,
  }
}

/** Polls with identical content should not invalidate every bookmark component. */
export function reuseUnchangedCategoryTree(current: BookmarkTree | null, next: BookmarkTree): BookmarkTree {
  return current && JSON.stringify(current) === JSON.stringify(next) ? current : next
}
