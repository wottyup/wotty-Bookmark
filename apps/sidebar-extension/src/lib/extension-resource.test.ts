import { afterEach, expect, it, vi } from 'vitest';
import { browser } from './extension-api';
import { requestExtensionResource } from './extension-resource';

vi.mock('./extension-api', () => ({ browser: { runtime: { sendMessage: vi.fn() } } }));
afterEach(() => vi.resetAllMocks());

it('reconstructs exact binary responses from the extension background', async () => {
  const bytes = new Uint8Array([255, 0, 137, 80, 78, 71]);
  vi.mocked(browser.runtime.sendMessage).mockResolvedValue({ status: 200, body: Buffer.from(bytes).toString('base64'), contentType: 'image/png', encoding: 'base64', url: 'https://cdn.test/final.png' });
  const response = await requestExtensionResource('https://icons.test/a.ico', { maxBytes: 256 * 1024, timeoutMs: 4000 });
  expect(response.headers.get('content-type')).toBe('image/png');
  expect(response.url).toBe('https://cdn.test/final.png');
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  expect(browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'wotty-bookmark:api-request', url: 'https://icons.test/a.ico', responseType: 'base64', maxBytes: 256 * 1024, timeoutMs: 4000 });
});

it('rejects failed or old text-only transports rather than caching corrupted icons', async () => {
  vi.mocked(browser.runtime.sendMessage).mockResolvedValueOnce({ error: 'offline' }).mockResolvedValueOnce({ status: 200, body: 'corrupted binary' });
  await expect(requestExtensionResource('https://icons.test/a')).rejects.toThrow('offline');
  await expect(requestExtensionResource('https://icons.test/a')).rejects.toThrow('重新加载');
});
