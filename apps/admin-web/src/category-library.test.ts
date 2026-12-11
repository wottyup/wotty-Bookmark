import { describe, expect, it } from 'vitest'
import type { LibraryTree } from './api'
import { reuseUnchangedCategoryTree, toCategoryTree } from './category-library'

describe('category library adapter', () => {
  it('keeps empty folders from the server library in the category tree', () => {
    const library: LibraryTree = {
      folders: [{ id: 'empty', title: '空白文件夹', bookmarkCount: 0, children: [] }],
      bookmarks: [],
    }

    expect(toCategoryTree(library)).toMatchObject({
      status: 'ready',
      folders: library.folders,
      bookmarks: library.bookmarks,
    })
  })

  it('retains tree identity on unchanged polls and accepts changed bookmark or folder data', () => {
    const current = toCategoryTree({
      folders: [{ id: 'folder', title: '阅读', bookmarkCount: 1, children: [] }],
      bookmarks: [{ id: 'bookmark', title: '文章', url: 'https://example.test', parentId: 'folder', folderPath: '阅读', position: 0 }],
    })
    expect(reuseUnchangedCategoryTree(current, structuredClone(current))).toBe(current)
    const next = structuredClone(current)
    next.bookmarks[0].title = '新标题'
    expect(reuseUnchangedCategoryTree(current, next)).toBe(next)
    const folderUpdate = structuredClone(current)
    folderUpdate.folders[0].title = '新的文件夹'
    expect(reuseUnchangedCategoryTree(current, folderUpdate)).toBe(folderUpdate)
    expect(reuseUnchangedCategoryTree(null, current)).toBe(current)
  })
})
