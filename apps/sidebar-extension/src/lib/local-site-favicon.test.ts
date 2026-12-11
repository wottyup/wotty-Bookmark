import { afterEach, expect, it, vi } from 'vitest';
import { requestBackendApi } from './backend';
import { isLocalSiteUrl, shareLocalFavicon } from './local-site-favicon';

vi.mock('./backend', () => ({ requestBackendApi: vi.fn(async () => new Response('{}')) }));
afterEach(() => vi.clearAllMocks());
const connection = { serverUrl: 'https://bookmarks.test', token: 'local-test', loginIdentifier: 'qa', connectedAt: '' };

it('recognizes LAN names and addresses without confusing normal public domains', () => {
  for (const url of ['http://10.126.126.3:26546', 'http://192.168.1.1', 'http://100.100.1.1', 'http://nas', 'http://nas.lan', 'http://nas.home.arpa', 'http://nas.LOCAL.', 'http://[fd00::1]:8080', 'http://[::ffff:10.0.0.1]']) expect(isLocalSiteUrl(url)).toBe(true);
  for (const url of ['https://example.com', 'https://8.8.8.8', 'https://[2606:4700:4700::1111]', 'https://[::ffff:8.8.8.8]', 'https://10.example.com', 'chrome://settings', 'invalid']) expect(isLocalSiteUrl(url)).toBe(false);
});

it('shares a discovered image once per account and preserves the LAN port', async () => {
  const asset = { kind: 'image' as const, source: 'data:image/png;base64,aGVsbG8=' };
  const first = shareLocalFavicon(connection, 'http://10.126.126.3:26546/app', asset);
  const second = shareLocalFavicon(connection, 'http://10.126.126.3:26546/other', asset);
  await Promise.all([first, second]);
  expect(requestBackendApi).toHaveBeenCalledExactlyOnceWith(connection.serverUrl, '/api/v1/library/favicons/local', expect.objectContaining({
    headers: { authorization: 'Bearer local-test', 'content-type': 'application/json' },
    body: JSON.stringify({ origin: 'http://10.126.126.3:26546', dataUrl: asset.source }),
  }));
  await shareLocalFavicon({ ...connection, token: 'other-account' }, 'http://10.126.126.3:26546', asset);
  expect(requestBackendApi).toHaveBeenCalledTimes(2);
});

it('keeps public icons local and treats an offline API as best effort', async () => {
  const asset = { kind: 'image' as const, source: 'data:image/png;base64,local' };
  await shareLocalFavicon(connection, 'https://example.com', asset);
  expect(requestBackendApi).not.toHaveBeenCalled();
  vi.mocked(requestBackendApi).mockRejectedValueOnce(new Error('offline'));
  await expect(shareLocalFavicon(connection, 'http://router.lan', asset)).resolves.toBeUndefined();
});

it('waits for successful storage and reports failed manual uploads without breaking automatic sharing', async () => {
  const asset = { kind: 'image' as const, source: 'data:image/png;base64,new' };
  vi.mocked(requestBackendApi).mockResolvedValueOnce(new Response('{}', { status: 503 }));
  await expect(shareLocalFavicon(connection, 'http://manual.lan', asset, { force: true, strict: true })).rejects.toThrow('无法保存');
  await expect(shareLocalFavicon(connection, 'http://manual.lan', asset)).resolves.toBeUndefined();
  vi.mocked(requestBackendApi).mockResolvedValueOnce(new Response('{}'));
  await expect(shareLocalFavicon(connection, 'http://manual.lan', asset, { force: true, strict: true })).resolves.toBeUndefined();
  expect(requestBackendApi).toHaveBeenCalledTimes(2);
});

it('does not start an upload when cancelled while preparing the icon', async () => {
  const controller = new AbortController();
  const request = shareLocalFavicon(connection, 'http://cancel-upload.lan', { kind: 'image', source: 'data:image/png;base64,cancelled' }, { force: true, strict: true, signal: controller.signal });
  await Promise.resolve();
  controller.abort();
  await expect(request).rejects.toThrow();
  expect(requestBackendApi).not.toHaveBeenCalled();
});
