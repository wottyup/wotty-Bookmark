import type { BookmarkNode } from './browser-api';
import type { LibraryBookmark, LibraryFolder, LibraryTree } from './library';

type PositionedNode = { node: BookmarkNode; position?: number; fallbackIndex: number };

function orderNodes(items: PositionedNode[]): BookmarkNode[] {
  const hasPositions = items.every((item) => Number.isSafeInteger(item.position) && item.position! >= 0);
  return items.sort((left, right) => {
    const leftPosition = hasPositions ? left.position! : left.fallbackIndex;
    const rightPosition = hasPositions ? right.position! : right.fallbackIndex;
    return leftPosition - rightPosition || left.fallbackIndex - right.fallbackIndex;
  }).map(({ node }) => node);
}

/** Rebuild the server/browser tree without separating folders from their sibling bookmarks. */
export function toNodes(tree: LibraryTree): BookmarkNode[] {
  const folders = new Map<string, BookmarkNode>();
  const siblings = new Map<string | null, PositionedNode[]>();
  let fallbackIndex = 0;

  const add = (parentId: string | null, node: BookmarkNode, position?: number) => {
    const items = siblings.get(parentId) ?? [];
    items.push({ node, position, fallbackIndex: fallbackIndex++ });
    siblings.set(parentId, items);
  };

  const collectFolder = (folder: LibraryFolder, parentId: string | null) => {
    const node: BookmarkNode = { id: folder.id, title: folder.title, parentId: parentId ?? undefined, systemRoot: folder.systemRoot, children: [] };
    folders.set(folder.id, node);
    add(parentId, node, folder.position);
    folder.children.forEach((child) => collectFolder(child, folder.id));
  };
  tree.folders.forEach((folder) => collectFolder(folder, null));

  tree.bookmarks.forEach((bookmark: LibraryBookmark) => {
    const node: BookmarkNode = {
      id: bookmark.id,
      title: bookmark.title,
      url: bookmark.url,
      parentId: bookmark.parentId ?? undefined,
    };
    add(bookmark.parentId && folders.has(bookmark.parentId) ? bookmark.parentId : null, node, bookmark.position);
  });

  for (const [folderId, folder] of folders) folder.children = orderNodes(siblings.get(folderId) ?? []);
  const roots = siblings.get(null) ?? [];
  const rootBookmarks = roots.filter(({ node }) => Boolean(node.url));
  const rootFolders = roots.filter(({ node }) => !node.url);
  return [...orderNodes(rootBookmarks), ...orderNodes(rootFolders)];
}

/** Reshape only a read-only legacy cache while the server migrates its real tree. */
export function normalizeCachedLibrary(tree: LibraryTree): LibraryTree {
  if (tree.folders.some((folder) => folder.systemRoot === 'bookmark_bar')) return tree;
  const bar = tree.folders.find((folder) => /^(收藏夹栏|书签栏|書籤列|bookmarks bar|favorites bar|favourites bar)$/i.test(folder.title.trim()));
  const id = bar?.id ?? '__wotty_legacy_bookmark_bar__';
  const others = tree.folders.filter((folder) => folder !== bar && /^(其他收藏夹|其他书签|其它书签|other bookmarks|other favorites|other favourites|移动设备收藏夹|移动设备书签|移动书签|mobile bookmarks|mobile favorites|mobile favourites)$/i.test(folder.title.trim()));
  const displaced = tree.folders.filter((folder) => folder !== bar && !others.includes(folder));
  const lastPosition = Math.max(-1, ...(bar?.children ?? []).map((folder) => folder.position ?? 0), ...tree.bookmarks.filter((bookmark) => bookmark.parentId === id).map((bookmark) => bookmark.position ?? 0));
  const moved = [...displaced, ...tree.bookmarks.filter((bookmark) => !bookmark.parentId)]
    .map((node, index) => ({ id: node.id, position: node.position ?? index }))
    .sort((left, right) => left.position - right.position || (left.id < right.id ? -1 : 1));
  const positions = new Map(moved.map((node, index) => [node.id, lastPosition + index + 1]));
  const folders: LibraryFolder[] = [{
    id, title: bar?.title ?? '收藏夹栏', position: 0, bookmarkCount: 0, systemRoot: 'bookmark_bar',
    children: [...(bar?.children ?? []), ...displaced.map((folder) => ({ ...folder, position: positions.get(folder.id) }))],
  }, ...others.map((folder) => ({ ...folder, systemRoot: /移动|mobile/i.test(folder.title) ? 'mobile' : 'other' }))];
  const paths = new Map<string, string>();
  const collectPaths = (items: LibraryFolder[], prefix = '') => items.forEach((folder) => {
    const path = prefix ? `${prefix} / ${folder.title}` : folder.title;
    paths.set(folder.id, path);
    collectPaths(folder.children, path);
  });
  collectPaths(folders);
  const bookmarks = tree.bookmarks.map((bookmark) => {
    const parentId = bookmark.parentId ?? id;
    return { ...bookmark, parentId, folderPath: paths.get(parentId) ?? bookmark.folderPath, position: positions.get(bookmark.id) ?? bookmark.position };
  });
  folders[0]!.bookmarkCount = bookmarks.filter((bookmark) => bookmark.parentId === id || bookmark.folderPath.startsWith(`${folders[0]!.title} / `)).length;
  return { folders, bookmarks };
}
