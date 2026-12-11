import { describe, expect, it } from 'vitest';
import type { CreatedLibraryBookmark, LibraryTree } from './library';
import { toNodes } from './library-nodes';
import { addCreatedBookmark } from './quick-save';

const makeTree = (): LibraryTree => ({
  folders: [{ id: 'bar', title: '收藏夹栏', position: 0, systemRoot: 'bookmark_bar', bookmarkCount: 1, children: [
    { id: 'nested', title: '资料', position: 1, bookmarkCount: 0, children: [] },
  ] }, { id: 'other', title: '其他收藏夹', position: 1, bookmarkCount: 0, children: [] }],
  bookmarks: [{ id: 'first', title: 'First', url: 'https://first.test/', parentId: 'bar', position: 0, folderPath: '收藏夹栏' }],
});
const created: CreatedLibraryBookmark = { id: 'new', title: 'New', url: 'https://new.test/', parentId: 'bar', position: 2 };

describe('confirmed quick save', () => {
  it('keeps the server position among mixed siblings and leaves the old tree untouched', () => {
    const tree = makeTree();
    const next = addCreatedBookmark(tree, created);
    expect(toNodes(next)[0]?.children?.map((node) => node.id)).toEqual(['first', 'nested', 'new']);
    expect(next.bookmarks.at(-1)).toEqual({ ...created, folderPath: '收藏夹栏' });
    expect(tree.bookmarks).toHaveLength(1);
    expect(tree.folders[0]?.bookmarkCount).toBe(1);
    expect(next.folders[1]).toBe(tree.folders[1]);
  });

  it('updates counts along the complete parent path for a nested save', () => {
    const next = addCreatedBookmark(makeTree(), { ...created, parentId: 'nested', position: 0 });
    expect(next.bookmarks.at(-1)?.folderPath).toBe('收藏夹栏 / 资料');
    expect(next.folders[0]?.bookmarkCount).toBe(2);
    expect(next.folders[0]?.children[0]?.bookmarkCount).toBe(1);
  });

  it('does not duplicate a confirmed node or double-count it', () => {
    const next = addCreatedBookmark(makeTree(), created);
    expect(addCreatedBookmark(next, created)).toBe(next);
    expect(next.bookmarks.filter((bookmark) => bookmark.id === created.id)).toHaveLength(1);
    expect(next.folders[0]?.bookmarkCount).toBe(2);
  });

  it('waits for the actual folder tree when a stale cache has no confirmed parent', () => {
    const tree = makeTree();
    expect(addCreatedBookmark(tree, { ...created, parentId: 'new-system-root' })).toBe(tree);
  });

  it('appends after folders when a browser omits its created node index', () => {
    const next = addCreatedBookmark(makeTree(), { ...created, position: undefined });
    expect(next.bookmarks.at(-1)?.position).toBe(2);
    expect(toNodes(next)[0]?.children?.map((node) => node.id)).toEqual(['first', 'nested', 'new']);
  });
});
