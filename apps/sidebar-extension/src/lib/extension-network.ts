export const API_REQUEST_MESSAGE = 'wotty-bookmark:api-request';

export type ApiRequestMessage = {
  type: typeof API_REQUEST_MESSAGE;
  url: string;
  init?: RequestInit;
  responseType?: 'base64';
  maxBytes?: number;
  truncate?: boolean;
  timeoutMs?: number;
};

/** Runs in the extension background, where the declared host permissions apply. */
export async function requestApi(message: ApiRequestMessage) {
  const parsedUrl = new URL(message.url);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('服务器地址仅支持 HTTP 或 HTTPS');
  const response = await fetch(parsedUrl.toString(), {
    ...message.init,
    // Chromium can reuse a cached 410 after the API has recovered.
    cache: message.responseType === 'base64' ? message.init?.cache : 'no-store',
    signal: AbortSignal.timeout(Math.max(1, Math.min(message.timeoutMs ?? 15_000, 15_000))),
  });
  if (message.responseType !== 'base64') return { status: response.status, body: await response.text() };

  const limit = Math.max(1, Math.min(message.maxBytes ?? 512 * 1024, 512 * 1024));
  if (!message.truncate && Number(response.headers.get('content-length')) > limit) throw new Error('网站图标文件过大');
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let byteSize = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (byteSize + value.byteLength > limit && !message.truncate) throw new Error('网站图标文件过大');
        const chunk = value.subarray(0, limit - byteSize);
        chunks.push(chunk);
        byteSize += chunk.byteLength;
        if (message.truncate && byteSize >= limit) break;
      }
    } finally { await reader.cancel().catch(() => undefined); }
  } else {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > limit && !message.truncate) throw new Error('网站图标文件过大');
    chunks.push(bytes.subarray(0, limit));
  }
  const binary = chunks.map(chunk => {
    let output = '';
    for (let index = 0; index < chunk.length; index += 8192) output += String.fromCharCode(...chunk.subarray(index, index + 8192));
    return output;
  }).join('');
  return { status: response.status, body: btoa(binary), encoding: 'base64', contentType: response.headers.get('content-type') ?? '', url: response.url || parsedUrl.toString() };
}
