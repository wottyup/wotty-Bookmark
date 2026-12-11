import { describe, expect, it } from 'vitest'
import type { BookmarkFolder, BookmarkItem, BookmarkTree } from './api'
import { getChangedNodeOrderGroups, getExplorerNodeList, moveSelectedNodesOneStep, placeExplorerNodeAtTarget, replaceExplorerNodeOrder } from './category-order'

const bookmark = (id: string, position: number, parentId = 'bar'): BookmarkItem => ({ id, position, parentId, title: id, url: `https://${id}.test`, folderPath: parentId })
const folder = (id: string, position: number, children: BookmarkFolder[] = []): BookmarkFolder => ({ id, position, title: id, bookmarkCount: 0, children })
const makeTree = (): BookmarkTree => ({
  status: 'ready', etag: null, version: null,
  folders: [{ ...folder('bar', 0, [folder('f1', 1, [folder('nested', 0)]), folder('f2', 3), folder('f3', 5)]), systemRoot: 'bookmark_bar' }],
  bookmarks: [bookmark('a', 0), bookmark('b', 2), bookmark('c', 4), bookmark('d', 6), bookmark('leaf', 1, 'f1')],
})
const ids = (tree: BookmarkTree, parent = 'bar') => getExplorerNodeList(tree, parent).map((node) => node.id)

describe('complete category sibling order', () => {
  it('matches the saved mixed order at every level, without changing the input arrays', () => {
    const tree = makeTree()
    expect(ids(tree)).toEqual(['a', 'f1', 'b', 'f2', 'c', 'f3', 'd'])
    expect(ids(tree, 'f1')).toEqual(['nested', 'leaf'])
    expect(tree.bookmarks.map((node) => node.id)).toEqual(['a', 'b', 'c', 'd', 'leaf'])
  })

  it('keeps stable legacy order if a sibling has no position', () => {
    const tree = makeTree()
    delete tree.bookmarks[0].position
    expect(ids(tree)).toEqual(['f1', 'f2', 'f3', 'a', 'b', 'c', 'd'])
  })

  it('inserts a bookmark at its actual target instead of swapping bookmark slots', () => {
    const tree = makeTree()
    const original = getExplorerNodeList(tree, 'bar')
    const ordered = placeExplorerNodeAtTarget(original, 'a', 'c', 'after')
    const after = replaceExplorerNodeOrder(tree, 'bar', ordered)
    expect(ids(after)).toEqual(['f1', 'b', 'f2', 'c', 'a', 'f3', 'd'])
    expect(getExplorerNodeList(after, 'bar').map((node) => node.position)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(ids(tree)).toEqual(['a', 'f1', 'b', 'f2', 'c', 'f3', 'd'])
    expect(after.folders[0].children[0].children).toBe(tree.folders[0].children[0].children)
    expect(after.bookmarks.find((node) => node.id === 'leaf')).toBe(tree.bookmarks[4])
  })

  it.each([
    ['up', ['a', 'b', 'd', 'f1', 'f2', 'c', 'f3']],
    ['down', ['a', 'f1', 'f2', 'c', 'f3', 'b', 'd']],
  ] as const)('keeps selected bookmarks contiguous when moving %s across folders', (direction, expected) => {
    const before = makeTree()
    const after = moveSelectedNodesOneStep(before, new Set(['b', 'd']), direction)
    expect(ids(after.tree)).toEqual(expected)
    expect(getChangedNodeOrderGroups(before, after.tree, after.changedParentIds)).toEqual([{
      parentId: 'bar', originalNodeIds: ids(before), nodeIds: expected,
    }])
  })

  it('allows the first bookmark to move above a folder and the last below one', () => {
    const tree = makeTree()
    tree.bookmarks = [bookmark('a', 2)]
    tree.folders[0].children = [folder('first', 1), folder('last', 3)]
    expect(ids(moveSelectedNodesOneStep(tree, new Set(['a']), 'up').tree)).toEqual(['a', 'first', 'last'])
    expect(ids(moveSelectedNodesOneStep(tree, new Set(['a']), 'down').tree)).toEqual(['first', 'last', 'a'])
  })

  it('groups folders without breaking their subtrees or swapping intervening bookmarks', () => {
    const tree = makeTree()
    const after = moveSelectedNodesOneStep(tree, new Set(['f1', 'f3']), 'down').tree
    expect(ids(after)).toEqual(['a', 'b', 'f2', 'c', 'd', 'f1', 'f3'])
    expect(ids(after, 'f1')).toEqual(['nested', 'leaf'])
    expect(after.folders[0].children.find((node) => node.id === 'f1')?.children).toBe(tree.folders[0].children[0].children)
  })

  it.each([
    ['up', ['f1', 'c', 'a', 'b', 'f2', 'f3', 'd']],
    ['down', ['a', 'b', 'f2', 'f3', 'f1', 'c', 'd']],
  ] as const)('moves a mixed folder and bookmark selection %s together', (direction, expected) => {
    const before = makeTree()
    const after = moveSelectedNodesOneStep(before, new Set(['f1', 'c']), direction)
    expect(ids(after.tree)).toEqual(expected)
    expect(ids(after.tree, 'f1')).toEqual(['nested', 'leaf'])
    expect(getChangedNodeOrderGroups(before, after.tree, after.changedParentIds)).toEqual([{
      parentId: 'bar', originalNodeIds: ids(before), nodeIds: expected,
    }])
  })

  it('builds independent complete snapshots when selected bookmarks belong to different folders', () => {
    const tree = makeTree()
    const after = moveSelectedNodesOneStep(tree, new Set(['b', 'leaf']), 'up')
    const groups = getChangedNodeOrderGroups(tree, after.tree, after.changedParentIds)
    expect(groups).toHaveLength(2)
    expect(groups.find((group) => group.parentId === 'f1')).toEqual({
      parentId: 'f1', originalNodeIds: ['nested', 'leaf'], nodeIds: ['leaf', 'nested'],
    })
    expect(groups.find((group) => group.parentId === 'bar')?.nodeIds).toEqual(['a', 'b', 'f1', 'f2', 'c', 'f3', 'd'])
  })

  it('does not save unchanged moves or move protected roots and missing selections', () => {
    const tree = makeTree()
    for (const selected of [['a'], ['bar'], ['missing']]) {
      const after = moveSelectedNodesOneStep(tree, new Set(selected), 'up')
      expect(after.tree).toBe(tree)
      expect(getChangedNodeOrderGroups(tree, after.tree, after.changedParentIds)).toEqual([])
    }
    const siblings = getExplorerNodeList(tree, 'bar')
    expect(placeExplorerNodeAtTarget(siblings, 'a', 'f1', 'before')).toBe(siblings)
  })
})
