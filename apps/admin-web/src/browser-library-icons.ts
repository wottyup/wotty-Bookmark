const REQUEST = 'wotty-bookmark:admin-favicon-request'
const RESPONSE = 'wotty-bookmark:admin-favicon-response'

export type BrowserIconResult = { origin: string; status: 'success' | 'failed' | 'needs-browser'; message?: string }

/** The extension authenticates the page and account; no paired credentials enter the page. */
export function fetchBrowserLibraryIcons(token: string, urls: string[], signal: AbortSignal, onResult?: (result: BrowserIconResult) => void): Promise<BrowserIconResult[]> {
  signal.throwIfAborted()
  if (!urls.length) return Promise.resolve([])
  const origins = [...new Set(urls.map(url => new URL(url).origin))]
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
  return new Promise((resolve, reject) => {
    const results = new Map<string, BrowserIconResult>()
    let started = false
    const send = (operation: string) => window.postMessage({ type: REQUEST, id, operation, ...(operation === 'fetch' ? { token, urls } : {}) }, window.location.origin)
    const cleanup = () => {
      window.clearTimeout(timer)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', abort)
    }
    const finish = (message?: string, status: BrowserIconResult['status'] = 'failed') => {
      for (const origin of origins) {
        if (!results.has(origin)) {
          const result = { origin, status, message: message ?? '未能取得网站图标' }
          results.set(origin, result); onResult?.(result)
        }
      }
      cleanup(); resolve([...results.values()])
    }
    const abort = () => { send('cancel'); cleanup(); reject(signal.reason) }
    let timer = window.setTimeout(() => finish('内网图标需安装或更新书签插件，并连接到当前后台后刷新网页', 'needs-browser'), 700)
    const receive = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin || event.data?.type !== RESPONSE || event.data.id !== id) return
      const message = event.data
      if (message.ready && message.protocol === 1 && !started) {
        started = true; window.clearTimeout(timer)
        timer = window.setTimeout(() => { send('cancel'); finish('获取超时，请确认浏览器能打开该网站后重试') }, 120_000)
        send('fetch'); return
      }
      if (!started) return
      if (typeof message.origin === 'string' && origins.includes(message.origin) && (message.status === 'success' || message.status === 'failed') && !results.has(message.origin)) {
        const result: BrowserIconResult = { origin: message.origin, status: message.status, ...(typeof message.message === 'string' ? { message: message.message.slice(0, 300) } : {}) }
        results.set(result.origin, result); onResult?.(result)
      }
      if (message.done) finish(typeof message.error === 'string' ? message.error.slice(0, 300) : undefined, message.code ? 'needs-browser' : 'failed')
    }
    window.addEventListener('message', receive)
    signal.addEventListener('abort', abort, { once: true })
    send('ping')
  })
}
