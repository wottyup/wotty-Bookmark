import type { BookmarkFolder, BookmarkItem } from './api'

export type FlatBookmarkFolder = BookmarkFolder & { depth: number }
export type BookmarkFolderGroup = {
  id: string
  title: string
  path: string
  depth: number
  systemRoot?: string | null
  bookmarks: BookmarkItem[]
}

export const ROOT_BOOKMARK_GROUP_ID = '__root__'

export function flattenFolders(folders: BookmarkFolder[], depth = 0): FlatBookmarkFolder[] {
  return folders.flatMap((folder) => [
    { ...folder, depth },
    ...flattenFolders(folder.children, depth + 1),
  ])
}

export function visibleFolders(
  folders: BookmarkFolder[],
  expandedFolderIds: Set<string>,
  depth = 0,
): FlatBookmarkFolder[] {
  return folders.flatMap((folder) => [
    { ...folder, depth },
    ...(expandedFolderIds.has(folder.id)
      ? visibleFolders(folder.children, expandedFolderIds, depth + 1)
      : []),
  ])
}

export function descendantFolderIds(folder: BookmarkFolder): string[] {
  return [folder.id, ...folder.children.flatMap(descendantFolderIds)]
}

export function findFolderParentId(
  folders: BookmarkFolder[],
  targetId: string,
  parentId: string | null = null,
): string | null | undefined {
  for (const folder of folders) {
    if (folder.id === targetId) return parentId
    const match = findFolderParentId(folder.children, targetId, folder.id)
    if (match !== undefined) return match
  }
  return undefined
}

export function findFolder(folders: BookmarkFolder[], id: string): BookmarkFolder | null {
  for (const folder of folders) {
    if (folder.id === id) return folder
    const match = findFolder(folder.children, id)
    if (match) return match
  }
  return null
}

export function folderHasChildren(folder: BookmarkFolder) {
  return folder.children.length > 0
}

export function resolveDraggedBookmarkIds(
  bookmarks: BookmarkItem[],
  bookmarkId: string,
  selectedIds: Set<string>,
) {
  const validIds = new Set(bookmarks.map((bookmark) => bookmark.id))
  const candidates = selectedIds.has(bookmarkId) ? [...selectedIds] : [bookmarkId]
  return candidates.filter((id, index) => validIds.has(id) && candidates.indexOf(id) === index)
}

export function getBookmarkDragPayload(
  bookmarks: BookmarkItem[],
  bookmarkId: string,
  selectedIds: Set<string>,
) {
  const ids = resolveDraggedBookmarkIds(bookmarks, bookmarkId, selectedIds)
  return ids.length > 0 ? { ids, textPlain: ids.join(',') } : null
}

export function canMoveBookmarksToFolder(bookmarks: BookmarkItem[], ids: readonly string[], parentId: string | null): boolean {
  const remaining = new Set(ids)
  let changesFolder = false
  for (const bookmark of bookmarks) {
    if (remaining.delete(bookmark.id) && bookmark.parentId !== parentId) changesFolder = true
    if (remaining.size === 0) return changesFolder
  }
  return false
}

export type BookmarkSelectionModifiers = {
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}

export function calculateBookmarkSelection(
  orderedIds: string[],
  selectedIds: Set<string>,
  anchorId: string | null,
  clickedId: string,
  modifiers: BookmarkSelectionModifiers,
) {
  const additive = Boolean(modifiers.ctrlKey || modifiers.metaKey)
  if (modifiers.shiftKey && anchorId !== null) {
    const anchorIndex = orderedIds.indexOf(anchorId)
    const clickedIndex = orderedIds.indexOf(clickedId)
    if (anchorIndex >= 0 && clickedIndex >= 0) {
      const range = orderedIds.slice(Math.min(anchorIndex, clickedIndex), Math.max(anchorIndex, clickedIndex) + 1)
      return {
        ids: additive ? new Set([...selectedIds, ...range]) : new Set(range),
        anchorId,
      }
    }
  }

  const ids = new Set(selectedIds)
  if (ids.has(clickedId)) ids.delete(clickedId)
  else ids.add(clickedId)
  return { ids, anchorId: clickedId }
}

export function groupBookmarksByFolder(
  bookmarks: BookmarkItem[],
  folders: BookmarkFolder[],
  includeEmptyFolders = false,
  includedFolderIds: Set<string> | null = null,
): BookmarkFolderGroup[] {
  const folderMetadata = new Map<string, Omit<BookmarkFolderGroup, 'bookmarks'>>()

  function visit(items: BookmarkFolder[], parentPath = '', depth = 0) {
    items.forEach((folder) => {
      const path = parentPath ? `${parentPath} / ${folder.title}` : folder.title
      folderMetadata.set(folder.id, { id: folder.id, title: folder.title, path, depth, systemRoot: folder.systemRoot })
      visit(folder.children, path, depth + 1)
    })
  }

  visit(folders)

  const grouped = new Map<string, BookmarkFolderGroup>()
  bookmarks.forEach((bookmark) => {
    const id = bookmark.parentId ?? ROOT_BOOKMARK_GROUP_ID
    const knownFolder = bookmark.parentId ? folderMetadata.get(bookmark.parentId) : null
    const fallbackPath = bookmark.folderPath.trim() || '根目录'
    const fallbackTitle = fallbackPath.split(/\s*\/\s*/).filter(Boolean).at(-1) ?? '根目录'
    const metadata = knownFolder ?? {
      id,
      title: bookmark.parentId ? fallbackTitle : '根目录',
      path: fallbackPath,
      depth: bookmark.parentId ? Math.max(0, fallbackPath.split(/\s*\/\s*/).filter(Boolean).length - 1) : 0,
    }
    const group = grouped.get(id) ?? { ...metadata, bookmarks: [] }
    group.bookmarks.push(bookmark)
    grouped.set(id, group)
  })

  if (includeEmptyFolders) {
    for (const [id, metadata] of folderMetadata) {
      if ((!includedFolderIds || includedFolderIds.has(id)) && !grouped.has(id)) grouped.set(id, { ...metadata, bookmarks: [] })
    }
  }

  const orderedIds = [ROOT_BOOKMARK_GROUP_ID, ...flattenFolders(folders).map((folder) => folder.id)]
  const order = new Map(orderedIds.map((id, index) => [id, index]))
  return [...grouped.values()].sort((left, right) => {
    const leftOrder = order.get(left.id) ?? Number.MAX_SAFE_INTEGER
    const rightOrder = order.get(right.id) ?? Number.MAX_SAFE_INTEGER
    return leftOrder - rightOrder || left.path.localeCompare(right.path, 'zh-CN')
  })
}

export function visibleBookmarkGroups<T extends { id: string }>(
  groups: T[],
  folders: BookmarkFolder[],
  collapsedIds: Set<string>,
): T[] {
  const parentById = new Map<string, string | null>()
  function visit(items: BookmarkFolder[], parentId: string | null) {
    for (const folder of items) {
      parentById.set(folder.id, parentId)
      visit(folder.children, folder.id)
    }
  }
  visit(folders, null)
  return groups.filter((group) => {
    let parentId = parentById.get(group.id)
    while (parentId) {
      if (collapsedIds.has(parentId)) return false
      parentId = parentById.get(parentId)
    }
    return true
  })
}

export function moveSelectedBookmarksOneStep(
  bookmarks: BookmarkItem[],
  selectedIds: Set<string>,
  direction: 'up' | 'down',
): { bookmarks: BookmarkItem[]; changedParentIds: Set<string | null> } {
  const groups = new Map<string | null, BookmarkItem[]>()
  for (const bookmark of bookmarks) {
    const group = groups.get(bookmark.parentId) ?? []
    group.push(bookmark)
    groups.set(bookmark.parentId, group)
  }
  const changedParentIds = new Set<string | null>()
  for (const [parentId, group] of groups) {
    const selected = group.filter((bookmark) => selectedIds.has(bookmark.id))
    if (selected.length === 0) continue
    const firstSelectedIndex = group.findIndex((bookmark) => selectedIds.has(bookmark.id))
    let lastSelectedIndex = firstSelectedIndex
    for (let index = firstSelectedIndex + 1; index < group.length; index++) {
      if (selectedIds.has(group[index].id)) lastSelectedIndex = index
    }
    const alreadyContiguous = lastSelectedIndex - firstSelectedIndex + 1 === selected.length
    const targetStart = direction === 'up'
      ? Math.max(0, firstSelectedIndex - 1)
      : Math.min(group.length - selected.length, lastSelectedIndex - selected.length + 2)
    if (alreadyContiguous && (direction === 'up' ? firstSelectedIndex === 0 : lastSelectedIndex === group.length - 1)) continue
    const unselected = group.filter((bookmark) => !selectedIds.has(bookmark.id))
    const nextGroup = [...unselected.slice(0, targetStart), ...selected, ...unselected.slice(targetStart)]
    if (nextGroup.every((bookmark, index) => bookmark.id === group[index].id)) continue
    groups.set(parentId, nextGroup)
    changedParentIds.add(parentId)
  }
  if (changedParentIds.size === 0) return { bookmarks, changedParentIds }
  const nextIndex = new Map<string | null, number>()
  return {
    bookmarks: bookmarks.map((bookmark) => {
      const index = nextIndex.get(bookmark.parentId) ?? 0
      nextIndex.set(bookmark.parentId, index + 1)
      return groups.get(bookmark.parentId)![index]
    }),
    changedParentIds,
  }
}
