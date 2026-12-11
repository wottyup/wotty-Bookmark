import { requestBackendApi, type BackendConnection } from './backend';
import type { SiteFaviconAsset } from './site-favicon';

export function isLocalSiteUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (host.includes(':')) {
      if (host === '[::]' || host === '[::1]') return true;
      const mapped = host.match(/^\[::(?:ffff:)?([a-f0-9]{1,4}):([a-f0-9]{1,4})\]$/);
      if (mapped) {
        const first = parseInt(mapped[1]!, 16), last = parseInt(mapped[2]!, 16);
        return isLocalSiteUrl('http://' + [first >> 8, first & 255, last >> 8, last & 255].join('.'));
      }
      const prefix = parseInt(host.slice(1).split(':')[0] || '0', 16);
      return (prefix & 0xfe00) === 0xfc00 || (prefix & 0xffc0) === 0xfe80;
    }
    if (!host.includes('.') || host === 'home.arpa' || /\.(?:localhost|local|lan|internal|home|home\.arpa)$/.test(host)) return true;
    if (!/^[\d.]+$/.test(host)) return false;
    const [a, b = 0] = host.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a === 255 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31 || a === 169 && b === 254 || a === 100 && b >= 64 && b <= 127;
  } catch { return false; }
}

const uploads = new Map<string, { source: string; started: number; request: Promise<void> }>();

async function shareableDataUrl(asset: SiteFaviconAsset): Promise<string | null> {
  if (asset.kind === 'image') return asset.source.startsWith('data:image/') ? asset.source : null;
  // Keep uploaded content raster-only, including sites whose favicon is SVG.
  return new Promise(resolve => {
    const image = new Image();
    const timeout = setTimeout(() => finish(null), 2500);
    const finish = (value: string | null) => {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      resolve(value);
    };
    image.onerror = () => finish(null);
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 128;
        const context = canvas.getContext('2d');
        if (!context || !image.naturalWidth || !image.naturalHeight) return finish(null);
        const scale = 128 / Math.max(image.naturalWidth, image.naturalHeight);
        const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
        context.drawImage(image, (128 - width) / 2, (128 - height) / 2, width, height);
        finish(canvas.toDataURL('image/png'));
      } catch { finish(null); }
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.source)}`;
  });
}

/** Only share locally discovered images with the paired account; never proxy LAN HTML. */
export function shareLocalFavicon(connection: BackendConnection, url: string, asset: SiteFaviconAsset, options: { force?: boolean; strict?: boolean; signal?: AbortSignal } = {}): Promise<void> {
  if (!isLocalSiteUrl(url)) return Promise.resolve();
  const origin = new URL(url).origin;
  const key = JSON.stringify([connection.serverUrl, connection.token, origin]);
  const existing = uploads.get(key);
  if (!options.force && existing?.source === asset.source && Date.now() - existing.started < 60_000) return options.strict ? existing.request : existing.request.catch(() => undefined);
  const request = Promise.resolve().then(async () => {
    options.signal?.throwIfAborted();
    const dataUrl = await shareableDataUrl(asset);
    options.signal?.throwIfAborted();
    if (!dataUrl || dataUrl.length > 700 * 1024) throw new Error('网站图标格式无效或文件过大');
    const response = await requestBackendApi(connection.serverUrl, '/api/v1/library/favicons/local', {
      method: 'POST',
      headers: { authorization: `Bearer ${connection.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ origin, dataUrl }),
    });
    if (!response.ok) throw new Error('图标已获取，但无法保存到后台，请检查连接');
  }).catch(error => { if (options.strict) throw error; /* Automatic sharing remains best-effort. */ });
  uploads.set(key, { source: asset.source, started: Date.now(), request });
  if (uploads.size > 256) uploads.delete(uploads.keys().next().value!);
  return request;
}
