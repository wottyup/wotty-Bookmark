import { describe, expect, it } from 'vitest';
import { applyConfirmedMutation } from './confirmed-mutation';
import { toNodes } from './library-nodes';
import type { LibraryTree } from './library';

const makeTree = (): LibraryTree => ({
  folders: [{ id: 'bar', title: '收藏夹栏', systemRoot: 'bookmark_bar', position: 0, bookmarkCount: 2, children: [
    { id: 'nested', title: '资料', position: 1, bookmarkCount: 1, children: [] },
  ] }, { id: 'other', title: '其他收藏夹', systemRoot: 'other', position: 1, bookmarkCount: 0, children: [] }],
  bookmarks: [
    { id: 'first', title: 'First', url: 'https://first.test/', position: 0, parentId: 'bar', folderPath: '收藏夹栏' },
    { id: 'child', title: 'Child', url: 'https://child.test/', position: 0, parentId: 'nested', folderPath: '收藏夹栏 / 资料' },
  ],
});

describe('confirmed modal mutations', () => {
  it('renames a folder without changing its parent or sibling order and updates descendant paths', () => {
    const tree = makeTree();
    const next = applyConfirmedMutation(tree, { type: 'rename', id: 'nested', title: '新名称' });
    expect(toNodes(next)[0]?.children?.map(node => node.id)).toEqual(['first', 'nested']);
    expect(next.folders[0]?.children[0]?.title).toBe('新名称');
    expect(next.bookmarks.find(node => node.id === 'child')).toMatchObject({ parentId: 'nested', folderPath: '收藏夹栏 / 新名称' });
    expect(tree.folders[0]?.children[0]?.title).toBe('资料');
  });
  it('updates a bookmark without changing mixed sibling order or the original tree', () => {
    const tree = makeTree();
    const next = applyConfirmedMutation(tree, { type: 'edit', id: 'first', title: 'Updated', url: 'https://updated.test/', parentId: 'bar' });
    expect(next.bookmarks.find((node) => node.id === 'first')).toMatchObject({ title: 'Updated', url: 'https://updated.test/', parentId: 'bar' });
    expect(toNodes(next)[0]?.children?.map((node) => node.id)).toEqual(['first', 'nested']);
    expect(tree.bookmarks[0]?.title).toBe('First');
  });

  it('rebuilds descendants paths when a folder is renamed and moved', () => {
    const next = applyConfirmedMutation(makeTree(), { type: 'edit', id: 'nested', title: 'Moved', parentId: 'other' });
    expect(next.folders[0]?.bookmarkCount).toBe(1);
    expect(next.folders[1]?.bookmarkCount).toBe(1);
    expect(next.folders[1]?.children[0]?.title).toBe('Moved');
    expect(next.bookmarks.find((node) => node.id === 'child')).toMatchObject({ parentId: 'nested', folderPath: '其他收藏夹 / Moved' });
  });

  it('appends a moved bookmark after mixed destination siblings and updates ancestor counts', () => {
    const next = applyConfirmedMutation(makeTree(), { type: 'edit', id: 'first', title: 'First', parentId: 'nested' });
    expect(toNodes(next)[0]?.children?.[0]?.children?.map((node) => node.id)).toEqual(['child', 'first']);
    expect(next.folders[0]?.bookmarkCount).toBe(2);
    expect(next.folders[0]?.children[0]?.bookmarkCount).toBe(2);
  });

  it('removes a folder and its bookmarks after a confirmed deletion', () => {
    const tree = makeTree();
    const next = applyConfirmedMutation(tree, { type: 'delete', id: 'nested' });
    expect(next.bookmarks.map((node) => node.id)).toEqual(['first']);
    expect(next.folders[0]?.children).toEqual([]);
    expect(next.folders[0]?.bookmarkCount).toBe(1);
    expect(tree.folders[0]?.children).toHaveLength(1);
  });

  it('removes a single bookmark and preserves unrelated folders', () => {
    const next = applyConfirmedMutation(makeTree(), { type: 'delete', id: 'first' });
    expect(next.bookmarks.map((node) => node.id)).toEqual(['child']);
    expect(next.folders[0]?.bookmarkCount).toBe(1);
    expect(next.folders[1]?.systemRoot).toBe('other');
  });

  it('keeps the snapshot when a node or destination is missing or would create a cycle', () => {
    const tree = makeTree();
    expect(applyConfirmedMutation(tree, { type: 'delete', id: 'missing' })).toBe(tree);
    expect(applyConfirmedMutation(tree, { type: 'edit', id: 'first', title: 'First', parentId: 'missing' })).toBe(tree);
    expect(applyConfirmedMutation(tree, { type: 'edit', id: 'bar', title: 'Bar', parentId: 'nested' })).toBe(tree);
  });
});
