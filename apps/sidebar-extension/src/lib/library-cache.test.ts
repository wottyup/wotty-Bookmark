import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCachedLibrary, saveCachedLibrary } from './library-cache';
import type { LibraryTree } from './library';

const storage = new Map<string, unknown>();

vi.mock('./extension-api', () => ({
  browser: {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: storage.get(key) })),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.entries(values).forEach(([key, value]) => storage.set(key, value));
        }),
      },
    },
  },
}));

const connection = {
  serverUrl: 'https://bookmarks.example.com',
  token: 'sidebar-token',
  loginIdentifier: 'me',
  connectedAt: '2026-11-02T00:00:00Z',
};

describe('cloud library cache', () => {
  afterEach(() => storage.clear());

  it('persists and restores a library larger than the former 2 MiB cutoff', async () => {
    const tree: LibraryTree = {
      folders: [],
      bookmarks: Array.from({ length: 15_000 }, (_, index) => ({
        id: String(index).padStart(36, '0'),
        title: `资料页面 ${index}`,
        url: `https://example.com/articles/${index}?source=bookmark`,
        position: index,
        parentId: null,
        folderPath: '',
      })),
    };
    expect(new TextEncoder().encode(JSON.stringify(tree)).byteLength).toBeGreaterThan(2 * 1024 * 1024);

    await saveCachedLibrary(connection, tree);
    const cached = await loadCachedLibrary(connection);
    expect(cached?.tree.bookmarks).toHaveLength(15_000);
    expect(cached?.tree.bookmarks[14_999]).toEqual({ ...tree.bookmarks[14_999], parentId: cached?.tree.folders[0]?.id, folderPath: '收藏夹栏' });
    expect(cached?.tree.folders[0]?.systemRoot).toBe('bookmark_bar');
    expect(cached?.savedAt).toBeTruthy();
  });

  it('restores a legacy cache inside its existing bar without changing ids or mixed order', async () => {
    const tree: LibraryTree = {
      folders: [
        { id: 'bar', title: '收藏夹栏', position: 2, bookmarkCount: 1, children: [] },
        { id: 'work', title: 'Work', position: 1, bookmarkCount: 1, children: [] },
        { id: 'other', title: '其他收藏夹', position: 3, bookmarkCount: 1, children: [] },
      ],
      bookmarks: [
        { id: 'existing', title: 'Existing', url: 'https://existing.test', parentId: 'bar', position: 0, folderPath: '收藏夹栏' },
        { id: 'loose', title: 'Loose', url: 'https://loose.test', parentId: null, position: 0, folderPath: '' },
        { id: 'nested', title: 'Nested', url: 'https://nested.test', parentId: 'work', position: 0, folderPath: 'Work' },
        { id: 'other-bookmark', title: 'Other', url: 'https://other.test', parentId: 'other', position: 0, folderPath: '其他收藏夹' },
      ],
    };
    await saveCachedLibrary(connection, tree);
    const cached = (await loadCachedLibrary(connection))!.tree;
    expect(cached.folders.map((folder) => folder.id)).toEqual(['bar', 'other']);
    expect(cached.folders[0]?.children[0]?.id).toBe('work');
    expect(cached.folders[0]?.children[0]?.position).toBe(2);
    expect(cached.folders[0]?.bookmarkCount).toBe(3);
    expect(cached.bookmarks.find((bookmark) => bookmark.id === 'loose')).toMatchObject({ parentId: 'bar', position: 1 });
    expect(cached.bookmarks.find((bookmark) => bookmark.id === 'nested')?.folderPath).toBe('收藏夹栏 / Work');
    expect(tree.bookmarks[1]?.parentId).toBeNull();
  });

  it('keeps caches separated by server account', async () => {
    await saveCachedLibrary(connection, { folders: [], bookmarks: [] });
    await expect(loadCachedLibrary({ ...connection, loginIdentifier: 'someone-else' })).resolves.toBeNull();
  });
});
