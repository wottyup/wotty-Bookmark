import { afterEach, expect, it, vi } from 'vitest'
import { ApiRequestError, resolveLibraryFavicons } from './api'
import { getCachedLibraryFavicon, rememberLibraryFavicon } from './library-favicon'
import { refreshLibraryIcons } from './refresh-library-icons'
import { fetchBrowserLibraryIcons } from './browser-library-icons'

vi.mock('./api', async original => ({ ...await original<typeof import('./api')>(), resolveLibraryFavicons: vi.fn() }))
vi.mock('./browser-library-icons', () => ({ fetchBrowserLibraryIcons: vi.fn() }))
afterEach(() => vi.clearAllMocks())

it('deduplicates websites, skips unsupported URLs and updates icons without losing failures', async () => {
  rememberLibraryFavicon('https://keep.test', 'old-icon')
  vi.mocked(resolveLibraryFavicons).mockResolvedValue({ 'https://new.test': 'new-icon' })
  const signal = new AbortController().signal
  const onProgress = vi.fn()
  const result = await refreshLibraryIcons('token', ['https://new.test/a', 'https://new.test/b', 'https://keep.test', 'chrome://settings', 'bad'], { signal, onProgress })
  expect(resolveLibraryFavicons).toHaveBeenCalledWith('token', ['https://new.test', 'https://keep.test'], { forceRefresh: true, signal })
  expect(result).toEqual({ total: 2, completed: 2, succeeded: 1, failed: 1 })
  expect(getCachedLibraryFavicon('https://new.test/path')).toBe('new-icon')
  expect(getCachedLibraryFavicon('https://keep.test')).toBe('old-icon')
  expect(onProgress.mock.calls[0][0]).toEqual({ total: 2, completed: 0, succeeded: 0, failed: 0 })
})

it('uses bounded sequential batches and continues after a failed request', async () => {
  const urls = Array.from({ length: 19 }, (_, index) => `https://batch-${index}.test`)
  vi.mocked(resolveLibraryFavicons).mockRejectedValueOnce(new Error('offline')).mockImplementation(async (_token, batch) => Object.fromEntries(batch.map(url => [url, 'icon'])))
  const result = await refreshLibraryIcons('token', urls, { signal: new AbortController().signal, onProgress: vi.fn() })
  expect(vi.mocked(resolveLibraryFavicons).mock.calls.map(call => call[1].length)).toEqual([8, 8, 3])
  expect(result).toEqual({ total: 19, completed: 19, succeeded: 11, failed: 8 })
})

it('stops on cancellation without publishing late results or starting another batch', async () => {
  const controller = new AbortController()
  vi.mocked(resolveLibraryFavicons).mockImplementationOnce(async () => {
    controller.abort()
    return { 'https://cancelled.test': 'late-icon' }
  })
  await expect(refreshLibraryIcons('token', ['https://cancelled.test', ...Array.from({ length: 10 }, (_, i) => `https://cancel-${i}.test`)], { signal: controller.signal, onProgress: vi.fn() })).rejects.toHaveProperty('name', 'AbortError')
  expect(resolveLibraryFavicons).toHaveBeenCalledTimes(1)
  expect(getCachedLibraryFavicon('https://cancelled.test')).toBeNull()
})

it('stops immediately when the session is rejected', async () => {
  vi.mocked(resolveLibraryFavicons).mockRejectedValueOnce(new ApiRequestError('unauthorized', 401))
  await expect(refreshLibraryIcons('token', Array.from({ length: 10 }, (_, i) => `https://auth-${i}.test`), { signal: new AbortController().signal, onProgress: vi.fn() })).rejects.toHaveProperty('status', 401)
  expect(resolveLibraryFavicons).toHaveBeenCalledTimes(1)
})

it('keeps public IPv6 sites on the server lookup path', async () => {
  const origin = 'https://[2606:4700:4700::1111]'
  vi.mocked(resolveLibraryFavicons).mockResolvedValueOnce({ [origin]: 'public-icon' })
  await refreshLibraryIcons('token', [origin], { signal: new AbortController().signal, onProgress: vi.fn() })
  expect(resolveLibraryFavicons).toHaveBeenCalledOnce()
  expect(fetchBrowserLibraryIcons).not.toHaveBeenCalled()
})

it('actively gets local icons through the browser before reading their new server cache', async () => {
  const origin = 'http://10.0.0.11:8080', signal = new AbortController().signal, onResult = vi.fn()
  vi.mocked(fetchBrowserLibraryIcons).mockResolvedValueOnce([{ origin, status: 'success' }])
  vi.mocked(resolveLibraryFavicons).mockResolvedValueOnce({ [origin]: 'data:image/png;base64,new' })
  const progress = await refreshLibraryIcons('local-owner', [origin + '/page'], { signal, onResult, onProgress: vi.fn() })
  expect(fetchBrowserLibraryIcons).toHaveBeenCalledWith('local-owner', [origin], signal)
  expect(resolveLibraryFavicons).toHaveBeenCalledWith('local-owner', [origin], { forceRefresh: true, signal })
  expect(getCachedLibraryFavicon(origin, 'local-owner')).toBe('data:image/png;base64,new')
  expect(progress).toMatchObject({ succeeded: 1, failed: 0 })
  expect(onResult).toHaveBeenLastCalledWith({ origin, state: 'success' })
})

it('does not report an old LAN cache as a freshly acquired icon when the plugin is unavailable', async () => {
  const origin = 'http://10.0.0.12:8080'
  rememberLibraryFavicon(origin, 'old-local-icon', 'local-owner')
  vi.mocked(fetchBrowserLibraryIcons).mockResolvedValueOnce([{ origin, status: 'needs-browser', message: '请连接插件' }])
  const onResult = vi.fn()
  const progress = await refreshLibraryIcons('local-owner', [origin], { signal: new AbortController().signal, onResult, onProgress: vi.fn() })
  expect(resolveLibraryFavicons).not.toHaveBeenCalled()
  expect(progress).toMatchObject({ succeeded: 0, failed: 1 })
  expect(getCachedLibraryFavicon(origin, 'local-owner')).toBe('old-local-icon')
  expect(onResult).toHaveBeenLastCalledWith({ origin, state: 'needs-browser', message: '请连接插件' })
})
