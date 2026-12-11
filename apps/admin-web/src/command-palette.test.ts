import { describe, expect, it } from 'vitest'
import { buildCommandItems, flattenLibraryFolders } from './command-palette'
import type { LibraryBookmark, LibraryFolder } from './api'

const sampleFolders: LibraryFolder[] = [
  {
    id: 'bar',
    title: '收藏夹栏',
    bookmarkCount: 1,
    systemRoot: 'bookmark_bar',
    children: [
      { id: 'dev', title: '开发文档', bookmarkCount: 2, children: [] },
    ],
  },
]

const sampleBookmarks: LibraryBookmark[] = [
  { id: 'b1', title: 'React Docs', url: 'https://react.dev', parentId: 'dev', folderPath: '收藏夹栏 / 开发文档' },
  { id: 'b2', title: 'Rust Lang', url: 'https://www.rust-lang.org', parentId: 'bar', folderPath: '收藏夹栏' },
]

describe('command palette helpers', () => {
  it('flattens library folders with depth and folderPath', () => {
    const flat = flattenLibraryFolders(sampleFolders)
    expect(flat).toHaveLength(2)
    expect(flat[0]).toMatchObject({ id: 'bar', depth: 0, parentId: null, folderPath: '收藏夹栏' })
    expect(flat[1]).toMatchObject({ id: 'dev', depth: 1, parentId: 'bar', folderPath: '收藏夹栏 / 开发文档' })
  })

  it('filters bookmarks, folders, pages, and actions by query', () => {
    const flat = flattenLibraryFolders(sampleFolders)
    const results = buildCommandItems({
      query: 'react',
      pages: [
        { id: 'overview', label: '概览', group: '工作台' },
        { id: 'categories', label: '分类管理', group: '数据管理' },
      ],
      folders: flat,
      bookmarks: sampleBookmarks,
      actionItems: [
        { actionId: 'create-bookmark', title: '新建书签', subtitle: '', keywords: 'add' },
      ],
    })

    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ group: 'bookmarks', title: 'React Docs' })
  })

  it('shows quick actions, pages, and bookmarks when query is empty', () => {
    const flat = flattenLibraryFolders(sampleFolders)
    const results = buildCommandItems({
      query: '',
      pages: [{ id: 'overview', label: '概览' }],
      folders: flat,
      bookmarks: sampleBookmarks,
      actionItems: [{ actionId: 'create-bookmark', title: '新建书签', subtitle: '', keywords: '' }],
    })

    expect(results.some((item) => item.group === 'actions')).toBe(true)
    expect(results.some((item) => item.group === 'pages')).toBe(true)
    expect(results.some((item) => item.group === 'bookmarks')).toBe(true)
  })

  it('keeps secondary tools searchable without filling the default page list', () => {
    const options = {
      pages: [{ id: 'data', label: '数据与备份' }, { id: 'backup', label: '备份与还原', searchOnly: true }],
      folders: [], bookmarks: [], actionItems: [],
    }
    expect(buildCommandItems({ ...options, query: '' }).map(item => item.key)).toEqual(['page-data'])
    expect(buildCommandItems({ ...options, query: '还原' })).toMatchObject([{ sectionId: 'backup' }])
  })
})
