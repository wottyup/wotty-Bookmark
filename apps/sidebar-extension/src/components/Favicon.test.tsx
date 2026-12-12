// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Favicon, FaviconProvider } from './Favicon';
import { getCachedSiteFavicon, loadSiteFavicon, restoreCachedSiteFavicon, type SiteFaviconAsset } from '../lib/site-favicon';

vi.mock('../lib/site-favicon', () => ({ loadSiteFavicon: vi.fn(), getCachedSiteFavicon: vi.fn(), restoreCachedSiteFavicon: vi.fn() }));
let root: Root, host: HTMLDivElement;
const connection = { serverUrl: 'https://bookmarks.test', token: 'sidebar-token', loginIdentifier: 'qa', connectedAt: '' };
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getCachedSiteFavicon).mockReset().mockReturnValue(null);
  vi.mocked(restoreCachedSiteFavicon).mockReset().mockResolvedValue(null);
  vi.mocked(loadSiteFavicon).mockReset().mockResolvedValue(null);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(revision: number, url = 'https://site.test', enabled = true) {
  await act(async () => root.render(<FaviconProvider connection={connection} revision={revision}><Favicon enabled={enabled} url={url} /></FaviconProvider>));
}

it('retries an empty result after a sync and uses the current server connection', async () => {
  await render(1);
  expect(host.querySelector('img')).toBeNull();
  vi.mocked(loadSiteFavicon).mockResolvedValueOnce({ kind: 'image', source: 'data:image/png;base64,AQID' });
  await render(2);
  expect(host.querySelector('img')?.src).toBe('data:image/png;base64,AQID');
  expect(loadSiteFavicon).toHaveBeenLastCalledWith('https://site.test', { connection, revision: 2 });
});

it('ignores an older request after a bookmark URL changes', async () => {
  let resolveOld!: (asset: SiteFaviconAsset | null) => void;
  vi.mocked(loadSiteFavicon).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce({ kind: 'image', source: 'data:image/png;base64,new' });
  await render(1, 'https://old.test');
  await render(1, 'https://new.test');
  await act(async () => resolveOld({ kind: 'image', source: 'data:image/png;base64,old' }));
  expect(host.querySelector('img')?.src).toBe('data:image/png;base64,new');
});

it('keeps a successful icon when a later lookup fails and falls back on image errors', async () => {
  vi.mocked(loadSiteFavicon).mockResolvedValueOnce({ kind: 'image', source: 'data:image/png;base64,old' }).mockRejectedValueOnce(new Error('offline'));
  await render(1); await render(2);
  expect(host.querySelector('img')?.src).toBe('data:image/png;base64,old');
  act(() => host.querySelector('img')!.dispatchEvent(new Event('error')));
  expect(host.querySelector('img')).toBeNull();
  expect(host.querySelector('svg')).not.toBeNull();
});

it('uses cached icons for a hidden panel or drag preview without starting a lookup', async () => {
  vi.mocked(getCachedSiteFavicon).mockReturnValue({ kind: 'image', source: 'data:image/png;base64,cached' });
  await render(1, 'https://site.test', false);
  expect(host.querySelector('img')?.src).toBe('data:image/png;base64,cached');
  expect(loadSiteFavicon).not.toHaveBeenCalled();
});

it('prepares disk icons while hidden and keeps them visible until a server update arrives', async () => {
  const cached = { kind: 'image' as const, source: 'data:image/png;base64,cached' };
  vi.mocked(restoreCachedSiteFavicon).mockResolvedValueOnce(cached);
  await render(1, 'https://site.test', false);
  const image = host.querySelector('img');
  expect(image?.src).toBe(cached.source);
  expect(loadSiteFavicon).not.toHaveBeenCalled();

  let finish!: (asset: SiteFaviconAsset) => void;
  vi.mocked(loadSiteFavicon).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render(1);
  expect(host.querySelector('img')).toBe(image);
  expect(image?.src).toBe(cached.source);
  await act(async () => finish({ kind: 'image', source: 'data:image/png;base64,updated' }));
  expect(image?.src).toBe('data:image/png;base64,updated');
  expect(restoreCachedSiteFavicon).toHaveBeenCalledTimes(1);
});
