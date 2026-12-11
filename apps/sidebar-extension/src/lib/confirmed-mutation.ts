import type { BookmarkNode } from './browser-api';
import { findNode, isDescendant } from './bookmark-tree';
import { findNodeSiblings } from './bookmark-order';
import type { LibraryFolder, LibraryTree } from './library';
import { toNodes } from './library-nodes';

export type ConfirmedMutation = { type: 'delete'; id: string } | { type: 'rename'; id: string; title: string } | {
  type: 'edit'; id: string; title: string; url?: string; parentId: string | null;
};

/** Update the local view only after the server/native API confirms the write. */
export function applyConfirmedMutation(tree: LibraryTree, mutation: ConfirmedMutation): LibraryTree {
  const roots = toNodes(tree);
  const source = findNodeSiblings(roots, mutation.id);
  const node = source?.nodes.find((item) => item.id === mutation.id);
  if (!source || !node) return tree;
  if (mutation.type === 'delete') source.nodes.splice(source.nodes.indexOf(node), 1);
  else if (mutation.type === 'rename') node.title = mutation.title;
  else {
    const parentId = mutation.parentId ?? tree.folders.find((folder) => folder.systemRoot === 'bookmark_bar')?.id ?? null;
    if (source.parentId !== parentId) {
      const parent = parentId ? findNode(roots, parentId) : null;
      if (parentId && (!parent?.children || parentId === node.id || isDescendant(roots, node.id, parentId))) return tree;
      source.nodes.splice(source.nodes.indexOf(node), 1);
      (parent?.children ?? roots).push(node);
    }
    node.title = mutation.title;
    if (node.url && mutation.url !== undefined) node.url = mutation.url;
  }

  const bookmarks: LibraryTree['bookmarks'] = [];
  const collect = (nodes: BookmarkNode[], parentId: string | null, path: string[]): LibraryFolder[] => {
    const folders: LibraryFolder[] = [];
    nodes.forEach((item, position) => {
      if (item.children) {
        const before = bookmarks.length;
        const children = collect(item.children, item.id, [...path, item.title]);
        folders.push({ id: item.id, title: item.title, position, systemRoot: item.systemRoot, bookmarkCount: bookmarks.length - before, children });
      } else if (item.url) {
        bookmarks.push({ id: item.id, title: item.title, url: item.url, position, parentId, folderPath: path.join(' / ') });
      }
    });
    return folders;
  };
  const folders = collect(roots, null, []);
  return { folders, bookmarks };
}
