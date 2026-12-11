import type { BookmarkNode } from './browser-api';
import type { LibraryTree } from './library';

export type NodePlacement = 'before' | 'after';
export type NodeDrop = { targetId: string; placement: NodePlacement | 'inside' };
export type NodeOrder = {
  id: string;
  targetId: string;
  placement: NodePlacement;
  parentId: string | null;
  originalSiblingIds: string[];
  siblingIds: string[];
};
export type SortableNode = { title: string; url?: string; parentId: string | null; previousId?: string; nextId?: string };

export function planBookmarkMove(entries: ReadonlyMap<string, SortableNode>, folders: ReadonlySet<string>, id: string, parentId: string | null, allowRoot: boolean) {
  const source = entries.get(id);
  if (!source?.url || source.parentId === parentId || (parentId === null ? !allowRoot : !folders.has(parentId))) return null;
  return { id, parentId };
}

export function indexSortableNodes(nodes: BookmarkNode[], parentId: string | null = null, result = new Map<string, SortableNode>()) {
  const movable = nodes.filter((node) => !node.systemRoot);
  movable.forEach((node, index) => result.set(node.id, { title: node.title, url: node.url, parentId, previousId: movable[index - 1]?.id, nextId: movable[index + 1]?.id }));
  nodes.forEach((node) => { if (node.children) indexSortableNodes(node.children, node.id, result); });
  return result;
}

export function findNodeSiblings(nodes: BookmarkNode[], id: string, parentId: string | null = null): { nodes: BookmarkNode[]; parentId: string | null } | undefined {
  if (nodes.some((node) => node.id === id)) return { nodes, parentId };
  for (const node of nodes) {
    if (!node.children) continue;
    const found = findNodeSiblings(node.children, id, node.id);
    if (found) return found;
  }
}

export function planNodeOrder(nodes: BookmarkNode[], id: string, targetId: string, placement: NodePlacement): NodeOrder | null {
  if (id === targetId) return null;
  const siblings = findNodeSiblings(nodes, id);
  if (!siblings) return null;
  const source = siblings.nodes.find((node) => node.id === id)!;
  const target = siblings.nodes.find((node) => node.id === targetId);
  if (source.systemRoot || !target || target.systemRoot) return null;
  const originalSiblingIds = siblings.nodes.map((node) => node.id);
  const siblingIds = originalSiblingIds.filter((nodeId) => nodeId !== id);
  siblingIds.splice(siblingIds.indexOf(targetId) + Number(placement === 'after'), 0, id);
  if (siblingIds.every((nodeId, index) => nodeId === originalSiblingIds[index])) return null;
  return { id, targetId, placement, parentId: siblings.parentId, originalSiblingIds, siblingIds };
}

/** Insert the source once; every other sibling keeps its relative order. */
export function applyNodeOrder(tree: LibraryTree, order: NodeOrder): LibraryTree {
  const positions = new Map(order.siblingIds.map((id, index) => [id, index]));
  const updateFolder = (folder: LibraryTree['folders'][number]): LibraryTree['folders'][number] => {
    const position = positions.get(folder.id) ?? folder.position;
    const children = folder.children.map(updateFolder);
    return position === folder.position && children.every((child, index) => child === folder.children[index])
      ? folder : { ...folder, position, children };
  };
  return { ...tree, folders: tree.folders.map(updateFolder), bookmarks: tree.bookmarks.map((bookmark) => positions.has(bookmark.id) ? { ...bookmark, position: positions.get(bookmark.id) } : bookmark) };
}

/** A folder dragged over expanded children stays in its own sibling list. */
export function resolveFolderOrderTarget(entries: ReadonlyMap<string, SortableNode>, id: string, targetId: string): string | null {
  const source = entries.get(id);
  if (!source || source.url) return null;
  let candidate: string | null = targetId;
  while (candidate) {
    const target = entries.get(candidate);
    if (!target) return null;
    if (target.parentId === source.parentId) return candidate === id ? null : candidate;
    candidate = target.parentId;
  }
  return null;
}

/** Draw an after-folder insertion at the end of its visible subtree. */
export function findDropIndicator(visible: ReadonlyArray<{ id: string; depth: number }>, drop: NodeDrop | null) {
  if (!drop) return null;
  let index = visible.findIndex((node) => node.id === drop.targetId);
  if (index < 0) return null;
  const depth = visible[index]!.depth;
  if (drop.placement === 'after') {
    while (index + 1 < visible.length && visible[index + 1]!.depth > depth) index += 1;
  }
  return { id: visible[index]!.id, depth, placement: drop.placement };
}

/** Preview a single vacant row without changing the saved tree or expansion state. */
export function previewNodeOrder<T extends { id: string; depth: number }>(visible: ReadonlyArray<T>, id: string, drop: NodeDrop | null) {
  const sourceIndex = visible.findIndex((node) => node.id === id);
  const source = visible[sourceIndex];
  if (!source) return { rows: [...visible] as (T | null)[], gapIndex: -1, depth: 0 };

  let sourceEnd = sourceIndex + 1;
  while (sourceEnd < visible.length && visible[sourceEnd]!.depth > source.depth) sourceEnd += 1;
  const remaining = [...visible.slice(0, sourceIndex), ...visible.slice(sourceEnd)];
  let gapIndex = sourceIndex;
  let depth = source.depth;
  if (drop && drop.placement !== 'inside') {
    const indicator = findDropIndicator(remaining, drop);
    if (indicator) {
      gapIndex = remaining.findIndex((node) => node.id === indicator.id) + Number(indicator.placement === 'after');
      depth = indicator.depth;
    }
  }
  const rows: (T | null)[] = remaining;
  rows.splice(gapIndex, 0, null);
  return { rows, gapIndex, depth };
}
