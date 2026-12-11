import { describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from './api'
import { filterLibraryBookmarks, normalizeBookmarkUrl, runLibraryBatch } from './library-interactions'

describe('library interactions', () => {
  it('normalizes pasted domains and rejects unsafe or malformed addresses', () => {
    expect(normalizeBookmarkUrl('  example.com/reading  ')).toBe('https://example.com/reading')
    expect(normalizeBookmarkUrl('http://localhost:3000')).toBe('http://localhost:3000/')
    for (const url of ['', 'not a host', 'javascript:alert(1)', 'data:text/html,hi', 'file:///tmp/bookmark', 'https://']) {
      expect(normalizeBookmarkUrl(url)).toBeNull()
    }
  })

  it('combines folder scopes and multiple search words without changing saved order', () => {
    const bookmarks = [
      { id: '2', title: 'Article 20', url: 'https://reading.dev/b', parentId: 'child', folderPath: '阅读 / 开发' },
      { id: '1', title: 'Article 2', url: 'https://reading.dev/a', parentId: 'reading', folderPath: '阅读' },
      { id: '3', title: 'Elsewhere', url: 'https://reading.dev/c', parentId: 'work', folderPath: '工作' },
    ]
    expect(filterLibraryBookmarks(bookmarks, 'READING 开发', new Set(['reading', 'child']), 'saved').map((item) => item.id)).toEqual(['2'])
    expect(filterLibraryBookmarks(bookmarks, '', new Set(['reading']), 'saved').map((item) => item.id)).toEqual(['1'])
    expect(filterLibraryBookmarks(bookmarks, '', null, 'title').map((item) => item.id)).toEqual(['1', '2', '3'])
    expect(bookmarks.map((item) => item.id)).toEqual(['2', '1', '3'])
  })

  it('retains failed IDs and continues a partially failed batch for safe retries and undo', async () => {
    const action = vi.fn(async (id: string) => { if (id === 'b') throw new Error('Conflict') })
    expect(await runLibraryBatch(['a', 'b', 'c'], action)).toEqual({ succeeded: ['a', 'c'], failed: ['b'] })
    expect(action.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c'])
  })

  it('stops a batch after a connection or authorization failure and keeps remaining IDs retryable', async () => {
    const action = vi.fn(async (id: string) => { if (id === 'b') throw new ApiRequestError('Offline', 0) })
    expect(await runLibraryBatch(['a', 'b', 'c'], action)).toEqual({ succeeded: ['a'], failed: ['b', 'c'] })
    expect(action).toHaveBeenCalledTimes(2)
  })
})
