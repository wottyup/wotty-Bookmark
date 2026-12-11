import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestBackendApi } from './backend';
import { requestExtensionResource } from './extension-resource';

vi.mock('./backend', () => ({ requestBackendApi: vi.fn() }));
vi.mock('./extension-resource', () => ({ requestExtensionResource: vi.fn() }));
const connection = { serverUrl: 'https://bookmarks.test', token: 'sidebar-token', loginIdentifier: 'qa', connectedAt: '' };
let loadServerFavicon: typeof import('./server-favicon').loadServerFavicon;
const icon = 'data:image/png;base64,AQID';
const response = (items: unknown[]) => new Response(JSON.stringify({ items }), { headers: { 'content-type': 'application/json' } });

beforeEach(async () => {
  vi.resetModules();
  vi.mocked(requestBackendApi).mockReset();
  vi.mocked(requestExtensionResource).mockReset();
  ({ loadServerFavicon } = await import('./server-favicon'));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('deduplicates one site and revalidates after the library refreshes', async () => {
  vi.mocked(requestBackendApi).mockResolvedValueOnce(response([{ origin: 'https://site.test', dataUrl: icon }]))
    .mockResolvedValueOnce(response([{ origin: 'https://site.test', dataUrl: icon+'new' }]));
  const [first, second] = await Promise.all([loadServerFavicon(connection, 'https://site.test', 1), loadServerFavicon(connection, 'https://site.test', 1)]);
  expect(first).toEqual({ kind: 'image', source: icon });
  expect(second).toEqual(first);
  expect(requestBackendApi).toHaveBeenCalledTimes(1);
  expect(requestBackendApi).toHaveBeenCalledWith(connection.serverUrl, '/api/v1/library/favicons', {
    method: 'POST', headers: { authorization: 'Bearer sidebar-token', 'content-type': 'application/json' }, body: JSON.stringify({ urls: ['https://site.test'] }),
  });
  await expect(loadServerFavicon(connection, 'https://site.test', 2)).resolves.toEqual({ kind: 'image', source: icon+'new' });
  expect(requestBackendApi).toHaveBeenCalledTimes(2);
});

it('uses batches of at most eight sites and two simultaneous requests', async () => {
  let active = 0, peak = 0;
  vi.mocked(requestBackendApi).mockImplementation(async (_server, _path, init) => {
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active--;
    return response((JSON.parse(init!.body as string).urls as string[]).map(origin => ({ origin, dataUrl: icon })));
  });
  const results = await Promise.all(Array.from({ length: 19 }, (_, index) => loadServerFavicon(connection, `https://batch-${index}.test`, 1)));
  expect(results.every(asset => asset?.source === icon)).toBe(true);
  expect(vi.mocked(requestBackendApi).mock.calls.map(call => JSON.parse(call[2]!.body as string).urls.length)).toEqual([8, 8, 3]);
  expect(peak).toBeLessThanOrEqual(2);
});

it('retries failures on the next sync and keeps different sessions isolated', async () => {
  vi.mocked(requestBackendApi).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response([{ origin: 'https://retry.test', dataUrl: icon }]))
    .mockResolvedValueOnce(response([{ origin: 'https://retry.test', dataUrl: icon+'other' }]));
  await expect(loadServerFavicon(connection, 'https://retry.test', 1)).resolves.toBeNull();
  await expect(loadServerFavicon(connection, 'https://retry.test', 2)).resolves.toEqual({ kind: 'image', source: icon });
  await expect(loadServerFavicon({ ...connection, token: 'different-session' }, 'https://retry.test', 2)).resolves.toEqual({ kind: 'image', source: icon+'other' });
  expect(requestBackendApi).toHaveBeenCalledTimes(3);
});

it('revalidates when a sidebar reopens after its cached result expires', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  vi.mocked(requestBackendApi).mockResolvedValueOnce(response([{ origin: 'https://expiry.test', dataUrl: icon }]))
    .mockResolvedValueOnce(response([{ origin: 'https://expiry.test', dataUrl: icon+'new' }]));
  await loadServerFavicon(connection, 'https://expiry.test', 1);
  now.mockReturnValue(11_001);
  await expect(loadServerFavicon(connection, 'https://expiry.test', 1)).resolves.toEqual({ kind: 'image', source: icon+'new' });
  expect(requestBackendApi).toHaveBeenCalledTimes(2);
});

it('loads large icons through binary transport with authentication and no HTTP cache', async () => {
  vi.stubGlobal('FileReader', class {
    result = icon;
    onload: (() => void) | null = null;
    readAsDataURL() { this.onload?.(); }
  });
  vi.mocked(requestBackendApi).mockResolvedValue(response([{ origin: 'https://large.test', url: '/api/v1/library/favicons/large-key' }]));
  vi.mocked(requestExtensionResource).mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }));
  await expect(loadServerFavicon(connection, 'https://large.test', 1)).resolves.toEqual({ kind: 'image', source: icon });
  expect(requestExtensionResource).toHaveBeenCalledWith('https://bookmarks.test/api/v1/library/favicons/large-key', {
    init: { headers: { authorization: 'Bearer sidebar-token' }, cache: 'no-store' }, maxBytes: 512 * 1024,
  });
});

it('does not send a session token to an arbitrary icon URL returned by a server', async () => {
  vi.mocked(requestBackendApi).mockResolvedValue(response([{ origin: 'https://unsafe.test', url: 'https://another-server.test/image.png' }]));
  await expect(loadServerFavicon(connection, 'https://unsafe.test', 1)).resolves.toBeNull();
  expect(requestExtensionResource).not.toHaveBeenCalled();
});
