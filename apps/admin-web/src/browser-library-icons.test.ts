// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { fetchBrowserLibraryIcons } from './browser-library-icons'

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
const urls = ['http://10.0.0.1:8080', 'http://nas.lan']
function response(id: string, data: Record<string, unknown>, origin = window.location.origin) {
  window.dispatchEvent(new MessageEvent('message', { source: window, origin, data: { type: 'wotty-bookmark:admin-favicon-response', id, ...data } }))
}

it('explains an absent/older plugin and never posts the session before the handshake', async () => {
  vi.useFakeTimers()
  const send = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  const pending = fetchBrowserLibraryIcons('private-session', urls, new AbortController().signal)
  await vi.advanceTimersByTimeAsync(701)
  expect(await pending).toEqual(urls.map(origin => ({ origin, status: 'needs-browser', message: expect.stringContaining('安装或更新') })))
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).not.toHaveProperty('token')
})

it('requires a matching response and collects one result per requested origin', async () => {
  const send = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  const onResult = vi.fn()
  const pending = fetchBrowserLibraryIcons('admin-session', urls, new AbortController().signal, onResult)
  const id = send.mock.calls[0][0].id
  response('unrelated', { ready: true, protocol: 1 }); response(id, { ready: true, protocol: 1 }, 'https://evil.test')
  expect(send).toHaveBeenCalledTimes(1)
  response(id, { ready: true, protocol: 1 })
  expect(send.mock.calls[1][0]).toMatchObject({ id, token: 'admin-session', operation: 'fetch', urls })
  response(id, { origin: 'http://not-requested.lan', status: 'success' })
  response(id, { origin: urls[0], status: 'success' }); response(id, { origin: urls[0], status: 'failed' })
  response(id, { done: true, code: 'wrong-account', error: '账号不一致' })
  expect(await pending).toEqual([{ origin: urls[0], status: 'success' }, { origin: urls[1], status: 'needs-browser', message: '账号不一致' }])
  expect(onResult).toHaveBeenCalledTimes(2)
})

it('cancels the job and ignores late results', async () => {
  const send = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  const controller = new AbortController(), onResult = vi.fn()
  const pending = fetchBrowserLibraryIcons('session', urls, controller.signal, onResult)
  const rejection = expect(pending).rejects.toHaveProperty('name', 'AbortError')
  const id = send.mock.calls[0][0].id
  response(id, { ready: true, protocol: 1 }); controller.abort()
  await rejection
  response(id, { origin: urls[0], status: 'success' })
  expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ id, operation: 'cancel' })
  expect(onResult).not.toHaveBeenCalled()
})
