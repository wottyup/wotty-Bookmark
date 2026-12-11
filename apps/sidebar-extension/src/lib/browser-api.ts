import { browser, callExtensionApi } from './extension-api';
import { SIDEBAR_OPEN_BOOKMARK_OPERATION, SIDEBAR_OPEN_BOOKMARKS_OPERATION, type OpenBookmarksResult } from './sidebar-messages';

export interface BookmarkNode {
  systemRoot?: string | null;
  id: string;
  title: string;
  url?: string;
  parentId?: string;
  index?: number;
  children?: BookmarkNode[];
}

interface BrowserBookmarkApi {
  getTree(): Promise<BookmarkNode[]>;
  create(details: { parentId: string; title: string; url?: string }): Promise<BookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode>;
  move(id: string, destination: { parentId?: string; index?: number }): Promise<BookmarkNode>;
  removeTree(id: string): Promise<void>;
}

interface BookmarkListener {
  addListener(listener: (...args: any[]) => void): void;
  removeListener(listener: (...args: any[]) => void): void;
}

interface TabsApi {
  query(queryInfo: { active?: boolean; currentWindow?: boolean }): Promise<Array<{ title?: string; url?: string }>>;
  get(id: number): Promise<{ title?: string; url?: string }>;
  getCurrent(): Promise<{ id?: number; title?: string; url?: string } | undefined>;
  create(details: { url: string }): Promise<unknown>;
  remove(id: number): Promise<void>;
  onActivated?: BookmarkListener;
}

interface BrowserGlobals {
  browser?: { tabs?: TabsApi; bookmarks?: BrowserBookmarkApi };
  chrome?: { tabs?: TabsApi; bookmarks?: BrowserBookmarkApi };
}

function getGlobals(): BrowserGlobals {
  return globalThis as unknown as BrowserGlobals;
}

export async function getActiveTab(): Promise<{ title: string; url: string } | null> {
  const tabs = browser.tabs;

  if (!tabs) {
    return null;
  }

  const embedded = typeof window !== 'undefined' && window.parent !== window;
  const sourceTabId = typeof window !== 'undefined' && !embedded
    ? Number(new URLSearchParams(window.location.search).get('sourceTab'))
    : NaN;
  const tab = embedded
    ? await tabs.getCurrent()
    : Number.isSafeInteger(sourceTabId) && sourceTabId > 0
      ? await tabs.get(sourceTabId).catch(() => null)
      : (await tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab?.url || /^(chrome|edge|about|brave|opera):/i.test(tab.url)) {
    return null;
  }

  return {
    title: tab.title?.trim() || tab.url,
    url: tab.url,
  };
}

export async function closeMobilePage(): Promise<void> {
  if (window.parent !== window && new URLSearchParams(window.location.search).get('mobile') === '1') {
    window.parent.postMessage({ type: 'wotty-bookmark:close-mobile-panel' }, '*');
    return;
  }
  const tab = await browser.tabs.getCurrent();
  if (tab?.id == null) throw new Error('无法关闭当前书签页');
  await browser.tabs.remove(tab.id);
}

export async function openBookmark(url: string): Promise<void> {
  await callExtensionApi(SIDEBAR_OPEN_BOOKMARK_OPERATION, [url]);
}

export function openBookmarks(urls: string[]): Promise<OpenBookmarksResult> {
  return callExtensionApi<OpenBookmarksResult>(SIDEBAR_OPEN_BOOKMARKS_OPERATION, [urls]);
}

export function getTabsApi(): TabsApi | undefined {
  return browser.tabs;
}

export function getBookmarksApi(): BrowserBookmarkApi | undefined {
  return browser.bookmarks as BrowserBookmarkApi;
}
