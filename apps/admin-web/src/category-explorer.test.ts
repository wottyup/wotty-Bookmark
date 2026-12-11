import { describe, expect, it } from 'vitest'
import type { BookmarkFolder, BookmarkItem } from './api'
import { calculateExplorerSelection, getExplorerBookmarkList, getExplorerFolderList, getExplorerNavigationState, placeBookmarkAtTarget, replaceBookmarkSiblingOrder } from './category-explorer'

const folders: BookmarkFolder[] = [
  { id: 'zebra', title: 'Zebra', bookmarkCount: 0, children: [] },
  { id: 'projects', title: '项目', bookmarkCount: 0, children: [
    { id: 'later', title: 'Later', bookmarkCount: 0, children: [] },
    { id: 'alpha', title: 'Alpha', bookmarkCount: 0, children: [] },
  ] },
  { id: 'alpha-root', title: 'Alpha', bookmarkCount: 0, children: [] },
]

const bookmarks: BookmarkItem[] = [
  { id: 'root-one', title: 'Root one', url: 'https://one.example', parentId: null, folderPath: '' },
  { id: 'child-one', title: 'Child one', url: 'https://child.example', parentId: 'projects', folderPath: '项目' },
  { id: 'root-two', title: 'Root two', url: 'https://two.example', parentId: null, folderPath: '' },
  { id: 'child-two', title: 'Child two', url: 'https://other.example', parentId: 'projects', folderPath: '项目' },
]

describe('mixed explorer selection', () => {
  const nodes = [folders[0], bookmarks[0], folders[1], bookmarks[2]]

  it.each(['ctrlKey', 'metaKey'] as const)('toggles both folders and bookmarks with %s', (key) => {
    const first = calculateExplorerSelection(nodes, new Set(), null, 'zebra', { [key]: true })
    const second = calculateExplorerSelection(nodes, first.ids, first.anchorId, 'root-one', { [key]: true })
    expect([...second.ids]).toEqual(['zebra', 'root-one'])
    const third = calculateExplorerSelection(nodes, second.ids, second.anchorId, 'zebra', { [key]: true })
    expect([...third.ids]).toEqual(['root-one'])
    expect([...second.ids]).toEqual(['zebra', 'root-one'])
  })

  it('selects a mixed range in visible order and preserves the anchor', () => {
    const range = calculateExplorerSelection(nodes, new Set(['projects']), 'projects', 'zebra', { shiftKey: true })
    expect([...range.ids]).toEqual(['zebra', 'root-one', 'projects'])
    expect(range.anchorId).toBe('projects')
  })

  it.each(['ctrlKey', 'metaKey'] as const)('appends a range with %s and Shift', (key) => {
    const range = calculateExplorerSelection(nodes, new Set(['zebra']), 'projects', 'root-two', { [key]: true, shiftKey: true })
    expect([...range.ids]).toEqual(['zebra', 'projects', 'root-two'])
  })

  it('drops hidden selections and falls back safely when the anchor leaves the directory', () => {
    const filtered = [bookmarks[0], folders[1]]
    const next = calculateExplorerSelection(filtered, new Set(['root-two', 'root-one']), 'root-two', 'projects', { shiftKey: true })
    expect([...next.ids]).toEqual(['root-one', 'projects'])
    expect(next.anchorId).toBe('projects')
  })

  it('excludes protected roots from ranges and ignores missing or protected targets', () => {
    const root: BookmarkFolder = { id: 'bar', title: 'Bookmarks bar', systemRoot: 'bookmark_bar', bookmarkCount: 0, children: [] }
    const protectedNodes = [bookmarks[0], root, folders[1], bookmarks[2]]
    const range = calculateExplorerSelection(protectedNodes, new Set(), 'root-one', 'root-two', { shiftKey: true })
    expect([...range.ids]).toEqual(['root-one', 'projects', 'root-two'])
    for (const clickedId of ['bar', 'missing']) {
      const next = calculateExplorerSelection(protectedNodes, new Set(['root-one', 'bar']), 'bar', clickedId, { ctrlKey: true })
      expect([...next.ids]).toEqual(['root-one'])
      expect(next.anchorId).toBeNull()
    }
  })
})

describe('category explorer navigation', () => {
  it('clears the current-level folder filter when entering a folder', () => {
    expect(getExplorerNavigationState('linux-do')).toEqual({
      currentExplorerFolderId: 'linux-do',
      folderFilterQuery: '',
      selectedFolderId: 'linux-do',
    })
  })

  it('selects all bookmarks and clears the filter when returning to the root folder', () => {
    expect(getExplorerNavigationState(null)).toEqual({
      currentExplorerFolderId: null,
      folderFilterQuery: '',
      selectedFolderId: 'all',
    })
  })

  it('keeps the server order at the root and in child directories', () => {
    expect(getExplorerFolderList(folders, null).map((folder) => folder.id)).toEqual(['zebra', 'projects', 'alpha-root'])
    expect(getExplorerFolderList(folders, 'projects').map((folder) => folder.id)).toEqual(['later', 'alpha'])
    expect(getExplorerBookmarkList(bookmarks, null).map((bookmark) => bookmark.id)).toEqual(['root-one', 'root-two'])
    expect(getExplorerBookmarkList(bookmarks, 'projects').map((bookmark) => bookmark.id)).toEqual(['child-one', 'child-two'])
    expect(getExplorerBookmarkList(bookmarks, 'later')).toEqual([])
  })

  it('reorders only the supplied sibling bookmarks and leaves unchanged moves alone', () => {
    const childBookmarks = getExplorerBookmarkList(bookmarks, 'projects')
    const ordered = placeBookmarkAtTarget(childBookmarks, 'child-two', 'child-one', 'before')
    expect(ordered.map((bookmark) => bookmark.id)).toEqual(['child-two', 'child-one'])
    expect(replaceBookmarkSiblingOrder(bookmarks, 'projects', ordered).map((bookmark) => bookmark.id)).toEqual(['root-one', 'child-two', 'root-two', 'child-one'])
    expect(placeBookmarkAtTarget(childBookmarks, 'child-one', 'child-two', 'before')).toBe(childBookmarks)
    expect(placeBookmarkAtTarget(childBookmarks, 'root-one', 'child-two', 'after')).toBe(childBookmarks)
  })
})
