import type { BackendConnection } from './backend';
import { requestExtensionResource } from './extension-resource';
import { loadServerFavicon } from './server-favicon';
import { isLocalSiteUrl, shareLocalFavicon } from './local-site-favicon';

export type SiteFaviconAsset =
  | { kind: 'image'; source: string }
  | { kind: 'svg'; source: string }

export function getSiteFaviconUrls(url: string): string[] {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return []
    const hostname = parsed.hostname.replace(/^www\./i, '')
    const publicHostname = !isLocalSiteUrl(url) && hostname.includes('.') && !/^[\d.]+$/.test(hostname) && !hostname.includes(':')
    return [
      new URL('/favicon.ico', parsed.origin).toString(),
      new URL('/favicon.svg', parsed.origin).toString(),
      new URL('/favicon.png', parsed.origin).toString(),
      new URL('/favicon-32x32.png', parsed.origin).toString(),
      new URL('/favicon-16x16.png', parsed.origin).toString(),
      new URL('/apple-touch-icon.png', parsed.origin).toString(),
      new URL('/apple-touch-icon-precomposed.png', parsed.origin).toString(),
      ...(publicHostname ? [
        'https://icons.duckduckgo.com/ip3/' + encodeURIComponent(hostname) + '.ico',
        'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(hostname) + '&sz=64',
        'https://favicon.im/' + encodeURIComponent(hostname),
        'https://icon.horse/icon/' + encodeURIComponent(hostname),
      ] : []),
    ]
  } catch {
    return []
  }
}

export function getSiteFaviconUrl(url: string): string | null {
  return getSiteFaviconUrls(url).find((candidate) => candidate.startsWith('http')) ?? null
}

const faviconDiscoveryCache = new Map<string, Promise<string[]>>();
const faviconAssetCache = new Map<string, Promise<SiteFaviconAsset | null>>();
const pendingCacheReads = new Map<string, Promise<SiteFaviconAsset | null>>();
const resolvedFaviconAssets = new Map<string, SiteFaviconAsset>();
const latestServerLoads = new Map<string, string>();
const MAX_CONCURRENT_FAVICON_LOOKUPS = 4;
const FAVICON_FETCH_TIMEOUT_MS = 4_000;
const MAX_FAVICON_BYTES = 256 * 1024;
const MAX_FAVICON_HTML_BYTES = 64 * 1024;
let activeFaviconLookups = 0;
const pendingFaviconLookups: Array<() => void> = [];

function queueFaviconLookup(task: () => Promise<SiteFaviconAsset | null>): Promise<SiteFaviconAsset | null> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeFaviconLookups += 1;
      void task().then(resolve, reject).finally(() => {
        activeFaviconLookups -= 1;
        pendingFaviconLookups.shift()?.();
      });
    };
    if (activeFaviconLookups < MAX_CONCURRENT_FAVICON_LOOKUPS) start();
    else pendingFaviconLookups.push(start);
  });
}

// Cache Storage survives side-panel reloads and is shared by all extension pages.
// The extension package itself is read-only at runtime, so this is the durable
// local directory equivalent for downloaded favicon assets.
const FAVICON_CACHE_NAME = 'wotty-site-favicons-v1';
const FAVICON_CACHE_PREFIX = 'https://wotty-bookmark-cache.invalid/favicon/';

function getFaviconOrigin(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

function getFaviconCacheRequest(origin: string): Request {
  return new Request(`${FAVICON_CACHE_PREFIX}${encodeURIComponent(origin)}`);
}

async function readCachedFavicon(origin: string): Promise<SiteFaviconAsset | undefined> {
  if (typeof caches === 'undefined') return undefined;
  try {
    const cache = await caches.open(FAVICON_CACHE_NAME);
    const response = await cache.match(getFaviconCacheRequest(origin));
    if (!response) return undefined;
    const kind = response.headers.get('x-wotty-favicon-kind');
    const source = await response.text();
    if (!source || (kind !== 'image' && kind !== 'svg')) return undefined;
    const asset: SiteFaviconAsset = { kind, source };
    if (await isRenderableFavicon(asset)) return asset;
    // A concurrent server refresh may have already replaced the invalid entry.
    if (!resolvedFaviconAssets.has(origin)) await cache.delete(getFaviconCacheRequest(origin));
    return undefined;
  } catch {
    return undefined;
  }
}

async function isRenderableFavicon(asset: SiteFaviconAsset): Promise<boolean> {
  if (asset.kind === 'svg' || typeof Image === 'undefined') return true;
  return new Promise(resolve => {
    const image = new Image();
    const timeout = setTimeout(() => finish(false), 2500);
    const finish = (valid: boolean) => {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      resolve(valid);
    };
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    image.onerror = () => finish(false);
    image.src = asset.source;
  });
}

async function writeCachedFavicon(origin: string, asset: SiteFaviconAsset): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(FAVICON_CACHE_NAME);
    await cache.put(
      getFaviconCacheRequest(origin),
      new Response(asset.source, {
        headers: {
          'content-type': asset.kind === 'svg' ? 'image/svg+xml' : 'text/plain;charset=utf-8',
          'x-wotty-favicon-kind': asset.kind,
        },
      }),
    );
  } catch {
    // Favicon loading must remain best-effort if Cache Storage is unavailable.
  }
}

export function getCachedSiteFavicon(url: string): SiteFaviconAsset | null {
  return resolvedFaviconAssets.get(getFaviconOrigin(url) ?? '') ?? null;
}

/** Restore only local data. Hidden sidebar rows can start this before the drawer opens. */
export async function restoreCachedSiteFavicon(url: string): Promise<SiteFaviconAsset | null> {
  const origin = getFaviconOrigin(url);
  if (!origin) return null;
  const current = resolvedFaviconAssets.get(origin);
  if (current) return current;
  const pending = pendingCacheReads.get(origin);
  if (pending) return pending;

  const read = readCachedFavicon(origin).then(asset => {
    // A newer server or manual refresh can finish while the disk image decodes.
    const latest = resolvedFaviconAssets.get(origin);
    if (latest) return latest;
    if (asset) resolvedFaviconAssets.set(origin, asset);
    return asset ?? null;
  });
  pendingCacheReads.set(origin, read);
  try {
    return await read;
  } finally {
    pendingCacheReads.delete(origin);
  }
}

export async function loadSiteFavicon(url: string, options: { connection?: BackendConnection | null; revision?: number; forceRefresh?: boolean; signal?: AbortSignal } = {}): Promise<SiteFaviconAsset | null> {
  options.signal?.throwIfAborted();
  const origin = getFaviconOrigin(url);
  if (!origin) return null;
  if (options.connection && !options.forceRefresh) {
    const requestKey = JSON.stringify([options.connection.serverUrl, options.connection.loginIdentifier, options.connection.token, options.revision ?? 0]);
    latestServerLoads.set(origin, requestKey);
    const shared = await loadServerFavicon(options.connection, origin, options.revision ?? 0);
    const current = resolvedFaviconAssets.get(origin);
    if (shared && current?.kind === shared.kind && current.source === shared.source) return current;
    if (shared && await isRenderableFavicon(shared)) {
      if (latestServerLoads.get(origin) === requestKey) {
        const previous = resolvedFaviconAssets.get(origin);
        faviconAssetCache.set(origin, Promise.resolve(shared));
        resolvedFaviconAssets.set(origin, shared);
        if (previous?.kind !== shared.kind || previous.source !== shared.source) await writeCachedFavicon(origin, shared);
      }
      return shared;
    }
  }
  if (options.forceRefresh) { faviconDiscoveryCache.delete(origin); latestServerLoads.delete(origin); }
  const cached = options.forceRefresh ? undefined : faviconAssetCache.get(origin);
  const share = (asset: SiteFaviconAsset | null) => {
    options.signal?.throwIfAborted();
    if (asset && options.connection) void shareLocalFavicon(options.connection, url, asset);
    return asset;
  };
  if (cached) return cached.then(share);
  const loading: Promise<SiteFaviconAsset | null> = Promise.resolve().then(async () => {
    options.signal?.throwIfAborted();
    const persisted = options.forceRefresh ? undefined : await restoreCachedSiteFavicon(url);
    if (persisted) return persisted;
    const asset = await queueFaviconLookup(() => fetchSiteFaviconAsset(url, options.signal));
    options.signal?.throwIfAborted();
    if (asset && faviconAssetCache.get(origin) === loading) await writeCachedFavicon(origin, asset);
    return asset;
  });
  faviconAssetCache.set(origin, loading);
  void loading.then(asset => {
    if (asset && faviconAssetCache.get(origin) === loading) resolvedFaviconAssets.set(origin, asset);
    if (!asset && faviconAssetCache.get(origin) === loading) faviconAssetCache.delete(origin);
  }, () => { if (faviconAssetCache.get(origin) === loading) faviconAssetCache.delete(origin); });
  return loading.then(share);
}

async function fetchSiteFaviconAsset(url: string, signal?: AbortSignal): Promise<SiteFaviconAsset | null> {
  const commonCandidates = getSiteFaviconUrls(url);
  const tried = new Set<string>();
  const tryCandidates = async (candidates: string[]): Promise<SiteFaviconAsset | null> => {
    for (const candidate of candidates) {
      signal?.throwIfAborted();
      if (tried.has(candidate)) continue;
      tried.add(candidate);
      try {
        const response = await requestExtensionResource(candidate, { init: { credentials: 'omit' }, timeoutMs: FAVICON_FETCH_TIMEOUT_MS, maxBytes: MAX_FAVICON_BYTES });
        signal?.throwIfAborted();
        if (!response.ok) continue;
        const type = response.headers.get('content-type')?.split(';')[0]?.toLowerCase();
        const candidatePath = candidate.toLowerCase().split('?')[0] ?? '';
        const looksLikeImage = /\.(?:ico|png|jpe?g|gif|webp|avif|svg)(?:$|\.)/i.test(candidatePath);
        if (!type?.startsWith('image/') && !(looksLikeImage && (!type || type === 'application/octet-stream'))) continue;
        if (Number(response.headers.get('content-length')) > MAX_FAVICON_BYTES) continue;
        const blob = await readFaviconBlob(response);
        if (!blob) continue;
        if (type === 'image/svg+xml' || candidatePath.endsWith('.svg')) {
          const svg = sanitizeSvg(await blob.text());
          if (svg) return { kind: 'svg', source: svg };
          continue;
        }
        const source = await blobToDataUrl(blob);
        if (source) {
          const asset = { kind: 'image' as const, source };
          if (await isRenderableFavicon(asset)) return asset;
        }
      } catch {
        continue;
      }
    }
    return null;
  };
  const standardIcon = await tryCandidates(commonCandidates.slice(0, 1));
  if (standardIcon) return standardIcon;
  signal?.throwIfAborted();
  const discoveredIcon = await tryCandidates(await discoverSiteFaviconUrls(url));
  if (discoveredIcon) return discoveredIcon;
  return tryCandidates(commonCandidates.slice(1));
}

async function readFaviconBlob(response: Response): Promise<Blob | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    const blob = await response.blob();
    return blob.size <= MAX_FAVICON_BYTES ? blob : null;
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
      bytes += value.byteLength;
      if (bytes > MAX_FAVICON_BYTES) return null;
      chunks.push(new Uint8Array(value));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function blobToDataUrl(blob: Blob): Promise<string | null> {
  return await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function sanitizeSvg(value: string): string | null {
  const document = new DOMParser().parseFromString(value, 'image/svg+xml');
  const svg = document.documentElement;
  if (svg.tagName.toLowerCase() !== 'svg' || document.querySelector('parsererror')) return null;
  document.querySelectorAll('script, style, a, foreignObject, iframe, object, embed, image, link, use').forEach((node) => node.remove());
  document.querySelectorAll('*').forEach((node) => {
    Array.from(node.attributes).forEach((attribute) => {
      if (/^on/i.test(attribute.name) || /url\s*\(/i.test(attribute.value)) node.removeAttribute(attribute.name);
    });
  });
  return svg.outerHTML;
}

export async function discoverSiteFaviconUrls(url: string): Promise<string[]> {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return []
    const cached = faviconDiscoveryCache.get(parsed.origin)
    if (cached) return cached
    const discovery = fetchSiteFaviconUrls(url).then(candidates => {
      if (!candidates.length) faviconDiscoveryCache.delete(parsed.origin);
      return candidates;
    })
    faviconDiscoveryCache.set(parsed.origin, discovery)
    return discovery
  } catch {
    return []
  }
}

async function fetchSiteFaviconUrls(url: string): Promise<string[]> {
  try {
    const response = await requestExtensionResource(url, {
      init: { credentials: 'omit', headers: { Range: `bytes=0-${MAX_FAVICON_HTML_BYTES - 1}` } },
      timeoutMs: FAVICON_FETCH_TIMEOUT_MS,
      maxBytes: MAX_FAVICON_HTML_BYTES,
      truncate: true,
    })
    if (!response.ok) return []
    const html = await readHtmlHead(response)
    const document = new DOMParser().parseFromString(html, 'text/html')
    const pageUrl = response.url || url
    let baseUrl = pageUrl
    const declaredBase = document.querySelector('base[href]')?.getAttribute('href')
    if (declaredBase) {
      try {
        const resolvedBase = new URL(declaredBase, pageUrl)
        if (resolvedBase.protocol === 'http:' || resolvedBase.protocol === 'https:') baseUrl = resolvedBase.toString()
      } catch { /* Invalid base declarations use the final page URL. */ }
    }
    return Array.from(document.querySelectorAll<HTMLLinkElement>('link[href]'))
      .filter((link) => /(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/i.test(link.rel))
      .map((link) => {
        try {
          const candidate = new URL(link.getAttribute('href') || '', baseUrl)
          return candidate.protocol === 'http:' || candidate.protocol === 'https:' ? candidate.toString() : null
        } catch {
          return null
        }
      })
      .filter((candidate): candidate is string => Boolean(candidate))
  } catch {
    return []
  }
}

async function readHtmlHead(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return (await response.text()).slice(0, MAX_FAVICON_HTML_BYTES);
  const decoder = new TextDecoder();
  let html = '';
  let bytes = 0;
  try {
    while (bytes < MAX_FAVICON_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, MAX_FAVICON_HTML_BYTES - bytes);
      bytes += chunk.byteLength;
      html += decoder.decode(chunk, { stream: true });
      if (/<\/head\s*>/i.test(html)) break;
    }
    return html + decoder.decode();
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
