import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLibraryBookmark, getLibrary, moveLibraryNode, saveLibraryNodeOrder } from './library';
import { loadSidebarLocale, loadSidebarSourceMode, refreshSidebarLocale, refreshSidebarPreferences } from './preferences';

const storage = new Map<string, unknown>();

vi.mock('./extension-api', () => ({
  browser: {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: storage.get(key) })),
        set: vi.fn(async (values: Record<string, unknown>) => { Object.entries(values).forEach(([key, value]) => storage.set(key, value)); }),
      },
    },
    runtime: {
      sendMessage: vi.fn(async (message: { url: string; init?: RequestInit }) => {
        const response = await fetch(message.url, message.init);
        return { status: response.status, body: await response.text() };
      }),
    },
  },
}));

const connection = { serverUrl: 'https://bookmarks.example.com', token: 'sidebar-token', loginIdentifier: 'me', connectedAt: '2026-09-12T00:00:00Z' };

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

describe('server library client', () => {
  afterEach(() => { vi.unstubAllGlobals(); storage.clear(); });

  it('uses the authenticated server library routes, not browser bookmark APIs', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ folders: [], bookmarks: [] }))
      .mockResolvedValueOnce(response({ node: {} }))
      .mockResolvedValueOnce(response({ moved: true }));
    vi.stubGlobal('fetch', fetchMock);

    await getLibrary(connection);
    await createLibraryBookmark(connection, { title: 'Example', url: 'https://example.com', parentId: 'folder-1' });
    await moveLibraryNode(connection, 'node/one', null);

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['https://bookmarks.example.com/api/v1/library', 'GET'],
      ['https://bookmarks.example.com/api/v1/library/bookmarks', 'POST'],
      ['https://bookmarks.example.com/api/v1/library/nodes/node%2Fone/move', 'POST'],
    ]);
    const bookmarkRequest = fetchMock.mock.calls[1];
    expect(bookmarkRequest).toBeDefined();
    expect(new Headers(bookmarkRequest![1].headers).get('authorization')).toBe('Bearer sidebar-token');
    expect(JSON.parse(bookmarkRequest![1].body as string)).toEqual({ title: 'Example', url: 'https://example.com', parentId: 'folder-1' });
  });

  it('loads and caches the account language using the sidebar bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ language: 'en', sourceMode: 'server' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadSidebarLocale()).resolves.toBe('zh-CN');
    await expect(refreshSidebarLocale(connection)).resolves.toBe('en');
    await expect(loadSidebarLocale()).resolves.toBe('en');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://bookmarks.example.com/api/v1/preferences',
      { headers: { authorization: 'Bearer sidebar-token' } },
    );
  });

  it.each(['a', 'folder'])('saves node %s relative to its target with a complete sibling concurrency guard', async (id) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ reordered: true })).mockResolvedValueOnce(response({ message: '书签顺序已变化，请刷新后重试' }, 400));
    vi.stubGlobal('fetch', fetchMock);
    const order = { id, targetId: 'b', placement: 'after' as const, parentId: null, originalSiblingIds: ['a', 'folder', 'b'], siblingIds: id === 'a' ? ['folder', 'b', 'a'] : ['a', 'b', 'folder'] };
    await saveLibraryNodeOrder(connection, order);
    expect(fetchMock.mock.calls[0]![0]).toBe('https://bookmarks.example.com/api/v1/library/nodes/reorder');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ id, targetId: 'b', placement: 'after', originalSiblingIds: ['a', 'folder', 'b'] });
    await expect(saveLibraryNodeOrder(connection, order)).rejects.toThrow('书签顺序已变化');
  });

  it('defaults to server mode and caches the account bookmark source', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ language: 'zh-CN', sourceMode: 'browser' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadSidebarSourceMode()).resolves.toBe('server');
    await expect(refreshSidebarPreferences(connection)).resolves.toEqual({ language: 'zh-CN', sourceMode: 'browser' });
    await expect(loadSidebarSourceMode()).resolves.toBe('browser');
  });
});
