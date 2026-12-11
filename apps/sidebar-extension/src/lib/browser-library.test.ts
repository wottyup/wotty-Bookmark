import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBrowserBookmark, createBrowserFolder, deleteBrowserNode, getBrowserLibrary, moveBrowserNode, placeBrowserBookmark, saveBrowserNodeOrder, updateBrowserNode } from './browser-library';
import { planNodeOrder } from './bookmark-order';
import type { BookmarkNode } from './browser-api';

const bookmarks = {
  getTree: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  move: vi.fn(),
  removeTree: vi.fn(),
};

vi.mock('./browser-api', async () => {
  const actual = await vi.importActual<typeof import('./browser-api')>('./browser-api');
  return { ...actual, getBookmarksApi: () => bookmarks };
});

describe('browser bookmark library', () => {
  afterEach(() => { vi.clearAllMocks(); });

  it('converts the browser bookmark tree into the sidebar library shape', async () => {
    bookmarks.getTree.mockResolvedValue([{ id: 'root', title: '', children: [{ id: 'bar', title: '书签栏', children: [{ id: 'one', title: 'Example', url: 'https://example.com' }] }] }]);

    await expect(getBrowserLibrary()).resolves.toEqual({
      folders: [{ id: 'bar', title: '书签栏', position: 0, bookmarkCount: 1, children: [], systemRoot: 'bookmark_bar' }],
      bookmarks: [{ id: 'one', title: 'Example', url: 'https://example.com', position: 0, parentId: 'bar', folderPath: '' }],
    });
  });

  it('uses the requested parent and resolves the default browser folder when needed', async () => {
    bookmarks.getTree.mockResolvedValue([{ id: 'root', title: '', children: [{ id: 'bar', title: '书签栏', children: [] }] }]);
    bookmarks.create.mockResolvedValue({ id: 'created' });

    await createBrowserBookmark({ title: 'Example', url: 'https://example.com', parentId: 'bar' });
    await createBrowserFolder({ title: 'News', parentId: null });

    expect(bookmarks.create).toHaveBeenNthCalledWith(1, { parentId: 'bar', title: 'Example', url: 'https://example.com' });
    expect(bookmarks.create).toHaveBeenNthCalledWith(2, { parentId: 'bar', title: 'News' });
  });

  it('delegates edit, move, and delete operations to the browser API', async () => {
    bookmarks.getTree.mockResolvedValue([{ id: 'root', title: '', children: [{ id: 'bar', title: '书签栏', children: [] }] }]);

    await updateBrowserNode('one', { title: 'Updated', url: 'https://updated.example.com' });
    await moveBrowserNode('one', null);
    await deleteBrowserNode('one');

    expect(bookmarks.update).toHaveBeenCalledWith('one', { title: 'Updated', url: 'https://updated.example.com' });
    expect(bookmarks.move).toHaveBeenCalledWith('one', { parentId: 'bar' });
    expect(bookmarks.removeTree).toHaveBeenCalledWith('one');
  });

  it.each(['before-removal', 'final-index'])('persists upward and downward sorts with %s native indexes and interleaved folders', async (semantics) => {
    const children: BookmarkNode[] = [{ id: 'a', title: 'A', url: 'https://a.test' }, { id: 'folder', title: 'Folder', children: [{ id: 'nested', title: 'Nested', url: 'https://nested.test' }] }, { id: 'b', title: 'B', url: 'https://b.test' }, { id: 'c', title: 'C', url: 'https://c.test' }];
    const roots = [{ id: '0', title: '', children: [{ id: 'bar', title: 'Bar', children }] }];
    bookmarks.getTree.mockImplementation(async () => structuredClone(roots));
    bookmarks.move.mockImplementation(async (id: string, destination: { index: number }) => {
      const previous = children.findIndex((node) => node.id === id);
      const [node] = children.splice(previous, 1);
      const index = Math.min(children.length, destination.index - Number(semantics === 'before-removal' && previous < destination.index));
      children.splice(index, 0, node!);
      return { ...node, index };
    });
    await saveBrowserNodeOrder(planNodeOrder(roots, 'a', 'c', 'after')!);
    expect(children.map((n) => n.id)).toEqual(['folder', 'b', 'c', 'a']);
    await saveBrowserNodeOrder(planNodeOrder(roots, 'a', 'b', 'before')!);
    expect(children.map((n) => n.id)).toEqual(['folder', 'a', 'b', 'c']);
    expect(bookmarks.move.mock.calls.every(([id]) => id === 'a')).toBe(true);
    await saveBrowserNodeOrder(planNodeOrder(roots, 'folder', 'b', 'after')!);
    expect(children.map((node) => node.id)).toEqual(['a', 'b', 'folder', 'c']);
    await saveBrowserNodeOrder(planNodeOrder(roots, 'folder', 'a', 'before')!);
    expect(children.map((node) => node.id)).toEqual(['folder', 'a', 'b', 'c']);
    expect(children[0]!.children).toEqual([{ id: 'nested', title: 'Nested', url: 'https://nested.test' }]);
  });

  it('drops a bookmark from a child folder at an exact position in the browser bar', async () => {
    bookmarks.getTree.mockResolvedValue([{ id: '0', title: '', children: [{ id: 'bar', title: '书签栏', children: [
      { id: 'a', title: 'A', url: 'https://a.test' },
      { id: 'folder', title: 'Folder', children: [{ id: 'moving', title: 'Moving', url: 'https://moving.test' }] },
      { id: 'b', title: 'B', url: 'https://b.test' },
    ] }] }]);
    await placeBrowserBookmark('moving', 'b', 'after');
    expect(bookmarks.move).toHaveBeenLastCalledWith('moving', { parentId: 'bar', index: 3 });
    await placeBrowserBookmark('moving', 'a', 'before');
    expect(bookmarks.move).toHaveBeenLastCalledWith('moving', { parentId: 'bar', index: 0 });
  });

  it('rejects an order changed in another client before making native writes', async () => {
    const roots = [{ id: 'bar', title: 'Bar', children: [{ id: 'a', title: 'A', url: 'https://a.test' }, { id: 'b', title: 'B', url: 'https://b.test' }] }];
    const order = planNodeOrder(roots, 'a', 'b', 'after')!;
    roots[0]!.children.reverse();
    bookmarks.getTree.mockResolvedValue(roots);
    await expect(saveBrowserNodeOrder(order)).rejects.toThrow('书签或文件夹顺序已变化');
    expect(bookmarks.move).not.toHaveBeenCalled();
  });
});
