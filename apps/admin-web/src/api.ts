import { isLocalLibraryFavicon } from './library-favicon'

export type User = {
  id: string
  loginIdentifier: string
}

export type Session = {
  token: string
  user: User
}

export type BookmarkFolder = {
  id: string
  title: string
  position?: number
  bookmarkCount: number
  systemRoot?: string | null
  children: BookmarkFolder[]
}

export type BookmarkItem = {
  id: string
  title: string
  url: string
  position?: number
  parentId: string | null
  folderPath: string
}

export type BookmarkTree = {
  status: 'ready' | 'encrypted' | 'migrationRequired' | 'notReady'
  etag: string | null
  version: number | null
  folders: BookmarkFolder[]
  bookmarks: BookmarkItem[]
}

export type SidebarPairing = {
  id: string
  code: string
  serverUrl: string
  deviceCode: string
  expiresAt: string
  browserName: string
  createdAt: string
  usedAt: string | null
  revokedAt: string | null
}

export type BookmarkSourceMode = 'browser' | 'server'

export type AccountPreferences = {
  language: 'zh-CN' | 'en'
  sourceMode: BookmarkSourceMode
}

export type SidebarPairingRecord = {
  id: string
  browserName: string
  expiresAt: string
  createdAt: string
  usedAt: string | null
  revokedAt: string | null
}

export type Device = {
  id: string
  clientId: string
  name: string
  deviceType: string
  userAgentSummary: string
  lastSeenAt: string
  createdAt: string
  revokedAt: string | null
}

export type HealthResponse = {
  status: 'ok'
  service: string
  version: string
}

export class ApiRequestError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
  }
}

const unauthorizedListeners = new Set<(token: string) => void>()

export function subscribeUnauthorized(listener: (token: string) => void) {
  unauthorizedListeners.add(listener)
  return () => { unauthorizedListeners.delete(listener) }
}

export type LibraryFolder = {
  id: string
  title: string
  position?: number
  bookmarkCount: number
  systemRoot?: string | null
  children: LibraryFolder[]
}

export type LibraryBookmark = {
  id: string
  title: string
  url: string
  position?: number
  parentId: string | null
  folderPath: string
}

export type LibraryTree = {
  folders: LibraryFolder[]
  bookmarks: LibraryBookmark[]
}

export type LibraryTrashItem = {
  id: string
  title: string
  nodeType: 'folder' | 'bookmark'
  deletedAt: string
}

export type LibraryFaviconMap = Record<string, string>

const LIBRARY_FAVICON_STORAGE_KEY = 'wotty.admin.library-favicons.v2'
const libraryFaviconCache = new Map<string, string>()
export const API_REQUEST_TIMEOUT_MS = 15_000

function readLibraryFaviconCache() {
  try {
    const value = JSON.parse(localStorage.getItem(LIBRARY_FAVICON_STORAGE_KEY) ?? '{}') as Record<string, unknown>
    Object.entries(value).forEach(([key, source]) => { if (typeof source === 'string' && !isLocalLibraryFavicon(key)) libraryFaviconCache.set(key, source) })
  } catch {
    // Persistence is optional.
  }
}

function writeLibraryFaviconCache() {
  try {
    localStorage.setItem(LIBRARY_FAVICON_STORAGE_KEY, JSON.stringify(Object.fromEntries(libraryFaviconCache)))
  } catch {
    // Persistence is optional.
  }
}

export type BackupSettings = {
  enabled: boolean
  dailyTime: string
  retentionCount: number
  lastStartedAt: string | null
  lastFinishedAt: string | null
  lastStatus: string | null
  lastError: string | null
  nextRunAt: string | null
}

export type BackupRun = {
  id: string
  backupName: string
  byteSize: number
  status: string
  errorMessage: string | null
  createdAt: string
  completedAt: string | null
}

function networkRequestError(error: unknown): ApiRequestError | null {
  if (!(error instanceof TypeError) || !/fetch|network|failed|connection/i.test(error.message)) return null
  return new ApiRequestError('开发服务连接已断开，请重新运行 pnpm dev 后点击刷新重试。', 0, 'network_error')
}

function requestTimeoutError(): ApiRequestError {
  return new ApiRequestError('服务器响应超时，请检查服务状态后点击刷新重试。', 0, 'request_timeout')
}

async function withRequestTimeout<T>(signal: AbortSignal | null | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', cancel, { once: true })
  const timeoutId = globalThis.setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS)
  try {
    return await run(controller.signal)
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    if (controller.signal.aborted) throw requestTimeoutError()
    throw networkRequestError(error) ?? error
  } finally {
    globalThis.clearTimeout(timeoutId)
    signal?.removeEventListener('abort', cancel)
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('content-type')) headers.set('content-type', 'application/json')
  if (token) headers.set('authorization', `Bearer ${token}`)
  return withRequestTimeout(init.signal, async signal => {
    const response = await fetch(path, { ...init, headers, signal })
    const text = await response.text()
    let payload: unknown = null
    try {
      payload = text ? JSON.parse(text) : null
    } catch {
      payload = text
    }

    if (!response.ok) {
      if (response.status === 401 && token) {
        unauthorizedListeners.forEach((listener) => listener(token))
      }
      const errorPayload = typeof payload === 'object' && payload ? payload as { message?: unknown; code?: unknown } : {}
      const code = typeof errorPayload.code === 'string' ? errorPayload.code : undefined
      const proxyConnectionFailed = response.status === 500 && !code && (payload === null || typeof payload === 'string')
      const message = proxyConnectionFailed
        ? 'API 服务未连接，请查看 pnpm dev 终端中的 api 退出原因，修复后点击刷新重试。'
        : typeof errorPayload.message === 'string'
        ? errorPayload.message
        : `请求失败（${response.status}）`
      throw new ApiRequestError(message, response.status, proxyConnectionFailed ? 'service_unavailable' : code)
    }
    return payload as T
  })
}

export function register(loginIdentifier: string, password: string) {
  return request<Session>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ loginIdentifier, password }),
  })
}

export function login(loginIdentifier: string, password: string) {
  return request<Session>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ login_identifier: loginIdentifier, password }),
  })
}

export function getCurrentUser(token: string) {
  return request<User>('/api/v1/me', {}, token)
}

export function getAccountPreferences(token: string) {
  return request<AccountPreferences>('/api/v1/preferences', {}, token)
}

export function updateAccountPreferences(token: string, preferences: Partial<AccountPreferences>) {
  return request<AccountPreferences>('/api/v1/preferences', {
    method: 'PUT',
    body: JSON.stringify(preferences),
  }, token)
}

export function getHealth() {
  return request<HealthResponse>('/health/live')
}

export function logout(token: string) {
  return request<void>('/api/v1/auth/logout', { method: 'POST' }, token)
}

export function getDevices(token: string) {
  return request<Device[]>('/api/v1/devices', {}, token)
}

export function registerDevice(token: string, payload: { clientId: string; name: string; deviceType: string }) {
  return request<Device>('/api/v1/devices/register', { method: 'POST', body: JSON.stringify(payload) }, token)
}

export function revokeDevice(token: string, id: string) {
  return request<void>(`/api/v1/devices/${id}/revoke`, { method: 'POST' }, token)
}

export function getBackupSettings(token: string) {
  return request<BackupSettings>('/api/v1/backups/settings', {}, token)
}

export function updateBackupSettings(token: string, settings: Pick<BackupSettings, 'enabled' | 'dailyTime' | 'retentionCount'>) {
  return request<BackupSettings>('/api/v1/backups/settings', { method: 'PUT', body: JSON.stringify(settings) }, token)
}

export function getBackupRuns(token: string) {
  return request<BackupRun[]>('/api/v1/backups/runs', {}, token)
}

export function runBackupNow(token: string) {
  return request<BackupRun>('/api/v1/backups/run', { method: 'POST' }, token)
}

export async function downloadBackup(token: string, backupName: string) {
  const response = await fetch(`/api/v1/backups/${encodeURIComponent(backupName)}/download`, { headers: { authorization: `Bearer ${token}` } })
  if (!response.ok) throw new ApiRequestError('备份下载失败', response.status)
  return response.blob()
}

export function restoreBackup(token: string, backupName: string) {
  return request<{ restored: boolean; restartRequired: boolean; protectionBackup: string }>(`/api/v1/backups/${encodeURIComponent(backupName)}/restore`, { method: 'POST' }, token)
}

export function createSidebarPairing(token: string, browserName: string) {
  return request<SidebarPairing>('/api/v1/sidebar/pairing-codes', {
    method: 'POST',
    body: JSON.stringify({ browserName }),
  }, token)
}

export function getSidebarPairings(token: string) {
  return request<SidebarPairingRecord[]>('/api/v1/sidebar/pairing-codes', {}, token)
}

export function revokeSidebarPairing(token: string, id: string) {
  return request<void>('/api/v1/sidebar/pairing-codes/' + encodeURIComponent(id) + '/revoke', { method: 'POST' }, token)
}

export function getLibrary(token: string) {
  return request<LibraryTree>('/api/v1/library', {}, token)
}

export function createLibraryBookmark(token: string, value: { title: string; url: string; parentId: string | null }) {
  return request('/api/v1/library/bookmarks', { method: 'POST', body: JSON.stringify(value) }, token)
}

export function createLibraryFolder(token: string, value: { title: string; parentId: string | null }) {
  return request('/api/v1/library/folders', { method: 'POST', body: JSON.stringify(value) }, token)
}

export function updateLibraryNode(token: string, id: string, value: { title: string; url?: string }) {
  return request(`/api/v1/library/nodes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(value) }, token)
}

export function moveLibraryNode(token: string, id: string, parentId: string | null) {
  return request(`/api/v1/library/nodes/${encodeURIComponent(id)}/move`, { method: 'POST', body: JSON.stringify({ parentId }) }, token)
}

export function reorderLibraryBookmark(token: string, id: string, targetId: string, placement: 'before' | 'after') {
  return request('/api/v1/library/bookmarks/reorder', { method: 'POST', body: JSON.stringify({ id, targetId, placement }) }, token)
}

export function setLibraryBookmarkOrder(token: string, groups: { parentId: string | null; bookmarkIds: string[]; originalBookmarkIds: string[] }[]) {
  return request('/api/v1/library/bookmarks/order', { method: 'POST', body: JSON.stringify({ groups }) }, token)
}

export type LibraryNodeOrderGroup = { parentId: string | null; nodeIds: string[]; originalNodeIds: string[] }

export function setLibraryNodeOrder(token: string, groups: LibraryNodeOrderGroup[]) {
  return request('/api/v1/library/nodes/order', { method: 'POST', body: JSON.stringify({ groups }) }, token)
}

export function setLibraryFolderOrder(token: string, parentId: string | null, folderIds: string[], originalFolderIds: string[]) {
  return request('/api/v1/library/folders/order', { method: 'POST', body: JSON.stringify({ parentId, folderIds, originalFolderIds }) }, token)
}

export function deleteLibraryNode(token: string, id: string) {
  return request(`/api/v1/library/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' }, token)
}

export function dissolveLibraryFolder(token: string, id: string) {
  return request<{ dissolved: boolean; moved: number }>('/api/v1/library/folders/' + encodeURIComponent(id) + '/dissolve', { method: 'POST' }, token)
}

export function getLibraryTrash(token: string) {
  return request<LibraryTrashItem[]>('/api/v1/library/trash', {}, token)
}

export function restoreLibraryNode(token: string, id: string) {
  return request(`/api/v1/library/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' }, token)
}

export function permanentlyDeleteLibraryTrashNode(token: string, id: string) {
  return request<{ deleted: boolean; removed: number }>(`/api/v1/library/trash/${encodeURIComponent(id)}`, { method: 'DELETE' }, token)
}

export function emptyLibraryTrash(token: string) {
  return request<{ removed: number }>('/api/v1/library/trash/empty', { method: 'POST' }, token)
}

export function importLibraryXbel(token: string, xbel: string, replace = false) {
  return request<{ imported: boolean; count: number }>('/api/v1/library/import', { method: 'POST', body: JSON.stringify({ xbel, replace }) }, token)
}

export async function resolveLibraryFavicons(token: string, urls: string[], options: { forceRefresh?: boolean; signal?: AbortSignal } = {}): Promise<LibraryFaviconMap> {
  options.signal?.throwIfAborted()
  if (typeof localStorage !== 'undefined' && libraryFaviconCache.size === 0) readLibraryFaviconCache()
  const origins = Array.from(new Set(urls.map((value) => {
    try {
      const parsed = new URL(value)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null
    } catch {
      return null
    }
  }).filter((value): value is string => Boolean(value))))
  const output: LibraryFaviconMap = {}
  const pendingOrigins = origins.filter((origin) => {
    if (options.forceRefresh) return true
    const cached = isLocalLibraryFavicon(origin) ? undefined : libraryFaviconCache.get(origin)
    if (cached) output[origin] = cached
    return !cached
  })
  for (let index = 0; index < pendingOrigins.length; index += 2000) {
    const payload = await request<{ items: Array<{ origin: string; url: string; dataUrl?: string }> }>('/api/v1/library/favicons', {
      method: 'POST',
      body: JSON.stringify({ urls: pendingOrigins.slice(index, index + 2000), ...(options.forceRefresh ? { forceRefresh: true } : {}) }),
      signal: options.signal,
    }, token)
    await Promise.all(payload.items.map(async (item) => {
      if (!pendingOrigins.includes(item.origin)) return
      options.signal?.throwIfAborted()
      if (item.dataUrl) {
        output[item.origin] = item.dataUrl
        if (!isLocalLibraryFavicon(item.origin)) libraryFaviconCache.set(item.origin, item.dataUrl)
        return
      }
      try {
        const blob = await withRequestTimeout(options.signal, async signal => {
          const response = await fetch(item.url, { headers: { authorization: `Bearer ${token}` }, signal, cache: options.forceRefresh ? 'no-store' : 'default' })
          if (!response.ok) return null
          return response.blob()
        })
        if (!blob) return
        const source = await new Promise<string | null>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
          reader.onerror = () => resolve(null)
          reader.readAsDataURL(blob)
        })
        options.signal?.throwIfAborted()
        if (source) { output[item.origin] = source; if (!isLocalLibraryFavicon(item.origin)) libraryFaviconCache.set(item.origin, source) }
      } catch {
        options.signal?.throwIfAborted()
        // Individual icons are best-effort; the list still renders without them.
      }
    }))
  }
  if (typeof localStorage !== 'undefined') writeLibraryFaviconCache()
  return output
}
