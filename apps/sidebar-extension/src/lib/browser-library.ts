import type { BookmarkNode } from './browser-api';
import { getBookmarksApi } from './browser-api';
import type { LibraryFolder, LibraryTree } from './library';
import { findNodeSiblings, type NodeOrder } from './bookmark-order';

function api() {
  const bookmarks = getBookmarksApi();
  if (!bookmarks) throw new Error('浏览器书签 API 不可用，请检查扩展权限。');
  return bookmarks;
}

function countBookmarks(nodes: BookmarkNode[]): number {
  return nodes.reduce((total, node) => total + (node.children ? countBookmarks(node.children) : 1), 0);
}

function foldersFromNodes(nodes: BookmarkNode[], topLevel = false): LibraryFolder[] {
  return nodes.flatMap((node, position) => node.children ? [{
    id: node.id,
    title: node.title,
    position,
    bookmarkCount: countBookmarks(node.children ?? []),
    systemRoot: topLevel ? (node.id === '1' || position === 0 ? 'bookmark_bar' : 'other') : null,
    children: foldersFromNodes(node.children ?? []),
  }] : []);
}

function collectBookmarks(nodes: BookmarkNode[], parentId: string | null, output: LibraryTree['bookmarks']) {
  nodes.forEach((node, position) => {
    if (node.children) collectBookmarks(node.children, node.id, output);
    else if (node.url) output.push({ id: node.id, title: node.title, url: node.url, position, parentId, folderPath: '' });
  });
}

export async function getBrowserLibrary(): Promise<LibraryTree> {
  const roots = await api().getTree();
  const visibleRoots = roots.length === 1 && !roots[0]?.title
    ? roots[0]?.children ?? []
    : roots;
  const bookmarks: LibraryTree['bookmarks'] = [];
  collectBookmarks(visibleRoots, null, bookmarks);
  return { folders: foldersFromNodes(visibleRoots, true), bookmarks };
}

function defaultParentId(roots: BookmarkNode[]): string {
  const firstFolder = roots.flatMap((root) => root.children ?? []).find((node) => Boolean(node.children));
  if (firstFolder) return firstFolder.id;
  const fallback = roots.find((root) => Boolean(root.children));
  if (fallback) return fallback.id;
  throw new Error('浏览器没有可用的书签文件夹。');
}

async function resolveParentId(parentId: string | null) {
  if (parentId) return parentId;
  const roots = await api().getTree();
  return defaultParentId(roots);
}

export async function createBrowserBookmark(value: { title: string; url: string; parentId: string | null }) {
  return api().create({ parentId: await resolveParentId(value.parentId), title: value.title, url: value.url });
}

export async function createBrowserFolder(value: { title: string; parentId: string | null }) {
  await api().create({ parentId: await resolveParentId(value.parentId), title: value.title });
}

export async function updateBrowserNode(id: string, value: { title: string; url?: string }) {
  await api().update(id, value);
}

export async function moveBrowserNode(id: string, parentId: string | null) {
  await api().move(id, { parentId: await resolveParentId(parentId) });
}

export async function saveBrowserNodeOrder(order: NodeOrder) {
  const bookmarks = api();
  const siblings = findNodeSiblings(await bookmarks.getTree(), order.id);
  const current = siblings?.nodes.map((node) => node.id) ?? [];
  if (!siblings || siblings.parentId !== order.parentId || current.length !== order.originalSiblingIds.length || current.some((id, index) => id !== order.originalSiblingIds[index])) {
    throw new Error('书签或文件夹顺序已变化，请刷新后重试');
  }
  const index = order.siblingIds.indexOf(order.id);
  // Chromium interprets the destination before removing the source node.
  const destination = current.indexOf(order.id) < index ? index + 1 : index;
  const moved = await bookmarks.move(order.id, { parentId: siblings.parentId!, index: destination });
  // Browsers that use the final index can land one slot further down.
  if (moved.index !== undefined && moved.index !== index) await bookmarks.move(order.id, { parentId: siblings.parentId!, index });
}

export async function deleteBrowserNode(id: string) {
  await api().removeTree(id);
}

/** A native cross-folder drop uses the target's actual sibling index. */
export async function placeBrowserBookmark(id: string, targetId: string, placement: 'before' | 'after') {
  const bookmarks = api();
  const target = findNodeSiblings(await bookmarks.getTree(), targetId);
  if (!target?.parentId || !target.nodes.some((node) => node.id === targetId && node.url)) throw new Error('目标书签已变化，请刷新后重试');
  const index = target.nodes.findIndex((node) => node.id === targetId) + Number(placement === 'after');
  await bookmarks.move(id, { parentId: target.parentId, index });
}
