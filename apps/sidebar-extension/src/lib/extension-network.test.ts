import { afterEach, expect, it, vi } from 'vitest';
import { requestApi } from './extension-network';

afterEach(() => vi.unstubAllGlobals());
const message = { type: 'wotty-bookmark:api-request' as const, url: 'https://icons.test/favicon.ico' };

it('retains the existing JSON API transport', async () => {
  const fetchMock = vi.fn(async () => new Response('{"folders":[]}'));
  vi.stubGlobal('fetch', fetchMock);
  await expect(requestApi(message)).resolves.toEqual({ status: 200, body: '{"folders":[]}' });
  expect(fetchMock).toHaveBeenCalledWith(message.url, expect.objectContaining({ cache: 'no-store' }));
});

it('requires fresh authenticated API reads even when the caller requests a cached response', async () => {
  const fetchMock = vi.fn(async () => new Response('{"folders":[],"bookmarks":[]}'));
  vi.stubGlobal('fetch', fetchMock);
  const init = { headers: { authorization: 'Bearer sidebar-token' }, cache: 'force-cache' as const };

  await expect(requestApi({ ...message, url: 'https://bookmarks.test/api/v1/library', init })).resolves.toEqual({ status: 200, body: '{"folders":[],"bookmarks":[]}' });
  expect(fetchMock).toHaveBeenCalledWith('https://bookmarks.test/api/v1/library', expect.objectContaining({ headers: init.headers, cache: 'no-store' }));
});

it('preserves the favicon cache policy separately from authenticated API requests', async () => {
  const fetchMock = vi.fn(async () => new Response(new Uint8Array([137, 80, 78, 71])));
  vi.stubGlobal('fetch', fetchMock);
  await requestApi({ ...message, responseType: 'base64', init: { cache: 'force-cache' } });
  expect(fetchMock).toHaveBeenCalledWith(message.url, expect.objectContaining({ cache: 'force-cache' }));
});

it('preserves non-UTF8 icon bytes and MIME through base64 transport', async () => {
  const bytes = new Uint8Array([0, 255, 254, 128, 1, 137, 80, 78, 71]);
  const fetchMock = vi.fn(async () => new Response(bytes, { headers: { 'content-type': 'image/png' } }));
  vi.stubGlobal('fetch', fetchMock);
  const result = await requestApi({ ...message, responseType: 'base64', timeoutMs: 4_000, init: { cache: 'no-store' } });
  expect(result).toEqual({ status: 200, encoding: 'base64', contentType: 'image/png', body: Buffer.from(bytes).toString('base64'), url: message.url });
  expect(fetchMock).toHaveBeenCalledWith(message.url, expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }));
});

it('rejects streamed images over the limit including exact chunk boundaries', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([1, 2, 3, 4])); controller.enqueue(new Uint8Array([5])); controller.close(); },
  }))));
  await expect(requestApi({ ...message, responseType: 'base64', maxBytes: 4 })).rejects.toThrow('过大');
});

it('limits homepage discovery without discarding an already downloaded head', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<head>icon</head>'+'x'.repeat(100))));
  const result = await requestApi({ ...message, responseType: 'base64', maxBytes: 17, truncate: true });
  expect(Buffer.from(result.body, 'base64').toString()).toBe('<head>icon</head>');
});

it('rejects oversized declared images and unsupported URL schemes', async () => {
  const fetchMock = vi.fn(async () => new Response('data', { headers: { 'content-length': '524289' } }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(requestApi({ ...message, responseType: 'base64' })).rejects.toThrow('过大');
  await expect(requestApi({ ...message, url: 'file:///tmp/icon' })).rejects.toThrow('HTTP');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
