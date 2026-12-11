import type { CreatedLibraryBookmark, LibraryFolder, LibraryTree } from './library';

/** Merge only a confirmed creation; a later library read reconciles other changes. */
export function addCreatedBookmark(tree: LibraryTree, created: CreatedLibraryBookmark): LibraryTree {
  if (tree.bookmarks.some((bookmark) => bookmark.id === created.id)) return tree;
  const findPath = (folders: LibraryFolder[], path: LibraryFolder[] = []): LibraryFolder[] | null => {
    for (const folder of folders) {
      const next = [...path, folder];
      if (folder.id === created.parentId) return next;
      const found = findPath(folder.children, next);
      if (found) return found;
    }
    return null;
  };
  const path = created.parentId ? findPath(tree.folders) : [];
  // A stale cache can lack a newly created system root; wait for its real tree.
  if (!path) return tree;
  const siblings = [...(path.at(-1)?.children ?? tree.folders), ...tree.bookmarks.filter((bookmark) => bookmark.parentId === created.parentId)];
  const position = Number.isSafeInteger(created.position) && created.position! >= 0
    ? created.position!
    : siblings.reduce((last, node) => Math.max(last, node.position ?? 0), -1) + 1;
  const ancestors = new Set(path.map((folder) => folder.id));
  const updateCounts = (folders: LibraryFolder[]): LibraryFolder[] => folders.map((folder) => ancestors.has(folder.id)
    ? { ...folder, bookmarkCount: folder.bookmarkCount + 1, children: updateCounts(folder.children) }
    : folder);
  return {
    folders: updateCounts(tree.folders),
    bookmarks: [...tree.bookmarks, { ...created, position, folderPath: path.map((folder) => folder.title).join(' / ') }],
  };
}
