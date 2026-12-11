import type { BookmarkFolder, BookmarkItem } from './api'
import { calculateBookmarkSelection, findFolder, type BookmarkSelectionModifiers } from './bookmark-tree'

/** Keep a mixed selection within the visible directory and out of protected roots. */
export function calculateExplorerSelection(
  nodes: readonly (BookmarkFolder | BookmarkItem)[],
  selectedIds: Set<string>,
  anchorId: string | null,
  clickedId: string,
  modifiers: BookmarkSelectionModifiers,
) {
  const orderedIds = nodes.filter((node) => 'url' in node || !node.systemRoot).map((node) => node.id)
  const available = new Set(orderedIds)
  const ids = new Set([...selectedIds].filter((id) => available.has(id)))
  const anchor = anchorId && available.has(anchorId) ? anchorId : null
  if (!available.has(clickedId)) return { ids, anchorId: anchor }
  if (!(modifiers.ctrlKey || modifiers.metaKey || modifiers.shiftKey)) return { ids: new Set([clickedId]), anchorId: clickedId }
  return calculateBookmarkSelection(orderedIds, ids, anchor, clickedId, modifiers)
}

export type ExplorerNavigationState = {
  currentExplorerFolderId: string | null
  selectedFolderId: string
  folderFilterQuery: string
}

/**
 * A folder filter only applies to the directory currently being viewed.
 * Reset it whenever navigation changes that directory.
 */
export function getExplorerNavigationState(folderId: string | null): ExplorerNavigationState {
  return {
    currentExplorerFolderId: folderId,
    selectedFolderId: folderId ?? 'all',
    folderFilterQuery: '',
  }
}

/** Keeps the server's position order for the root and every child directory. */
export function getExplorerFolderList(folders: BookmarkFolder[], currentFolderId: string | null): BookmarkFolder[] {
  if (!currentFolderId) return folders
  return findFolder(folders, currentFolderId)?.children ?? []
}

export function getExplorerBookmarkList(bookmarks: BookmarkItem[], currentFolderId: string | null): BookmarkItem[] {
  return bookmarks.filter((bookmark) => bookmark.parentId === currentFolderId)
}

export function placeItemAtTarget<T extends { id: string }>(items: T[], sourceId: string, targetId: string, placement: 'before' | 'after'): T[] {
  if (sourceId === targetId) return items
  const source = items.find((item) => item.id === sourceId)
  if (!source) return items
  const next = items.filter((item) => item.id !== sourceId)
  const targetIndex = next.findIndex((item) => item.id === targetId)
  if (targetIndex < 0) return items
  next.splice(targetIndex + (placement === 'after' ? 1 : 0), 0, source)
  return next.every((item, index) => item.id === items[index].id) ? items : next
}

export function placeFolderAtTarget(folders: BookmarkFolder[], sourceId: string, targetId: string, placement: 'before' | 'after'): BookmarkFolder[] {
  return placeItemAtTarget(folders, sourceId, targetId, placement)
}

export function placeBookmarkAtTarget(bookmarks: BookmarkItem[], sourceId: string, targetId: string, placement: 'before' | 'after'): BookmarkItem[] {
  return placeItemAtTarget(bookmarks, sourceId, targetId, placement)
}

export function replaceBookmarkSiblingOrder(bookmarks: BookmarkItem[], parentId: string | null, ordered: BookmarkItem[]): BookmarkItem[] {
  let index = 0
  return bookmarks.map((bookmark) => bookmark.parentId === parentId ? ordered[index++] : bookmark)
}

export function replaceFolderSiblingOrder(folders: BookmarkFolder[], parentId: string | null, ordered: BookmarkFolder[]): BookmarkFolder[] {
  if (parentId === null) return ordered
  return folders.map((folder) => folder.id === parentId
    ? { ...folder, children: ordered }
    : { ...folder, children: replaceFolderSiblingOrder(folder.children, parentId, ordered) })
}

export function moveSelectedFoldersOneStep(
  folders: BookmarkFolder[],
  parentId: string | null,
  selectedIds: Set<string>,
  direction: 'up' | 'down',
): BookmarkFolder[] {
  const siblings = getExplorerFolderList(folders, parentId)
  if (siblings.length < 2) return folders
  const selected = siblings.filter((folder) => selectedIds.has(folder.id))
  if (selected.length === 0) return folders
  const firstSelectedIndex = siblings.findIndex((folder) => selectedIds.has(folder.id))
  let lastSelectedIndex = firstSelectedIndex
  for (let index = firstSelectedIndex + 1; index < siblings.length; index++) {
    if (selectedIds.has(siblings[index].id)) lastSelectedIndex = index
  }
  const alreadyContiguous = lastSelectedIndex - firstSelectedIndex + 1 === selected.length
  if (alreadyContiguous && (direction === 'up' ? firstSelectedIndex === 0 : lastSelectedIndex === siblings.length - 1)) return folders
  const targetStart = direction === 'up'
    ? Math.max(0, firstSelectedIndex - 1)
    : Math.min(siblings.length - selected.length, lastSelectedIndex - selected.length + 2)
  const unselected = siblings.filter((folder) => !selectedIds.has(folder.id))
  const ordered = [...unselected.slice(0, targetStart), ...selected, ...unselected.slice(targetStart)]
  if (ordered.every((folder, index) => folder.id === siblings[index].id)) return folders
  return replaceFolderSiblingOrder(folders, parentId, ordered)
}
