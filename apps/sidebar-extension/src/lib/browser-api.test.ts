import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, callExtensionApi } from './extension-api';
import { getActiveTab, openBookmark, openBookmarks } from './browser-api';
import { SIDEBAR_OPEN_BOOKMARK_OPERATION, SIDEBAR_OPEN_BOOKMARKS_OPERATION } from './sidebar-messages';

vi.mock('./extension-api', () => ({ browser: { tabs: { query: vi.fn(), get: vi.fn(), getCurrent: vi.fn() } }, callExtensionApi: vi.fn() }));

describe('bookmark source tab', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it('uses the iframe owner even if a different browser tab is active', async () => {
    vi.stubGlobal('window', { parent: {}, location: { search: '' } });
    vi.mocked(browser.tabs.getCurrent).mockResolvedValue({ id: 10, title: '  Owner page  ', url: 'https://owner.test/' });
    vi.mocked(browser.tabs.query).mockResolvedValue([{ id: 20, title: 'Other tab', url: 'https://other.test/' }]);
    expect(await getActiveTab()).toEqual({ title: 'Owner page', url: 'https://owner.test/' });
    expect(browser.tabs.query).not.toHaveBeenCalled();
  });

  it('keeps the explicit source tab used by the standalone mobile page', async () => {
    const page = { parent: null as unknown, location: { search: '?mobile=1&sourceTab=10' } };
    page.parent = page;
    vi.stubGlobal('window', page);
    vi.mocked(browser.tabs.get).mockResolvedValue({ id: 10, title: 'Mobile source', url: 'https://mobile.test/' });
    expect(await getActiveTab()).toEqual({ title: 'Mobile source', url: 'https://mobile.test/' });
    expect(browser.tabs.get).toHaveBeenCalledWith(10);
    expect(browser.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it('leaves internal browser pages unavailable and falls back to the owner URL for blank titles', async () => {
    vi.stubGlobal('window', { parent: {}, location: { search: '' } });
    vi.mocked(browser.tabs.getCurrent).mockResolvedValueOnce({ url: 'edge://extensions/' }).mockResolvedValueOnce({ title: ' ', url: 'https://owner.test/' });
    expect(await getActiveTab()).toBeNull();
    expect(await getActiveTab()).toEqual({ title: 'https://owner.test/', url: 'https://owner.test/' });
  });
});

describe('opening bookmarks', () => {
  afterEach(() => { vi.resetAllMocks(); });

  it('submits a whole batch in one background request and returns its result', async () => {
    vi.mocked(callExtensionApi).mockResolvedValueOnce({ opened: 2, failed: 1 });
    const urls = ['https://one.test/', 'https://two.test/', 'javascript:void(0)'];
    await expect(openBookmarks(urls)).resolves.toEqual({ opened: 2, failed: 1 });
    expect(callExtensionApi).toHaveBeenCalledExactlyOnceWith(SIDEBAR_OPEN_BOOKMARKS_OPERATION, [urls]);
  });

  it('delegates opening and closing to one background operation', async () => {
    vi.mocked(callExtensionApi).mockResolvedValueOnce({ id: 11 });
    await openBookmark('https://bookmark.test/');
    expect(callExtensionApi).toHaveBeenCalledExactlyOnceWith(SIDEBAR_OPEN_BOOKMARK_OPERATION, ['https://bookmark.test/']);
  });

  it('propagates opening failures so the caller can show a retry message', async () => {
    const error = new Error('Tab creation failed');
    vi.mocked(callExtensionApi).mockRejectedValueOnce(error);
    await expect(openBookmark('https://bookmark.test/')).rejects.toBe(error);
  });
});
