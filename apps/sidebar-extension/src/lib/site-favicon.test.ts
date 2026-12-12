import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getSiteFaviconUrl, getSiteFaviconUrls } from './site-favicon';
import { loadServerFavicon } from './server-favicon';
import { shareLocalFavicon } from './local-site-favicon';

vi.mock('./extension-resource', () => ({
  requestExtensionResource: vi.fn((url: string, options: { init?: RequestInit } = {}) => fetch(url, options.init)),
}));
vi.mock('./server-favicon', () => ({ loadServerFavicon: vi.fn(async () => null) }));
vi.mock('./local-site-favicon', async original => ({ ...await original<typeof import('./local-site-favicon')>(), shareLocalFavicon: vi.fn(async () => undefined) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(loadServerFavicon).mockReset().mockResolvedValue(null);
  vi.mocked(shareLocalFavicon).mockClear();
});

describe('site favicon helpers', () => {
  it('forces a new site lookup and does not let an older server request replace it', async () => {
    vi.resetModules();
    let releaseServer!: (asset: { kind: 'svg'; source: string }) => void;
    vi.mocked(loadServerFavicon).mockImplementationOnce(() => new Promise(resolve => { releaseServer = resolve; }));
    vi.stubGlobal('DOMParser', class {
      parseFromString(value: string) { return { documentElement: { tagName: 'svg', outerHTML: value }, querySelector: () => null, querySelectorAll: () => [] }; }
    });
    const fresh = '<svg id="fresh"></svg>';
    const fetchMock = vi.fn(async () => new Response(fresh, { headers: { 'content-type': 'image/svg+xml' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const connection = { serverUrl: 'https://library.test', token: 'token', loginIdentifier: 'qa', connectedAt: '' };
    const stale = loadSiteFavicon('http://10.0.0.44:8080/app', { connection });
    await vi.waitFor(() => expect(loadServerFavicon).toHaveBeenCalledOnce());
    await expect(loadSiteFavicon('http://10.0.0.44:8080/app', { forceRefresh: true })).resolves.toEqual({ kind: 'svg', source: fresh });
    releaseServer({ kind: 'svg', source: '<svg id="old"></svg>' });
    await stale;
    expect(getCachedSiteFavicon('http://10.0.0.44:8080')).toEqual({ kind: 'svg', source: fresh });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not persist or start another candidate after a forced lookup is cancelled', async () => {
    vi.resetModules();
    let release!: (response: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>(resolve => { release = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const { loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const controller = new AbortController();
    const request = loadSiteFavicon('http://10.0.0.45:8080', { forceRefresh: true, signal: controller.signal });
    const rejected = expect(request).rejects.toHaveProperty('name', 'AbortError');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    controller.abort(); release(new Response(null, { status: 404 }));
    await rejected;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getCachedSiteFavicon('http://10.0.0.45:8080')).toBeNull();
  });
  it('discovers a LAN icon from the redirected page base and shares its bytes with the paired account', async () => {
    vi.resetModules();
    const origin = 'http://10.126.126.3:26546';
    vi.stubGlobal('DOMParser', class {
      parseFromString() {
        return {
          querySelector: () => ({ getAttribute: () => '../assets/' }),
          querySelectorAll: () => [{ rel: 'icon', getAttribute: () => 'devwisp-mark.png' }],
        };
      }
    });
    vi.stubGlobal('FileReader', class {
      result = 'data:image/png;base64,AQID';
      onload: (() => void) | null = null;
      readAsDataURL() { this.onload?.(); }
    });
    const fetchMock = vi.fn(async (url: string) => {
      if (url === origin + '/favicon.ico') return new Response(null, { status: 404 });
      if (url === origin + '/app') {
        const page = new Response('<head><link rel="icon" href="devwisp-mark.png"></head>', { headers: { 'content-type': 'text/html' } });
        Object.defineProperty(page, 'url', { value: origin + '/ui/start/' });
        return page;
      }
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { loadSiteFavicon } = await import('./site-favicon');
    const connection = { serverUrl: 'https://library.test', token: 'token', loginIdentifier: 'qa', connectedAt: '' };
    const asset = await loadSiteFavicon(origin + '/app', { connection });
    expect(asset).toEqual({ kind: 'image', source: 'data:image/png;base64,AQID' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([origin + '/favicon.ico', origin + '/app', origin + '/ui/assets/devwisp-mark.png']);
    expect(shareLocalFavicon).toHaveBeenCalledExactlyOnceWith(connection, origin + '/app', asset);
  });
  it('provides browser and common site favicon candidates', () => {
    expect(getSiteFaviconUrls('https://example.com/docs/start?tab=1')).toEqual([
      'https://example.com/favicon.ico',
      'https://example.com/favicon.svg',
      'https://example.com/favicon.png',
      'https://example.com/favicon-32x32.png',
      'https://example.com/favicon-16x16.png',
      'https://example.com/apple-touch-icon.png',
      'https://example.com/apple-touch-icon-precomposed.png',
      'https://icons.duckduckgo.com/ip3/example.com.ico',
      'https://www.google.com/s2/favicons?domain=example.com&sz=64',
      'https://favicon.im/example.com',
      'https://icon.horse/icon/example.com',
    ]);
    expect(getSiteFaviconUrl('https://example.com/docs')).toBe('https://example.com/favicon.ico');
  });

  it('ignores unsupported and invalid URLs', () => {
    expect(getSiteFaviconUrl('chrome://settings')).toBeNull();
    expect(getSiteFaviconUrl('not a url')).toBeNull();
    expect(getSiteFaviconUrl('')).toBeNull();
    expect(getSiteFaviconUrls('http://192.168.1.1')).toHaveLength(7);
    expect(getSiteFaviconUrls('http://intranet.local')).toHaveLength(7);
  });

  it('constrains raster favicon rendering to the bookmark icon slot', () => {
    const app = readFileSync(resolve(import.meta.dirname, '..', 'components', 'Favicon.tsx'), 'utf8');
    const styles = readFileSync(resolve(import.meta.dirname, '..', 'styles.css'), 'utf8');

    expect(app).toContain('height={16}');
    expect(app).toContain('width={16}');
    expect(app).toContain('site-favicon-svg');
    expect(app).toContain('dangerouslySetInnerHTML');
    expect(styles).toMatch(/\.site-favicon\s*\{[\s\S]*width:\s*16px;[\s\S]*height:\s*16px;/);
  });

  it('shares one disk read for the same site across prewarm, opening and later folder expansion', async () => {
    vi.resetModules();
    const source = 'data:image/png;base64,cached';
    const match = vi.fn(async () => new Response(source, { headers: { 'x-wotty-favicon-kind': 'image' } }));
    vi.stubGlobal('caches', { open: async () => ({ match }) });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { restoreCachedSiteFavicon, loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const icons = await Promise.all([
      restoreCachedSiteFavicon('https://cached.test/a'),
      restoreCachedSiteFavicon('https://cached.test/b'),
      loadSiteFavicon('https://cached.test/c'),
    ]);
    expect(icons.every(icon => icon?.source === source)).toBe(true);
    expect(getCachedSiteFavicon('https://cached.test/d')?.source).toBe(source);
    await restoreCachedSiteFavicon('https://cached.test/e');
    expect(match).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadServerFavicon).not.toHaveBeenCalled();
  });

  it.each(['valid', 'broken'])('keeps the newer server icon when a %s disk entry finishes decoding last', async status => {
    vi.resetModules();
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    const remove = vi.fn();
    vi.stubGlobal('caches', { open: async () => ({ match: () => pending, put: vi.fn(), delete: remove }) });
    vi.stubGlobal('Image', class {
      naturalWidth = 16;
      naturalHeight = 16;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        queueMicrotask(() => value.endsWith('broken') ? this.onerror?.() : this.onload?.());
      }
    });
    const { restoreCachedSiteFavicon, loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const url = 'https://cached.test';
    const reading = restoreCachedSiteFavicon(url);
    const connection = { serverUrl: 'https://library.test', token: 'token', loginIdentifier: 'qa', connectedAt: '' };
    const updated = { kind: 'image' as const, source: 'data:image/png;base64,new' };
    vi.mocked(loadServerFavicon).mockResolvedValueOnce(updated);
    await loadSiteFavicon(url, { connection });
    finish(new Response('data:image/png;base64,' + status, { headers: { 'x-wotty-favicon-kind': 'image' } }));
    await expect(reading).resolves.toEqual(updated);
    expect(getCachedSiteFavicon(url)).toEqual(updated);
    expect(remove).not.toHaveBeenCalled();
  });

  it('limits simultaneous site lookups and tries the small favicon first', async () => {
    vi.resetModules();
    const started: string[] = [];
    const release: Array<() => void> = [];
    let active = 0;
    let peak = 0;
    let holdRequests = true;
    vi.stubGlobal('fetch', vi.fn((input: string) => {
      started.push(input);
      active += 1;
      peak = Math.max(peak, active);
      if (holdRequests) {
        return new Promise<Response>((resolve) => {
          release.push(() => {
            active -= 1;
            resolve(new Response(null, { status: 404 }));
          });
        });
      }
      active -= 1;
      return Promise.resolve(new Response(null, { status: 404 }));
    }));

    const { loadSiteFavicon } = await import('./site-favicon');
    const lookups = Array.from({ length: 8 }, (_, index) => loadSiteFavicon(`https://site-${index}.test/page`));
    await vi.waitFor(() => expect(started).toHaveLength(4));
    expect(started.every((url) => url.endsWith('/favicon.ico'))).toBe(true);

    holdRequests = false;
    release.forEach((finish) => finish());
    await Promise.all(lookups);
    expect(peak).toBeLessThanOrEqual(4);
    expect(started).toContain('https://site-0.test/page');
  });

  it('loads a direct icon without downloading the bookmark page', async () => {
    vi.resetModules();
    vi.stubGlobal('FileReader', class {
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL(blob: Blob) {
        void blob.arrayBuffer().then((buffer) => {
          this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
          this.onload?.();
        });
      }
    });
    const fetchMock = vi.fn(async (_url: string) => new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'image/png' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteFavicon } = await import('./site-favicon');
    await expect(loadSiteFavicon('https://icon.test/page')).resolves.toEqual({
      kind: 'image',
      source: 'data:image/png;base64,AQID',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://icon.test/favicon.ico');
  });

  it('retries a failed site lookup instead of retaining an empty result forever', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    const { loadSiteFavicon } = await import('./site-favicon');
    await expect(loadSiteFavicon('https://retry.test/page')).resolves.toBeNull();
    const fetchMock = vi.fn(async () => new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('DOMParser', class {
      parseFromString() { return { documentElement: { tagName: 'svg', outerHTML: '<svg></svg>' }, querySelector: () => null, querySelectorAll: () => [] }; }
    });
    await expect(loadSiteFavicon('https://retry.test/page')).resolves.toEqual({ kind: 'svg', source: '<svg></svg>' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('discards an undecodable persisted icon and downloads a working replacement', async () => {
    vi.resetModules();
    const remove = vi.fn(async () => true);
    const put = vi.fn(async () => undefined);
    vi.stubGlobal('caches', { open: vi.fn(async () => ({
      match: vi.fn(async () => new Response('data:image/x-icon;base64,PGh0bWw+YmxvY2tlZDwvaHRtbD4=', { headers: { 'x-wotty-favicon-kind': 'image' } })),
      delete: remove, put,
    })) });
    vi.stubGlobal('Image', class {
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onerror?.()); }
    });
    vi.stubGlobal('DOMParser', class {
      parseFromString() { return { documentElement: { tagName: 'svg', outerHTML: '<svg></svg>' }, querySelector: () => null, querySelectorAll: () => [] }; }
    });
    const fetchMock = vi.fn(async () => new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const asset = await loadSiteFavicon('https://legacy-cache.test/post');
    expect(asset).toEqual({ kind: 'svg', source: '<svg></svg>' });
    expect(remove).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: 'https://wotty-bookmark-cache.invalid/favicon/https%3A%2F%2Flegacy-cache.test' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledOnce();
    expect(getCachedSiteFavicon('https://legacy-cache.test/another-post')).toEqual(asset);
  });

  it('continues to other candidates when an image response cannot be decoded', async () => {
    vi.resetModules();
    vi.stubGlobal('Image', class {
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onerror?.()); }
    });
    vi.stubGlobal('FileReader', class {
      result = 'data:image/png;base64,PGh0bWw+YmxvY2tlZDwvaHRtbD4=';
      onload: (() => void) | null = null;
      readAsDataURL() { this.onload?.(); }
    });
    vi.stubGlobal('DOMParser', class {
      parseFromString() { return { documentElement: { tagName: 'svg', outerHTML: '<svg></svg>' }, querySelector: () => null, querySelectorAll: () => [] }; }
    });
    const fetchMock = vi.fn(async (url: string) => url.endsWith('/favicon.ico')
      ? new Response('<html>blocked</html>', { headers: { 'content-type': 'image/png' } })
      : url.endsWith('/favicon.svg')
        ? new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } })
        : new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const { loadSiteFavicon } = await import('./site-favicon');
    await expect(loadSiteFavicon('https://bad-response.test/post')).resolves.toEqual({ kind: 'svg', source: '<svg></svg>' });
    expect(fetchMock).toHaveBeenLastCalledWith('https://bad-response.test/favicon.svg', expect.anything());
  });

  it('prefers the shared server icon even when a previous icon is cached locally', async () => {
    vi.resetModules();
    const { loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const connection = { serverUrl: 'https://bookmarks.test', token: 'token', loginIdentifier: 'qa', connectedAt: '' };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(loadServerFavicon).mockResolvedValueOnce({ kind: 'image', source: 'data:image/png;base64,old' });
    await loadSiteFavicon('https://shared.test/a', { connection, revision: 1 });
    vi.mocked(loadServerFavicon).mockResolvedValueOnce({ kind: 'image', source: 'data:image/png;base64,new' });
    await expect(loadSiteFavicon('https://shared.test/b', { connection, revision: 2 })).resolves.toEqual({ kind: 'image', source: 'data:image/png;base64,new' });
    expect(getCachedSiteFavicon('https://shared.test/a')?.source).toBe('data:image/png;base64,new');
    expect(fetchMock).not.toHaveBeenCalled();
    vi.mocked(loadServerFavicon).mockResolvedValueOnce(null);
    await expect(loadSiteFavicon('https://shared.test/a', { connection, revision: 3 })).resolves.toEqual({ kind: 'image', source: 'data:image/png;base64,new' });
  });

  it('does not replace a newer cached icon when an older sync request finishes late', async () => {
    vi.resetModules();
    const { loadSiteFavicon, getCachedSiteFavicon } = await import('./site-favicon');
    const connection = { serverUrl: 'https://bookmarks.test', token: 'token', loginIdentifier: 'qa', connectedAt: '' };
    let finishOld!: (asset: { kind: 'image'; source: string }) => void;
    vi.mocked(loadServerFavicon).mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce({ kind: 'image', source: 'new' });
    const previous = loadSiteFavicon('https://race.test', { connection, revision: 1 });
    await loadSiteFavicon('https://race.test', { connection, revision: 2 });
    finishOld({ kind: 'image', source: 'old' });
    await previous;
    expect(getCachedSiteFavicon('https://race.test')?.source).toBe('new');
    await expect(loadSiteFavicon('https://race.test')).resolves.toEqual({ kind: 'image', source: 'new' });
  });

  it('uses the same hosted fallback as the admin when a website has no standard icon', async () => {
    vi.resetModules();
    vi.stubGlobal('DOMParser', class {
      parseFromString() { return { documentElement: { tagName: 'svg', outerHTML: '<svg></svg>' }, querySelector: () => null, querySelectorAll: () => [] }; }
    });
    const fetchMock = vi.fn(async (url: string) => url.startsWith('https://icons.duckduckgo.com/')
      ? new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } })
      : new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const { loadSiteFavicon } = await import('./site-favicon');
    await expect(loadSiteFavicon('https://fallback.test/page')).resolves.toEqual({ kind: 'svg', source: '<svg></svg>' });
    expect(fetchMock).toHaveBeenLastCalledWith('https://icons.duckduckgo.com/ip3/fallback.test.ico', expect.anything());
  });
});
