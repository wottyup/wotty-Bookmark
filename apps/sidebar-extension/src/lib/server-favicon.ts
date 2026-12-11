import { requestBackendApi, type BackendConnection } from './backend';
import { requestExtensionResource } from './extension-resource';
import type { SiteFaviconAsset } from './site-favicon';

type PendingIcon = { origin: string; resolve: (asset: SiteFaviconAsset | null) => void };
type CachedRequest = { revision: number; pending: boolean; completedAt: number; request: Promise<SiteFaviconAsset | null> };
const requests = new Map<string, CachedRequest>();
const batches = new Map<string, PendingIcon[]>();
const work: Array<() => Promise<void>> = [];
let activeBatches = 0;

function runBatches() {
  while (activeBatches < 2 && work.length) {
    const task = work.shift()!;
    activeBatches++;
    void task().finally(() => { activeBatches--; runBatches(); });
  }
}

async function readServerIcon(connection: BackendConnection, item: { dataUrl?: string; url?: string }): Promise<SiteFaviconAsset | null> {
  if (item.dataUrl?.startsWith('data:image/') && item.dataUrl.length <= 720 * 1024) return { kind: 'image', source: item.dataUrl };
  if (!item.url || !/^\/api\/v1\/library\/favicons\/[\w-]+$/.test(item.url)) return null;
  try {
    const response = await requestExtensionResource(connection.serverUrl.replace(/\/+$/, '') + item.url, {
      init: { headers: { authorization: `Bearer ${connection.token}` }, cache: 'no-store' },
      maxBytes: 512 * 1024,
    });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return null;
    const blob = await response.blob();
    return await new Promise<SiteFaviconAsset | null>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? { kind: 'image', source: reader.result } : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch { return null; }
}

async function resolveBatch(connection: BackendConnection, pending: PendingIcon[]) {
  const resolved = new Map<string, SiteFaviconAsset | null>();
  try {
    const response = await requestBackendApi(connection.serverUrl, '/api/v1/library/favicons', {
      method: 'POST',
      headers: { authorization: `Bearer ${connection.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ urls: pending.map(item => item.origin) }),
    });
    if (!response.ok) return;
    const payload = await response.json() as { items?: Array<{ origin: string; dataUrl?: string; url?: string }> };
    if (!Array.isArray(payload.items)) return;
    const origins = new Set(pending.map(item => item.origin));
    await Promise.all(payload.items.filter(item => origins.has(item.origin)).map(async item => {
      resolved.set(item.origin, await readServerIcon(connection, item));
    }));
  } catch {
    // Old or offline servers can still use the last icon and direct site lookup.
  } finally {
    pending.forEach(item => item.resolve(resolved.get(item.origin) ?? null));
  }
}

/** Revalidate visible sites on each library sync without forcing a website crawl. */
export function loadServerFavicon(connection: BackendConnection, origin: string, revision: number): Promise<SiteFaviconAsset | null> {
  const scope = JSON.stringify([connection.serverUrl.replace(/\/+$/, ''), connection.loginIdentifier, connection.token]);
  const key = scope + origin;
  const cached = requests.get(key);
  if (cached && cached.revision === revision && (cached.pending || Date.now() - cached.completedAt < 10_000)) return cached.request;
  const batchKey = scope + ':' + revision;
  const request = new Promise<SiteFaviconAsset | null>(resolve => {
    let pending = batches.get(batchKey);
    if (!pending) {
      pending = [];
      batches.set(batchKey, pending);
      queueMicrotask(() => {
        batches.delete(batchKey);
        for (let offset = 0; offset < pending!.length; offset += 8) {
          const batch = pending!.slice(offset, offset + 8);
          work.push(() => resolveBatch(connection, batch));
        }
        runBatches();
      });
    }
    pending.push({ origin, resolve });
  });
  const entry: CachedRequest = { revision, pending: true, completedAt: 0, request };
  requests.set(key, entry);
  if (requests.size > 128) requests.delete(requests.keys().next().value!);
  void request.then(() => { entry.pending = false; entry.completedAt = Date.now(); });
  return request;
}
