import { describe, expect, it, vi } from 'vitest'
import { forgetLibraryFavicon, getCachedLibraryFavicon, getLibraryFaviconCandidates, rememberLibraryFavicon, subscribeLibraryFavicon } from './library-favicon'

describe('library favicon fallback candidates', () => {
  it('keeps LAN ports and never sends local names to hosted icon providers', () => {
    for (const origin of ['http://10.126.126.3:26546', 'http://nas', 'http://nas.lan', 'http://host.home.arpa', 'http://[fd00::1]:8080']) {
      const candidates = getLibraryFaviconCandidates(origin + '/app')
      expect(candidates).toHaveLength(7)
      expect(candidates.every(value => value.startsWith(origin + '/'))).toBe(true)
    }
  })

  it('isolates local icons by account and port without writing them to browser storage', () => {
    const storage = { getItem: vi.fn(() => null), setItem: vi.fn() }
    vi.stubGlobal('localStorage', storage)
    try {
      const url = 'http://10.126.126.3:26546/page'
      const first = vi.fn(), second = vi.fn()
      const stopFirst = subscribeLibraryFavicon(url, first, 'first-account')
      const stopSecond = subscribeLibraryFavicon(url, second, 'second-account')
      rememberLibraryFavicon(url, 'data:image/png;base64,first', 'first-account')
      expect(getCachedLibraryFavicon(url, 'first-account')).toBe('data:image/png;base64,first')
      expect(getCachedLibraryFavicon(url, 'second-account')).toBeNull()
      expect(getCachedLibraryFavicon('http://10.126.126.3:4173', 'first-account')).toBeNull()
      expect(getCachedLibraryFavicon(url)).toBeNull()
      expect(storage.setItem).not.toHaveBeenCalled()
      expect(first).toHaveBeenCalledTimes(1)
      expect(second).not.toHaveBeenCalled()
      stopFirst(); stopSecond()
    } finally { vi.unstubAllGlobals() }
  })
  it('builds first-party paths and a hosted fallback per origin', () => {
    expect(getLibraryFaviconCandidates('https://www.example.com/docs/page')).toEqual([
      'https://www.example.com/favicon.ico',
      'https://www.example.com/favicon.svg',
      'https://www.example.com/favicon.png',
      'https://www.example.com/favicon-32x32.png',
      'https://www.example.com/favicon-16x16.png',
      'https://www.example.com/apple-touch-icon.png',
      'https://www.example.com/apple-touch-icon-precomposed.png',
      'https://icons.duckduckgo.com/ip3/example.com.ico',
      'https://www.google.com/s2/favicons?domain=example.com&sz=64',
      'https://favicon.im/example.com',
      'https://icon.horse/icon/example.com',
    ])
  })

  it('ignores unsupported bookmark schemes', () => {
    expect(getLibraryFaviconCandidates('chrome://settings')).toEqual([])
    expect(getLibraryFaviconCandidates('not a url')).toEqual([])
  })

  it('notifies only affected websites and does not let an old failure remove a refreshed icon', () => {
    const listener = vi.fn(), unrelated = vi.fn()
    const unsubscribe = subscribeLibraryFavicon('https://notify.test/a', listener)
    const stopOther = subscribeLibraryFavicon('https://unrelated.test', unrelated)
    rememberLibraryFavicon('https://notify.test/b', 'old')
    rememberLibraryFavicon('https://notify.test/b', 'new')
    forgetLibraryFavicon('https://notify.test/a', 'old')
    expect(getCachedLibraryFavicon('https://notify.test')).toBe('new')
    expect(listener).toHaveBeenCalledTimes(2)
    expect(unrelated).not.toHaveBeenCalled()
    unsubscribe()
    rememberLibraryFavicon('https://notify.test', 'last')
    expect(listener).toHaveBeenCalledTimes(2)
    stopOther()
  })
})
