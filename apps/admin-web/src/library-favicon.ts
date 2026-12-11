const FALLBACK_STORAGE_KEY = 'wotty.admin.library-favicon-fallback.v1'
const memoryCache = new Map<string, string>()
const listeners = new Map<string, Set<() => void>>()

export function isLocalLibraryFavicon(value: string): boolean {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) return false
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (host.includes(':')) {
      if (host === '[::]' || host === '[::1]') return true
      const mapped = host.match(/^\[::(?:ffff:)?([a-f0-9]{1,4}):([a-f0-9]{1,4})\]$/)
      if (mapped) {
        const first = parseInt(mapped[1]!, 16), last = parseInt(mapped[2]!, 16)
        return isLocalLibraryFavicon('http://' + [first >> 8, first & 255, last >> 8, last & 255].join('.'))
      }
      const prefix = parseInt(host.slice(1).split(':')[0] || '0', 16)
      return (prefix & 0xfe00) === 0xfc00 || (prefix & 0xffc0) === 0xfe80
    }
    if (!host.includes('.') || host === 'home.arpa' || /\.(?:localhost|local|lan|internal|home|home\.arpa)$/.test(host)) return true
    if (!/^[\d.]+$/.test(host)) return false
    const [a, b = 0] = host.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || a === 255 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31 || a === 169 && b === 254 || a === 100 && b >= 64 && b <= 127
  } catch { return false }
}

function cacheKey(value: string, scope: string) {
  const origin = getLibraryFaviconOrigin(value)
  return origin && (isLocalLibraryFavicon(origin) ? (scope ? `${scope}\n${origin}` : null) : origin)
}

export function getLibraryFaviconOrigin(value: string): string | null {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null
  } catch {
    return null
  }
}

function readStorage(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const value = JSON.parse(localStorage.getItem(FALLBACK_STORAGE_KEY) ?? '{}') as unknown
    if (!value || typeof value !== 'object') return {}
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[0] === 'string' && typeof entry[1] === 'string'))
  } catch {
    return {}
  }
}

function writeStorage(value: Record<string, string>) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(value)) } catch { /* optional cache */ }
}

export function getCachedLibraryFavicon(value: string, scope = ''): string | null {
  const key = cacheKey(value, scope)
  if (!key) return null
  const memory = memoryCache.get(key)
  if (memory) return memory
  if (isLocalLibraryFavicon(value)) return null
  const stored = readStorage()[key]
  if (stored) memoryCache.set(key, stored)
  return stored ?? null
}

export function rememberLibraryFavicon(value: string, faviconUrl: string, scope = '') {
  const key = cacheKey(value, scope)
  if (!key || !faviconUrl) return
  if (getCachedLibraryFavicon(value, scope) === faviconUrl) return
  memoryCache.set(key, faviconUrl)
  if (!isLocalLibraryFavicon(value)) {
    const stored = readStorage()
    stored[key] = faviconUrl
    writeStorage(stored)
  }
  listeners.get(key)?.forEach(listener => listener())
}

export function subscribeLibraryFavicon(value: string, listener: () => void, scope = '') {
  const key = cacheKey(value, scope)
  if (!key) return () => {}
  const subscribers = listeners.get(key) ?? new Set()
  subscribers.add(listener)
  listeners.set(key, subscribers)
  return () => {
    subscribers.delete(listener)
    if (!subscribers.size) listeners.delete(key)
  }
}

export function forgetLibraryFavicon(value: string, faviconUrl?: string, scope = '') {
  const key = cacheKey(value, scope)
  if (!key) return
  const previous = getCachedLibraryFavicon(value, scope)
  if (!faviconUrl || memoryCache.get(key) === faviconUrl) memoryCache.delete(key)
  const stored = readStorage()
  if (!faviconUrl || stored[key] === faviconUrl) {
    delete stored[key]
    writeStorage(stored)
  }
  if (previous !== getCachedLibraryFavicon(value, scope)) listeners.get(key)?.forEach(listener => listener())
}

/** Candidate paths are first-party-first; the hosted fallback covers non-standard sites. */
export function getLibraryFaviconCandidates(value: string): string[] {
  const key = getLibraryFaviconOrigin(value)
  if (!key) return []
  let hostname = ''
  try { hostname = new URL(key).hostname.replace(/^www\./i, '') } catch { return [] }
  const paths = [
    '/favicon.ico',
    '/favicon.svg',
    '/favicon.png',
    '/favicon-32x32.png',
    '/favicon-16x16.png',
    '/apple-touch-icon.png',
    '/apple-touch-icon-precomposed.png',
  ]
  const firstParty = paths.map((path) => key + path)
  if (isLocalLibraryFavicon(value) || /^[\d.]+$/.test(hostname) || hostname.includes(':')) return firstParty
  return [
    ...firstParty,
    'https://icons.duckduckgo.com/ip3/' + encodeURIComponent(hostname) + '.ico',
    'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(hostname) + '&sz=64',
    'https://favicon.im/' + encodeURIComponent(hostname),
    'https://icon.horse/icon/' + encodeURIComponent(hostname),
  ]
}
