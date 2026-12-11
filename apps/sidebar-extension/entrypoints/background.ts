import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { openSidebarBookmark, openSidebarBookmarks } from '../src/lib/sidebar-navigation';
import { SIDEBAR_OPEN_BOOKMARK_OPERATION, SIDEBAR_OPEN_BOOKMARKS_OPERATION } from '../src/lib/sidebar-messages';
import { API_REQUEST_MESSAGE, requestApi, type ApiRequestMessage } from '../src/lib/extension-network';
import { ADMIN_FAVICON_AUTHORIZE, AdminFaviconError, authorizeAdminFavicons } from '../src/lib/admin-favicon-authorization';
import type { BackendConnection } from '../src/lib/backend';
import { DRAWER_LOAD_MESSAGE } from '../src/lib/floating-drawer';

const TOGGLE_FLOATING_SIDEBAR_MESSAGE = 'wotty-bookmark:toggle-floating-sidebar';
const TOGGLE_SIDEBAR_COMMAND = 'toggle-sidebar';
const OPEN_MOBILE_PAGE_MESSAGE = 'wotty-bookmark:open-mobile-page';
const FLOATING_SIDEBAR_SCRIPT = '/content-scripts/floating-sidebar.js';
const FRAME_API_REQUEST = 'wotty-bookmark:frame-api-request';
const MOBILE_PAGE_PATH = '/sidebar-frame.html';

async function injectFloatingSidebar(tabId: number) {
  await browser.scripting.executeScript({
    target: { tabId },
    files: [FLOATING_SIDEBAR_SCRIPT],
  });
}

async function toggleFloatingSidebar(tabId: number | undefined) {
  if (tabId == null) return false;

  try {
    await browser.tabs.sendMessage(tabId, { type: TOGGLE_FLOATING_SIDEBAR_MESSAGE });
    return true;
  } catch {
    try {
      // A tab opened before extension installation may lack a content script.
      await injectFloatingSidebar(tabId);
      await browser.tabs.sendMessage(tabId, { type: TOGGLE_FLOATING_SIDEBAR_MESSAGE });
      return true;
    } catch {
      // Browser-internal pages and restricted sites cannot host page overlays.
      return false;
    }
  }
}

async function replaceFloatingSidebar(tabId: number) {
  await browser.scripting.executeScript({
    target: { tabId },
    func: () => {
      const host = document.getElementById('wotty-bookmark-floating-sidebar');
      if (!host) return;
      const isOpen = host.getAttribute('data-open') === 'true';
      host.remove();
      if (isOpen) document.documentElement.setAttribute('data-wotty-sidebar-restore-open', 'true');
    },
  });
  await injectFloatingSidebar(tabId);
}

async function isAndroidBrowser() {
  try {
    return (await browser.runtime.getPlatformInfo()).os === 'android';
  } catch {
    return /Android/i.test(navigator.userAgent);
  }
}

async function openMobilePage(tab: { id?: number; url?: string }) {
  const pageUrl = browser.runtime.getURL(MOBILE_PAGE_PATH);
  if (tab.url?.startsWith(`${pageUrl}?mobile=1`)) {
    if (tab.id != null) await browser.tabs.remove(tab.id);
    return;
  }
  const url = new URL(pageUrl);
  url.searchParams.set('mobile', '1');
  if (tab.id != null && /^https?:\/\//.test(tab.url ?? '')) url.searchParams.set('sourceTab', String(tab.id));
  await browser.tabs.create({ url: url.toString() });
}

async function handleSidebarAction(tab: { id?: number; url?: string }) {
  const android = await isAndroidBrowser();
  if (!android) {
    await toggleFloatingSidebar(tab.id);
    return;
  }
  if (!await toggleFloatingSidebar(tab.id)) await openMobilePage(tab);
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== ADMIN_FAVICON_AUTHORIZE) return undefined;
    return (async () => {
      const stored = await browser.storage.local.get('bookmark-vault.sidebar-connection');
      const connection = stored['bookmark-vault.sidebar-connection'] as BackendConnection | undefined;
      return authorizeAdminFavicons(connection ?? null, { url: sender.url, frameId: sender.frameId }, message, async (path, token) => {
        const result = await requestApi({ type: API_REQUEST_MESSAGE, url: connection!.serverUrl.replace(/\/+$/, '') + path, init: { headers: { authorization: `Bearer ${token}` } } });
        if (result.status !== 200) throw new AdminFaviconError('session-expired', '插件或后台登录已过期，请重新连接');
        return JSON.parse(result.body);
      });
    })().catch((error: unknown) => ({ error: error instanceof Error ? error.message : '无法核对插件连接', code: error instanceof AdminFaviconError ? error.code : 'unavailable' }));
  });
  browser.runtime.onMessage.addListener((message: { type?: string; operation?: string; args?: unknown[] }, sender) => {
    if (message?.type === DRAWER_LOAD_MESSAGE) {
      if (sender.tab?.id == null || sender.frameId !== 0 || !/^https?:\/\//.test(sender.url ?? '')) return undefined;
      return browser.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [0] }, files: ['/drawer-host.js'] }).then(() => true);
    }
    if (message?.type === OPEN_MOBILE_PAGE_MESSAGE) {
      if (!sender.tab || !/^https?:\/\//.test(sender.tab.url ?? '')) throw new Error('无法获取来源网页');
      return openMobilePage(sender.tab);
    }
    if (message?.type !== FRAME_API_REQUEST || !Array.isArray(message.args)) return undefined;
    const [first, second] = message.args;
    if (message.operation === SIDEBAR_OPEN_BOOKMARKS_OPERATION) {
      if (!Array.isArray(first) || !first.every((url): url is string => typeof url === 'string')) throw new Error('无效的书签地址列表');
      const standalone = sender.url?.startsWith(browser.runtime.getURL(MOBILE_PAGE_PATH));
      if (!sender.tab && !standalone) throw new Error('无法获取书签来源页面');
      const sourceId = standalone ? Number(new URL(sender.url!).searchParams.get('sourceTab')) : NaN;
      return openSidebarBookmarks(first, Number.isSafeInteger(sourceId) && sourceId > 0 ? sourceId : sender.tab?.id);
    }
    if (!sender.tab) return undefined;
    switch (message.operation) {
      case SIDEBAR_OPEN_BOOKMARK_OPERATION: {
        if (sender.tab.id == null || typeof first !== 'string') throw new Error('无法获取书签来源页面');
        return openSidebarBookmark(first, sender.tab.id);
      }
      case 'storage.get': return browser.storage.local.get(first as string | string[]);
      case 'storage.set': return browser.storage.local.set(first as Record<string, unknown>);
      case 'storage.remove': return browser.storage.local.remove(first as string | string[]);
      case 'runtime.sendMessage': {
        const request = first as ApiRequestMessage;
        if (request?.type !== API_REQUEST_MESSAGE || typeof request.url !== 'string') throw new Error('无效的 API 请求');
        return requestApi(request);
      }
      case 'tabs.query': return browser.tabs.query(first as Parameters<typeof browser.tabs.query>[0]);
      case 'tabs.getCurrent': return Promise.resolve(sender.tab);
      case 'tabs.create': return browser.tabs.create(first as Parameters<typeof browser.tabs.create>[0]);
      case 'bookmarks.getTree': return browser.bookmarks.getTree();
      case 'bookmarks.create': return browser.bookmarks.create(first as Parameters<typeof browser.bookmarks.create>[0]);
      case 'bookmarks.update': return browser.bookmarks.update(first as string, second as Parameters<typeof browser.bookmarks.update>[1]);
      case 'bookmarks.move': return browser.bookmarks.move(first as string, second as Parameters<typeof browser.bookmarks.move>[1]);
      case 'bookmarks.removeTree': return browser.bookmarks.removeTree(first as string);
      default: throw new Error('不支持的扩展操作');
    }
  });

  browser.runtime.onMessage.addListener((message: ApiRequestMessage) => {
    if (message?.type !== API_REQUEST_MESSAGE || typeof message.url !== 'string') return undefined;
    return requestApi(message).catch((error: unknown) => ({
      error: error instanceof DOMException && error.name === 'TimeoutError'
        ? '服务器请求超时，请检查服务器地址和网络后重试'
        : error instanceof Error ? error.message : '无法连接服务器',
    }));
  });

  browser.runtime.onInstalled.addListener(() => {
    void browser.tabs.query({}).then((tabs) => Promise.allSettled(
      tabs.filter((tab) => /^https?:\/\//.test(tab.url ?? '') && tab.id != null)
        .map((tab) => replaceFloatingSidebar(tab.id!)),
    )).catch(() => undefined);
  });

  browser.action.onClicked.addListener((tab) => {
    void handleSidebarAction(tab).catch(() => undefined);
  });

  browser.commands.onCommand.addListener((command) => {
    if (command !== TOGGLE_SIDEBAR_COMMAND) return;
    void browser.tabs.query({ active: true, currentWindow: true })
      .then(([tab]) => tab ? handleSidebarAction(tab) : undefined)
      .catch(() => undefined);
  });

});
