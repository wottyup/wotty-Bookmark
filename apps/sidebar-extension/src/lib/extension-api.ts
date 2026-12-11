import { browser as directBrowser } from 'wxt/browser';
import { SIDEBAR_OPEN_BOOKMARK_OPERATION, SIDEBAR_OPEN_BOOKMARKS_OPERATION } from './sidebar-messages';

const BRIDGE_REQUEST = 'wotty-bookmark:frame-api-request';
const BRIDGE_RESPONSE = 'wotty-bookmark:frame-api-response';
let requestId = 0;

async function callDirectExtensionApi<T>(operation: string, args: unknown[]): Promise<T> {
  const [first, second] = args;
  switch (operation) {
    case SIDEBAR_OPEN_BOOKMARK_OPERATION: return directBrowser.tabs.create({ url: first as string }) as Promise<T>;
    case SIDEBAR_OPEN_BOOKMARKS_OPERATION: return directBrowser.runtime.sendMessage({ type: BRIDGE_REQUEST, operation, args }) as Promise<T>;
    case 'storage.get': return directBrowser.storage.local.get<Record<string, unknown>>(Array.isArray(first) ? first as string[] : [first as string]) as Promise<T>;
    case 'storage.set': return directBrowser.storage.local.set(first as Record<string, unknown>) as Promise<T>;
    case 'storage.remove': return directBrowser.storage.local.remove(first as string | string[]) as Promise<T>;
    case 'runtime.sendMessage': return directBrowser.runtime.sendMessage(first) as Promise<T>;
    case 'tabs.query': return directBrowser.tabs.query(first as Parameters<typeof directBrowser.tabs.query>[0]) as Promise<T>;
    case 'tabs.get': return directBrowser.tabs.get(first as number) as Promise<T>;
    case 'tabs.getCurrent': return directBrowser.tabs.getCurrent() as Promise<T>;
    case 'tabs.create': return directBrowser.tabs.create(first as Parameters<typeof directBrowser.tabs.create>[0]) as Promise<T>;
    case 'tabs.remove': return directBrowser.tabs.remove(first as number) as Promise<T>;
    case 'bookmarks.getTree': return directBrowser.bookmarks.getTree() as Promise<T>;
    case 'bookmarks.create': return directBrowser.bookmarks.create(first as Parameters<typeof directBrowser.bookmarks.create>[0]) as Promise<T>;
    case 'bookmarks.update': return directBrowser.bookmarks.update(first as string, second as Parameters<typeof directBrowser.bookmarks.update>[1]) as Promise<T>;
    case 'bookmarks.move': return directBrowser.bookmarks.move(first as string, second as Parameters<typeof directBrowser.bookmarks.move>[1]) as Promise<T>;
    case 'bookmarks.removeTree': return directBrowser.bookmarks.removeTree(first as string) as Promise<T>;
    default: throw new Error('不支持的扩展操作');
  }
}

export function callExtensionApi<T>(operation: string, args: unknown[] = []): Promise<T> {
  if (window.parent === window) return callDirectExtensionApi<T>(operation, args);
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onResponse);
      reject(new Error('扩展后台响应超时，请重新加载插件'));
    }, operation === SIDEBAR_OPEN_BOOKMARKS_OPERATION ? 120_000 : 20_000);
    function onResponse(event: MessageEvent) {
      if (event.source !== window.parent || event.data?.type !== BRIDGE_RESPONSE || event.data?.id !== id) return;
      window.clearTimeout(timer);
      window.removeEventListener('message', onResponse);
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.value as T);
    }
    window.addEventListener('message', onResponse);
    window.parent.postMessage({ type: BRIDGE_REQUEST, id, operation, args }, '*');
  });
}

export const browser = {
  storage: { local: {
    get: (keys: string | string[]) => callExtensionApi<Record<string, unknown>>('storage.get', [keys]),
    set: (items: Record<string, unknown>) => callExtensionApi<void>('storage.set', [items]),
    remove: (keys: string | string[]) => callExtensionApi<void>('storage.remove', [keys]),
  } },
  runtime: { sendMessage: (message: unknown) => callExtensionApi<unknown>('runtime.sendMessage', [message]) },
  tabs: {
    query: (query: { active?: boolean; currentWindow?: boolean }) => callExtensionApi<Array<{ id?: number; title?: string; url?: string }>>('tabs.query', [query]),
    get: (id: number) => callExtensionApi<{ id?: number; title?: string; url?: string }>('tabs.get', [id]),
    getCurrent: () => callExtensionApi<{ id?: number; title?: string; url?: string } | undefined>('tabs.getCurrent'),
    create: (details: { url: string }) => callExtensionApi<unknown>('tabs.create', [details]),
    remove: (id: number) => callExtensionApi<void>('tabs.remove', [id]),
  },
  bookmarks: {
    getTree: () => callExtensionApi<unknown>('bookmarks.getTree'),
    create: (details: unknown) => callExtensionApi<unknown>('bookmarks.create', [details]),
    update: (id: string, changes: unknown) => callExtensionApi<unknown>('bookmarks.update', [id, changes]),
    move: (id: string, destination: unknown) => callExtensionApi<unknown>('bookmarks.move', [id, destination]),
    removeTree: (id: string) => callExtensionApi<void>('bookmarks.removeTree', [id]),
  },
};
