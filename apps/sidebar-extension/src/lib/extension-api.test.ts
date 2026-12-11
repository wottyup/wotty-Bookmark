import { afterEach, expect, it, vi } from 'vitest';
import { callExtensionApi } from './extension-api';
import { SIDEBAR_OPEN_BOOKMARKS_OPERATION } from './sidebar-messages';

const sendMessage = vi.hoisted(() => vi.fn());
vi.mock('wxt/browser', () => ({ browser: { runtime: { sendMessage } } }));
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it('runs a standalone mobile page batch in the background instead of navigating between creations', async () => {
  const page = { parent: null as unknown }; page.parent = page;
  vi.stubGlobal('window', page);
  sendMessage.mockResolvedValue({ opened: 2, failed: 0 });
  const urls = ['https://one.test/', 'https://two.test/'];
  await expect(callExtensionApi(SIDEBAR_OPEN_BOOKMARKS_OPERATION, [urls])).resolves.toEqual({ opened: 2, failed: 0 });
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith({ type: 'wotty-bookmark:frame-api-request', operation: SIDEBAR_OPEN_BOOKMARKS_OPERATION, args: [urls] });
});
