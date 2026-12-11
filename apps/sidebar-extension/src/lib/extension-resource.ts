import { browser } from './extension-api';
import type { ApiRequestMessage } from './extension-network';

/** Transfer bytes rather than UTF-8 text so PNG/ICO assets survive the frame bridge. */
export async function requestExtensionResource(url: string, options: Omit<ApiRequestMessage, 'type' | 'url' | 'responseType'> = {}): Promise<Response> {
  const result = await browser.runtime.sendMessage({ type: 'wotty-bookmark:api-request', url, ...options, responseType: 'base64' }) as {
    status?: number; body?: string; encoding?: string; contentType?: string; error?: string; url?: string;
  } | null;
  if (result?.error) throw new Error(result.error);
  if (result?.encoding !== 'base64') throw new Error('无法读取网站图标，请重新加载插件');
  const bytes = Uint8Array.from(atob(result.body ?? ''), character => character.charCodeAt(0));
  const status = result.status ?? 502;
  const response = new Response([204, 205, 304].includes(status) ? null : bytes, { status, headers: { 'content-type': result.contentType ?? '' } });
  // Keep redirected page URLs available when resolving relative icon links.
  Object.defineProperty(response, 'url', { value: result.url ?? url });
  return response;
}
