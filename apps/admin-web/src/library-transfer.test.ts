// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { LibraryTree } from './api'
import { parseBrowserBookmarksHtml } from './browser-bookmarks'
import { libraryToBrowserBookmarksHtml, prepareLibraryImport } from './library-transfer'

describe('server library import and export', () => {
  it('round-trips mixed order, nested folders, and escaped user content through browser HTML', () => {
    const library: LibraryTree = {
      folders: [{ id: 'folder', title: '工作 <&> "项目"', position: 1, bookmarkCount: 1, children: [{ id: 'empty', title: '空文件夹', bookmarkCount: 0, children: [] }] }],
      bookmarks: [
        { id: 'last', title: 'Last', url: 'https://last.test', position: 2, parentId: null, folderPath: '' },
        { id: 'nested', title: '<img src=x onerror=alert(1)>', url: 'https://nested.test/?a=1&b="two"', position: 0, parentId: 'folder', folderPath: '' },
        { id: 'first', title: 'First & first', url: 'https://first.test', position: 0, parentId: null, folderPath: '' },
      ],
    }
    const html = libraryToBrowserBookmarksHtml(library)
    expect(html).not.toContain('<img src=x')
    const nodes = parseBrowserBookmarksHtml(html)
    expect(nodes.map(node => node.title)).toEqual(['First & first', '工作 <&> "项目"', 'Last'])
    expect(nodes[1]).toMatchObject({ kind: 'folder', children: [{ kind: 'bookmark', title: '<img src=x onerror=alert(1)>', url: 'https://nested.test/?a=1&b="two"' }, { kind: 'folder', title: '空文件夹', children: [] }] })
    const imported = prepareLibraryImport(html, 'bookmarks.html')
    expect(imported?.count).toBe(3)
    expect(imported?.xbel).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('preserves bookmarks whose older parent is missing and omits unsafe URLs', () => {
    const html = libraryToBrowserBookmarksHtml({ folders: [], bookmarks: [
      { id: 'orphan', title: 'Orphan', url: 'https://orphan.test', parentId: 'missing', folderPath: '' },
      { id: 'unsafe', title: 'Script', url: 'javascript:alert(1)', parentId: null, folderPath: '' },
    ] })
    expect(parseBrowserBookmarksHtml(html)).toEqual([{ kind: 'bookmark', title: 'Orphan', url: 'https://orphan.test' }])
    expect(html).not.toContain('javascript:')
  })

  it('accepts ordinary XBEL without rewriting it as a sync file', () => {
    const xbel = '<xbel version="1.0"><folder><title>Work</title><bookmark href="https://example.test"><title>Example</title></bookmark></folder></xbel>'
    expect(prepareLibraryImport(xbel, 'bookmarks.xbel')).toEqual({ xbel, count: 1 })
  })

  it.each(['{"encrypted":true,"ciphertext":"abc"}', '<xbel><bookmark href="https://example.test"></xbel>', '<html><body>Not a bookmark export</body></html>', '<xbel><bookmark href="javascript:alert(1)" /></xbel>'])('rejects unsupported or invalid import content: %s', source => {
    expect(prepareLibraryImport(source, 'bookmarks.xbel')).toBeNull()
  })
})
