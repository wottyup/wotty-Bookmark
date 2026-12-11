import type { BookmarkNode } from './browser-api';
import { findNode, isDescendant, isFolder } from './bookmark-tree';

/** Resolve against the active library again immediately before moving. */
export function planClipboardMove(nodes: BookmarkNode[], id: string, parentId: string) {
  const source = findNode(nodes, id);
  const destination = findNode(nodes, parentId);
  if (!source || source.systemRoot || !destination || !isFolder(destination)
    || source.parentId === parentId || id === parentId || isDescendant(nodes, id, parentId)) return null;
  return { id, parentId };
}
