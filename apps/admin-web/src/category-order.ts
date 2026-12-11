import type { BookmarkFolder, BookmarkItem, BookmarkTree, LibraryNodeOrderGroup } from './api'
import { getExplorerBookmarkList, getExplorerFolderList, replaceBookmarkSiblingOrder, replaceFolderSiblingOrder } from './category-explorer'

export { placeItemAtTarget as placeExplorerNodeAtTarget } from './category-explorer'
export type ExplorerNode = BookmarkFolder | BookmarkItem

/** Match the sidebar's complete sibling order, including folders between bookmarks. */
export function getExplorerNodeList(tree: Pick<BookmarkTree, 'folders' | 'bookmarks'>, parentId: string | null): ExplorerNode[] {
  const nodes: ExplorerNode[] = [...getExplorerFolderList(tree.folders, parentId), ...getExplorerBookmarkList(tree.bookmarks, parentId)]
  if (!nodes.every((node) => Number.isSafeInteger(node.position) && node.position! >= 0)) return nodes
  return nodes.sort((left, right) => left.position! - right.position!)
}

export function replaceExplorerNodeOrder(tree: BookmarkTree, parentId: string | null, ordered: ExplorerNode[]): BookmarkTree {
  const folders: BookmarkFolder[] = []
  const bookmarks: BookmarkItem[] = []
  ordered.forEach((node, position) => {
    if ('url' in node) bookmarks.push({ ...node, position })
    else folders.push({ ...node, position })
  })
  return {
    ...tree,
    folders: replaceFolderSiblingOrder(tree.folders, parentId, folders),
    bookmarks: replaceBookmarkSiblingOrder(tree.bookmarks, parentId, bookmarks),
  }
}

export function getChangedNodeOrderGroups(before: BookmarkTree, after: BookmarkTree, parentIds: Iterable<string | null>): LibraryNodeOrderGroup[] {
  return [...new Set(parentIds)].flatMap((parentId) => {
    const originalNodeIds = getExplorerNodeList(before, parentId).map((node) => node.id)
    const nodeIds = getExplorerNodeList(after, parentId).map((node) => node.id)
    return nodeIds.length === originalNodeIds.length && nodeIds.every((id, index) => id === originalNodeIds[index]) ? [] : [{ parentId, nodeIds, originalNodeIds }]
  })
}

export function moveSelectedNodesOneStep(
  tree: BookmarkTree,
  selectedIds: Set<string>,
  direction: 'up' | 'down',
): { tree: BookmarkTree; changedParentIds: Set<string | null> } {
  const parentIds = new Set<string | null>()
  const visit = (folders: BookmarkFolder[], parentId: string | null) => {
    for (const folder of folders) {
      if (selectedIds.has(folder.id) && !folder.systemRoot) parentIds.add(parentId)
      visit(folder.children, folder.id)
    }
  }
  visit(tree.folders, null)
  for (const bookmark of tree.bookmarks) {
    if (selectedIds.has(bookmark.id)) parentIds.add(bookmark.parentId)
  }
  let nextTree = tree
  const changedParentIds = new Set<string | null>()
  for (const parentId of parentIds) {
    const siblings = getExplorerNodeList(nextTree, parentId)
    const isSelected = (node: ExplorerNode) => selectedIds.has(node.id) && ('url' in node || !node.systemRoot)
    const selected = siblings.filter(isSelected)
    if (selected.length === 0) continue
    const first = siblings.findIndex(isSelected)
    let last = first
    siblings.forEach((node, index) => { if (isSelected(node)) last = index })
    const contiguous = last - first + 1 === selected.length
    if (contiguous && (direction === 'up' ? first === 0 : last === siblings.length - 1)) continue
    const start = direction === 'up'
      ? Math.max(0, first - 1)
      : Math.min(siblings.length - selected.length, last - selected.length + 2)
    const unselected = siblings.filter((node) => !isSelected(node))
    const ordered = [...unselected.slice(0, start), ...selected, ...unselected.slice(start)]
    if (ordered.every((node, index) => node.id === siblings[index].id)) continue
    nextTree = replaceExplorerNodeOrder(nextTree, parentId, ordered)
    changedParentIds.add(parentId)
  }
  return { tree: nextTree, changedParentIds }
}
