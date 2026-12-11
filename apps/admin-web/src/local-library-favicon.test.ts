import { afterEach, expect, it, vi } from 'vitest'
import { resolveLibraryFavicons } from './api'
import { getCachedLibraryFavicon } from './library-favicon'
import { loadLocalLibraryFavicon } from './local-library-favicon'

vi.mock('./api', () => ({ resolveLibraryFavicons: vi.fn() }))
afterEach(() => vi.clearAllMocks())

it('coalesces visible local origins and publishes icons only to their account', async () => {
  const origin = 'http://10.126.126.3:26546'
  vi.mocked(resolveLibraryFavicons).mockImplementation(async (token, origins) => Object.fromEntries(origins.map(url => [url, `data:image/png;base64,${token}`])))
  const first = loadLocalLibraryFavicon('batch-first', origin + '/one')
  expect(loadLocalLibraryFavicon('batch-first', origin + '/two')).toBe(first)
  await Promise.all([first, loadLocalLibraryFavicon('batch-first', 'http://nas.lan'), loadLocalLibraryFavicon('batch-second', origin)])
  expect(resolveLibraryFavicons).toHaveBeenCalledTimes(2)
  expect(resolveLibraryFavicons).toHaveBeenCalledWith('batch-first', [origin, 'http://nas.lan'])
  expect(getCachedLibraryFavicon(origin, 'batch-first')).toBe('data:image/png;base64,batch-first')
  expect(getCachedLibraryFavicon(origin, 'batch-second')).toBe('data:image/png;base64,batch-second')
})

it('limits batches and in-flight work, ignores unsupported urls and tolerates failures', async () => {
  let active = 0, peak = 0
  const release: Array<() => void> = []
  vi.mocked(resolveLibraryFavicons).mockImplementation((_token, urls) => {
    expect(urls.length).toBeLessThanOrEqual(8)
    active++; peak = Math.max(peak, active)
    return new Promise((_resolve, reject) => { release.push(() => { active--; reject(new Error('offline')) }) })
  })
  const pending = Array.from({ length: 19 }, (_, i) => loadLocalLibraryFavicon('bounded', `http://10.0.0.${i + 1}:8080`))
  await loadLocalLibraryFavicon('bounded', 'chrome://settings')
  await loadLocalLibraryFavicon('bounded', 'https://public.example.com')
  await vi.waitFor(() => expect(release).toHaveLength(2))
  expect(peak).toBe(2)
  release.splice(0).forEach(finish => finish())
  await vi.waitFor(() => expect(release).toHaveLength(1))
  release.splice(0).forEach(finish => finish())
  await Promise.all(pending)
  expect(resolveLibraryFavicons).toHaveBeenCalledTimes(3)
})
