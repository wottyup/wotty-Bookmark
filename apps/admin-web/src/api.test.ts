import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getAccountPreferences,
  getDevices,
  getHealth,
  login,
  register,
  registerDevice,
  revokeDevice,
  getBackupSettings,
  updateBackupSettings,
  updateAccountPreferences,
  getBackupRuns,
  runBackupNow,
  downloadBackup,
  restoreBackup,
  getLibrary,
  getLibraryTrash,
  createLibraryBookmark,
  createLibraryFolder,
  createSidebarPairing,
  getSidebarPairings,
  revokeSidebarPairing,
  moveLibraryNode,
  deleteLibraryNode,
  restoreLibraryNode,
  permanentlyDeleteLibraryTrashNode,
  emptyLibraryTrash,
  importLibraryXbel,
  resolveLibraryFavicons,
  setLibraryNodeOrder,
  API_REQUEST_TIMEOUT_MS,
} from './api'

function response(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: vi.fn().mockResolvedValue(payload === undefined ? '' : JSON.stringify(payload)),
  } as unknown as Response
}

describe('admin API contract', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('saves complete mixed sibling snapshots for every affected directory', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ reordered: true }))
    vi.stubGlobal('fetch', fetchMock)
    const groups = [{ parentId: 'bar', originalNodeIds: ['a', 'folder', 'b'], nodeIds: ['folder', 'b', 'a'] }]
    await setLibraryNodeOrder('session-token', groups)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/library/nodes/order', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ groups }),
    }))
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')).toBe('Bearer session-token')
  })

  it('registers with the API camelCase field names', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ token: 'session-token' }))
    vi.stubGlobal('fetch', fetchMock)

    await register('qa@example.com', 'password-123456')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/register',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ loginIdentifier: 'qa@example.com', password: 'password-123456' }),
      }),
    )
  })

  it('logs in with the API snake_case field names', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ token: 'session-token' }))
    vi.stubGlobal('fetch', fetchMock)

    await login('qa@example.com', 'password-123456')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ login_identifier: 'qa@example.com', password: 'password-123456' }),
      }),
    )
  })

  it('creates a named sidebar pairing code', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({
      code: 'bvpair.v1.envelope',
      serverUrl: 'https://bookmarks.example.com',
      deviceCode: 'bv_device-secret',
      expiresAt: '2026-09-13T15:10:00Z',
      browserName: 'Chrome 工作浏览器',
    }))
    vi.stubGlobal('fetch', fetchMock)

    await createSidebarPairing('session-token', 'Chrome 工作浏览器')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/sidebar/pairing-codes',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ browserName: 'Chrome 工作浏览器' }),
      }),
    )
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')).toBe('Bearer session-token')
  })

  it('reads and updates the account-wide interface language with the session token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ language: 'en', sourceMode: 'server' }))
      .mockResolvedValueOnce(response({ language: 'zh-CN', sourceMode: 'server' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getAccountPreferences('session-token')).resolves.toEqual({ language: 'en', sourceMode: 'server' })
    await expect(updateAccountPreferences('session-token', { language: 'zh-CN' })).resolves.toEqual({ language: 'zh-CN', sourceMode: 'server' })

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/preferences', 'GET'],
      ['/api/v1/preferences', 'PUT'],
    ])
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')).toBe('Bearer session-token')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ language: 'zh-CN' })
  })

  it('updates only the bookmark source without requiring a language field', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ language: 'zh-CN', sourceMode: 'browser' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateAccountPreferences('session-token', { sourceMode: 'browser' })).resolves.toEqual({ language: 'zh-CN', sourceMode: 'browser' })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ sourceMode: 'browser' })
  })

  it('lists and revokes sidebar pairing codes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response([{ id: 'pairing-1', browserName: 'Edge 家用浏览器', expiresAt: '2026-09-13T15:10:00Z', createdAt: '2026-09-13T15:00:00Z', usedAt: null, revokedAt: null }]))
      .mockResolvedValueOnce(response(undefined, 204))
    vi.stubGlobal('fetch', fetchMock)

    await getSidebarPairings('session-token')
    await revokeSidebarPairing('session-token', 'pairing-1')

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/sidebar/pairing-codes', 'GET'],
      ['/api/v1/sidebar/pairing-codes/pairing-1/revoke', 'POST'],
    ])
  })

  it('uses server library endpoints for bookmark management and import', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ folders: [], bookmarks: [] }))
      .mockResolvedValueOnce(response({ node: {} }))
      .mockResolvedValueOnce(response({ node: {} }))
      .mockResolvedValueOnce(response({ moved: true }))
      .mockResolvedValueOnce(response({ deleted: true }))
      .mockResolvedValueOnce(response({ restored: true }))
      .mockResolvedValueOnce(response({ imported: true, count: 2 }))
    vi.stubGlobal('fetch', fetchMock)

    await getLibrary('token')
    await createLibraryBookmark('token', { title: 'Example', url: 'https://example.com', parentId: null })
    await createLibraryFolder('token', { title: 'Work', parentId: null })
    await moveLibraryNode('token', 'node/one', null)
    await deleteLibraryNode('token', 'node/one')
    await restoreLibraryNode('token', 'node/one')
    await importLibraryXbel('token', '<xbel/>', true)

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/library', 'GET'],
      ['/api/v1/library/bookmarks', 'POST'],
      ['/api/v1/library/folders', 'POST'],
      ['/api/v1/library/nodes/node%2Fone/move', 'POST'],
      ['/api/v1/library/nodes/node%2Fone', 'DELETE'],
      ['/api/v1/library/trash/node%2Fone/restore', 'POST'],
      ['/api/v1/library/import', 'POST'],
    ])
    expect(JSON.parse(fetchMock.mock.calls[6][1].body)).toEqual({ xbel: '<xbel/>', replace: true })
  })

  it('cleans up self-hosted library trash through dedicated endpoints', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ deleted: true, removed: 3 }))
      .mockResolvedValueOnce(response({ removed: 2 }))
    vi.stubGlobal('fetch', fetchMock)

    await permanentlyDeleteLibraryTrashNode('token', 'trash/root')
    await emptyLibraryTrash('token')

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/library/trash/trash%2Froot', 'DELETE'],
      ['/api/v1/library/trash/empty', 'POST'],
    ])
  })

  it('resolves server-cached favicons in one deduplicated batch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ items: [{ origin: 'https://example.com', url: '/api/v1/library/favicons/key', dataUrl: 'data:image/png;base64,abc' }] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(resolveLibraryFavicons('token', ['https://example.com/a', 'https://example.com/b'])).resolves.toEqual({
      'https://example.com': 'data:image/png;base64,abc',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/library/favicons')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ urls: ['https://example.com'] })
  })

  it('does not reuse a local icon from another session', async () => {
    const origin = 'http://10.2.3.4:1234'
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ items: [{ origin, dataUrl: 'data:image/png;base64,private' }] }))
      .mockResolvedValueOnce(response({ items: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(resolveLibraryFavicons('first-session', [origin])).resolves.toEqual({ [origin]: 'data:image/png;base64,private' })
    await expect(resolveLibraryFavicons('second-session', [origin])).resolves.toEqual({})
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('forces an icon refresh past browser caches and keeps the previous icon after failure', async () => {
    const origin = 'https://force-refresh.test'
    const oldIcon = 'data:image/png;base64,old'
    const newIcon = 'data:image/png;base64,new'
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ items: [{ origin, dataUrl: oldIcon }] }))
      .mockResolvedValueOnce(response({ items: [{ origin, dataUrl: newIcon }] }))
      .mockResolvedValueOnce(response({ items: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await resolveLibraryFavicons('token', [origin])
    await expect(resolveLibraryFavicons('token', [origin], { forceRefresh: true })).resolves.toEqual({ [origin]: newIcon })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ urls: [origin], forceRefresh: true })
    await expect(resolveLibraryFavicons('token', [origin], { forceRefresh: true })).resolves.toEqual({})
    await expect(resolveLibraryFavicons('token', [origin])).resolves.toEqual({ [origin]: newIcon })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('bypasses immutable HTTP caches when downloading refreshed icons', async () => {
    vi.stubGlobal('FileReader', class {
      result = 'data:image/png;base64,large'
      onload: (() => void) | null = null
      readAsDataURL() { this.onload?.() }
    })
    const origin = 'https://large-refresh.test'
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ items: [{ origin, url: '/api/v1/library/favicons/large' }] }))
      .mockResolvedValueOnce(new Response(new Blob(['icon'], { type: 'image/png' })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(resolveLibraryFavicons('token', [origin], { forceRefresh: true })).resolves.toEqual({ [origin]: 'data:image/png;base64,large' })
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ cache: 'no-store', headers: { authorization: 'Bearer token' }, signal: expect.any(AbortSignal) })
  })

  it('propagates caller cancellation without treating it as a timeout', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn((_path, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const pending = resolveLibraryFavicons('token', ['https://abort-refresh.test'], { forceRefresh: true, signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toHaveProperty('name', 'AbortError')
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true)
    await expect(resolveLibraryFavicons('token', ['https://abort-refresh.test'], { signal: controller.signal })).rejects.toHaveProperty('name', 'AbortError')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('manages scheduled backup settings and runs', async () => {
    const settings = { enabled: true, dailyTime: '03:30', retentionCount: 5, lastStartedAt: null, lastFinishedAt: null, lastStatus: null, lastError: null, nextRunAt: '2026-09-12T03:30:00+08:00' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(settings))
      .mockResolvedValueOnce(response({ ...settings, enabled: false }))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response({ id: 'run-1', backupName: 'backup-20260911-033000', byteSize: 1234, status: 'success', errorMessage: null, createdAt: '2026-09-11T03:30:00Z', completedAt: '2026-09-11T03:30:03Z' }))
    vi.stubGlobal('fetch', fetchMock)

    await getBackupSettings('token')
    await updateBackupSettings('token', { enabled: false, dailyTime: '03:30', retentionCount: 5 })
    await getBackupRuns('token')
    await runBackupNow('token')

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/backups/settings', 'GET'],
      ['/api/v1/backups/settings', 'PUT'],
      ['/api/v1/backups/runs', 'GET'],
      ['/api/v1/backups/run', 'POST'],
    ])
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ enabled: false, dailyTime: '03:30', retentionCount: 5 })
  })

  it('downloads and restores a complete server backup', async () => {
    const blob = new Blob(['archive'])
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(blob, { status: 200 }))
      .mockResolvedValueOnce(response({ restored: true, restartRequired: true, protectionBackup: 'backup-protect' }))
    vi.stubGlobal('fetch', fetchMock)

    await downloadBackup('session-token', 'backup-20260911-033000-abcd1234')
    await restoreBackup('session-token', 'backup-20260911-033000-abcd1234')

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/backups/backup-20260911-033000-abcd1234/download', 'GET'],
      ['/api/v1/backups/backup-20260911-033000-abcd1234/restore', 'POST'],
    ])
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')).toBe('Bearer session-token')
  })


  it('preserves API status codes for actionable errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ code: 'locked', message: '资源正忙' }, 423))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getLibrary('session-token')).rejects.toMatchObject({ status: 423, code: 'locked' })
  })

  it('turns a dropped development server into an actionable network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(getLibrary('session-token')).rejects.toMatchObject({
      status: 0,
      code: 'network_error',
      message: '开发服务连接已断开，请重新运行 pnpm dev 后点击刷新重试。',
    })
  })

  it('aborts an API request that remains pending and returns a retryable timeout error', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn().mockImplementation((_path: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted', 'AbortError')), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = expect(getLibrary('session-token')).rejects.toMatchObject({
      status: 0,
      code: 'request_timeout',
      message: '服务器响应超时，请检查服务状态后点击刷新重试。',
    })
    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS)
    await result

    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true)
  })

  it('recognizes a Vite proxy 500 when the API process is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(undefined, 500)))

    await expect(getLibrary('session-token')).rejects.toMatchObject({
      status: 500,
      code: 'service_unavailable',
      message: 'API 服务未连接，请查看 pnpm dev 终端中的 api 退出原因，修复后点击刷新重试。',
    })
  })

  it('calls library trash, device, and health endpoints with the expected methods', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response([]))
    vi.stubGlobal('fetch', fetchMock)
    await getLibraryTrash('token')
    await getDevices('token')
    await registerDevice('token', { clientId: 'client', name: '浏览器', deviceType: 'browser' })
    await revokeDevice('token', 'device')
    await getHealth()
    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/library/trash', 'GET'],
      ['/api/v1/devices', 'GET'],
      ['/api/v1/devices/register', 'POST'],
      ['/api/v1/devices/device/revoke', 'POST'],
      ['/health/live', 'GET'],
    ])
  })
})
