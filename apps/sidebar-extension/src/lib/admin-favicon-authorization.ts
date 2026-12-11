import type { BackendConnection } from './backend';
import { isLocalSiteUrl } from './local-site-favicon';

export const ADMIN_FAVICON_AUTHORIZE = 'wotty-bookmark:authorize-admin-favicons';

export class AdminFaviconError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

/** A website cannot borrow the paired session to browse arbitrary local services. */
export async function authorizeAdminFavicons(
  connection: BackendConnection | null,
  sender: { url?: string; frameId?: number },
  payload: { token?: unknown; urls?: unknown },
  read: (path: string, token: string) => Promise<unknown>,
) {
  if (!connection) throw new AdminFaviconError('not-connected', '请先将书签插件连接到此后台');
  let sameOrigin = false;
  try { sameOrigin = new URL(sender.url ?? '').origin === new URL(connection.serverUrl).origin; } catch { /* Invalid URLs are not trusted. */ }
  if (!sameOrigin || sender.frameId !== 0) throw new AdminFaviconError('wrong-server', '插件连接的服务器与当前后台不一致');
  if (typeof payload.token !== 'string' || !payload.token || payload.token.length > 1024
    || !Array.isArray(payload.urls) || !payload.urls.length || payload.urls.length > 8
    || !payload.urls.every(url => typeof url === 'string' && url.length <= 4096 && isLocalSiteUrl(url))) {
    throw new AdminFaviconError('invalid-request', '图标获取请求无效');
  }
  const [paired, admin] = await Promise.all([read('/api/v1/me', connection.token), read('/api/v1/me', payload.token)]) as Array<{ id?: string }>;
  if (!paired?.id || paired.id !== admin?.id) throw new AdminFaviconError('wrong-account', '插件与当前后台登录的账号不一致');
  const library = await read('/api/v1/library', connection.token) as { bookmarks?: Array<{ url: string }> };
  if (!Array.isArray(library?.bookmarks)) throw new AdminFaviconError('library-unavailable', '无法核对当前账户的书签');
  const saved = new Map<string, string[]>();
  for (const bookmark of library.bookmarks) {
    if (!isLocalSiteUrl(bookmark.url)) continue;
    const origin = new URL(bookmark.url).origin;
    saved.set(origin, [...(saved.get(origin) ?? []), bookmark.url]);
  }
  const urls = [...new Set(payload.urls as string[])].map(url => {
    const matches = saved.get(new URL(url).origin);
    if (!matches) throw new AdminFaviconError('not-bookmarked', '只能获取当前账户已收藏的网站图标');
    return matches.includes(url) ? url : matches[0]!;
  });
  return { connection, urls };
}
