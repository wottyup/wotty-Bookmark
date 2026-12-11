import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { ADMIN_FAVICON_AUTHORIZE } from '../src/lib/admin-favicon-authorization';
import type { BackendConnection } from '../src/lib/backend';
import { loadSiteFavicon } from '../src/lib/site-favicon';
import { shareLocalFavicon } from '../src/lib/local-site-favicon';

const REQUEST = 'wotty-bookmark:admin-favicon-request';
const RESPONSE = 'wotty-bookmark:admin-favicon-response';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  main(ctx) {
    let active: { id: string; controller: AbortController } | null = null;
    const reply = (id: string, value: Record<string, unknown>) => window.postMessage({ type: RESPONSE, id, ...value }, window.location.origin);
    ctx.addEventListener(window, 'message', event => {
      if (event.source !== window || event.origin !== window.location.origin || event.data?.type !== REQUEST) return;
      const { id, operation, token, urls } = event.data;
      if (typeof id !== 'string' || id.length > 80) return;
      if (operation === 'ping') { reply(id, { ready: true, protocol: 1 }); return; }
      if (operation === 'cancel') { if (active?.id === id) active.controller.abort(); return; }
      if (operation !== 'fetch') return;
      if (active) { reply(id, { done: true, error: '另一个图标获取任务仍在结束，请稍后重试', code: 'busy' }); return; }
      const job = { id, controller: new AbortController() };
      active = job;
      void (async () => {
        try {
          const authorized = await browser.runtime.sendMessage({ type: ADMIN_FAVICON_AUTHORIZE, token, urls }) as {
            connection?: BackendConnection; urls?: string[]; error?: string; code?: string;
          };
          if (authorized.error || !authorized.connection || !authorized.urls) {
            reply(id, { done: true, error: authorized.error ?? '无法核对插件连接', code: authorized.code ?? 'not-connected' });
            return;
          }
          const pending = [...authorized.urls];
          const worker = async () => {
            while (pending.length && !job.controller.signal.aborted) {
              const url = pending.shift()!;
              const origin = new URL(url).origin;
              try {
                const asset = await loadSiteFavicon(url, { forceRefresh: true, signal: job.controller.signal });
                job.controller.signal.throwIfAborted();
                if (!asset) { reply(id, { origin, status: 'failed', message: '网站无法访问或未提供可用图标' }); continue; }
                await shareLocalFavicon(authorized.connection!, url, asset, { force: true, strict: true, signal: job.controller.signal });
                if (!job.controller.signal.aborted) reply(id, { origin, status: 'success' });
              } catch (error) {
                if (!job.controller.signal.aborted) reply(id, { origin, status: 'failed', message: error instanceof Error ? error.message : '图标获取失败' });
              }
            }
          };
          await Promise.all([worker(), worker(), worker(), worker()]);
          if (!job.controller.signal.aborted) reply(id, { done: true });
        } catch { if (!job.controller.signal.aborted) reply(id, { done: true, error: '无法连接插件后台，请重新加载插件和当前网页', code: 'unavailable' }); }
        finally { if (active === job) active = null; }
      })();
    });
    ctx.addEventListener(window, 'pagehide', () => active?.controller.abort());
    ctx.onInvalidated(() => active?.controller.abort());
  },
});
