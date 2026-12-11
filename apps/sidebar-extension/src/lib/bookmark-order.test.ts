import { describe, expect, it } from 'vitest';
import { applyNodeOrder, findDropIndicator, indexSortableNodes, planBookmarkMove, planNodeOrder, previewNodeOrder, resolveFolderOrderTarget } from './bookmark-order';
import { toNodes } from './library-nodes';
import type { LibraryTree } from './library';

const tree: LibraryTree = {
  folders: [{ id: 'bar', title: '书签栏', position: 1, bookmarkCount: 3, children: [{ id: 'child', title: '子目录', position: 1, bookmarkCount: 1, children: [] }] }],
  bookmarks: [
    { id: 'a', title: 'A', url: 'https://a.test', parentId: 'bar', position: 0, folderPath: '' },
    { id: 'b', title: 'B', url: 'https://b.test', parentId: 'bar', position: 2, folderPath: '' },
    { id: 'c', title: 'C', url: 'https://c.test', parentId: 'bar', position: 3, folderPath: '' },
    { id: 'nested', title: 'Nested', url: 'https://nested.test', parentId: 'child', position: 0, folderPath: '' },
    { id: 'root-a', title: 'Root A', url: 'https://root-a.test', parentId: null, position: 0, folderPath: '' },
    { id: 'root-b', title: 'Root B', url: 'https://root-b.test', parentId: null, position: 2, folderPath: '' },
  ],
};

describe('sidebar bookmark ordering', () => {
  it('moves a root bookmark into a folder and a lone folder bookmark back to root', () => {
    const entries = indexSortableNodes(toNodes(tree));
    const folders = new Set(['bar', 'child', 'empty']);
    expect(planBookmarkMove(entries, folders, 'root-a', 'empty', true)).toEqual({ id: 'root-a', parentId: 'empty' });
    expect(planBookmarkMove(entries, folders, 'nested', null, true)).toEqual({ id: 'nested', parentId: null });
    expect(planBookmarkMove(entries, folders, 'nested', 'bar', true)).toEqual({ id: 'nested', parentId: 'bar' });
  });

  it('rejects unchanged or invalid moves and respects the native browser root constraint', () => {
    const entries = indexSortableNodes(toNodes(tree));
    const folders = new Set(['bar', 'child']);
    expect(planBookmarkMove(entries, folders, 'root-a', null, true)).toBeNull();
    expect(planBookmarkMove(entries, folders, 'nested', 'child', true)).toBeNull();
    expect(planBookmarkMove(entries, folders, 'nested', 'missing', true)).toBeNull();
    expect(planBookmarkMove(entries, folders, 'missing', 'bar', true)).toBeNull();
    expect(planBookmarkMove(entries, folders, 'bar', 'child', true)).toBeNull();
    expect(planBookmarkMove(entries, folders, 'nested', null, false)).toBeNull();
    expect(planBookmarkMove(entries, folders, 'nested', 'bar', false)).toEqual({ id: 'nested', parentId: 'bar' });
  });

  it('inserts in both directions while preserving the relative order of every other sibling', () => {
    const down = planNodeOrder(toNodes(tree), 'a', 'c', 'after')!;
    expect(down.originalSiblingIds).toEqual(['a', 'child', 'b', 'c']);
    expect(down.siblingIds).toEqual(['child', 'b', 'c', 'a']);
    const reordered = applyNodeOrder(tree, down);
    expect(toNodes(reordered).find((n) => n.id === 'bar')!.children!.map((n) => n.id)).toEqual(['child', 'b', 'c', 'a']);
    expect(reordered.folders[0]!.children[0]!.position).toBe(0);
    expect(reordered.bookmarks.find((b) => b.id === 'nested')).toBe(tree.bookmarks[3]);
    const up = planNodeOrder(toNodes(reordered), 'a', 'b', 'before')!;
    expect(toNodes(applyNodeOrder(reordered, up)).find((n) => n.id === 'bar')!.children!.map((n) => n.id)).toEqual(['child', 'a', 'b', 'c']);
  });

  it('normalizes all affected sibling positions, including folders', () => {
    const order = planNodeOrder(toNodes(tree), 'root-b', 'root-a', 'before')!;
    expect(order.parentId).toBeNull();
    const reordered = applyNodeOrder(tree, order);
    expect(toNodes(reordered).map((n) => n.id)).toEqual(['root-b', 'root-a', 'bar']);
    expect(reordered.folders[0]!.position).toBe(2);
  });

  it('moves across an interleaved folder even when bookmark-only order is unchanged', () => {
    const order = planNodeOrder(toNodes(tree), 'a', 'b', 'before')!;
    expect(order.siblingIds).toEqual(['child', 'a', 'b', 'c']);
    expect(toNodes(applyNodeOrder(tree, order)).find((node) => node.id === 'bar')!.children!.map((node) => node.id)).toEqual(order.siblingIds);
  });

  it('inserts around a folder between two bookmarks instead of swapping their slots', () => {
    const pair = { ...tree, bookmarks: tree.bookmarks.filter((node) => node.id !== 'c') };
    const order = planNodeOrder(toNodes(pair), 'a', 'b', 'after')!;
    expect(order.siblingIds).toEqual(['child', 'b', 'a']);
    expect(toNodes(applyNodeOrder(pair, order)).find((node) => node.id === 'bar')!.children!.map((node) => node.id)).toEqual(['child', 'b', 'a']);
  });

  it('rejects cross-directory sorting, missing items, self-drops and unchanged positions', () => {
    const nodes = toNodes(tree);
    for (const [id, target, placement] of [['a', 'nested', 'before'], ['child', 'nested', 'after'], ['child', 'b', 'before'], ['gone', 'b', 'before'], ['a', 'a', 'after'], ['c', 'b', 'after']] as const) {
      expect(planNodeOrder(nodes, id, target, placement)).toBeNull();
    }
  });

  it('indexes same-directory neighbors including folders and excludes system roots', () => {
    const nodes = toNodes(tree);
    nodes.find((node) => node.id === 'bar')!.systemRoot = 'bookmark_bar';
    const entries = indexSortableNodes(nodes);
    expect(entries.get('a')).toMatchObject({ parentId: 'bar', previousId: undefined, nextId: 'child' });
    expect(entries.get('c')).toMatchObject({ parentId: 'bar', previousId: 'b', nextId: undefined });
    expect(entries.get('nested')).toMatchObject({ parentId: 'child', previousId: undefined, nextId: undefined });
    expect(entries.get('child')).toMatchObject({ parentId: 'bar', previousId: 'a', nextId: 'b', url: undefined });
    expect(entries.has('bar')).toBe(false);
    expect(planNodeOrder(nodes, 'bar', 'root-a', 'before')).toBeNull();
    expect(planNodeOrder(nodes, 'root-a', 'bar', 'after')).toBeNull();
  });

  it('moves folders among bookmarks and other folders while preserving their full contents', () => {
    const mixed: LibraryTree = { ...tree, folders: [{ ...tree.folders[0]!, children: [
      { ...tree.folders[0]!.children[0]!, children: [{ id: 'sub', title: 'Sub', position: 1, bookmarkCount: 0, children: [] }] },
      { id: 'other', title: 'Other', position: 4, bookmarkCount: 0, children: [] },
    ] }] };
    const down = applyNodeOrder(mixed, planNodeOrder(toNodes(mixed), 'child', 'other', 'after')!);
    expect(toNodes(down).find((node) => node.id === 'bar')!.children!.map((node) => node.id)).toEqual(['a', 'b', 'c', 'other', 'child']);
    const up = applyNodeOrder(down, planNodeOrder(toNodes(down), 'child', 'a', 'before')!);
    expect(toNodes(up).find((node) => node.id === 'bar')!.children!.map((node) => node.id)).toEqual(['child', 'a', 'b', 'c', 'other']);
    expect(up.folders[0]!.children[0]!.children).toEqual(mixed.folders[0]!.children[0]!.children);
    expect(up.bookmarks.find((node) => node.id === 'nested')).toBe(mixed.bookmarks.find((node) => node.id === 'nested'));
    const aroundFolder = planNodeOrder(toNodes(mixed), 'a', 'child', 'after')!;
    expect(aroundFolder.siblingIds).toEqual(['child', 'a', 'b', 'c', 'other']);
  });

  it('maps expanded descendants to a sibling folder without targeting the source subtree', () => {
    const nodes = toNodes(tree);
    const bar = nodes.find((node) => node.id === 'bar')!;
    bar.children!.push({ id: 'other', title: 'Other', children: [{ id: 'deep', title: 'Deep', children: [{ id: 'leaf', title: 'Leaf', url: 'https://leaf.test' }] }] });
    const entries = indexSortableNodes(nodes);
    expect(resolveFolderOrderTarget(entries, 'child', 'leaf')).toBe('other');
    expect(resolveFolderOrderTarget(entries, 'child', 'b')).toBe('b');
    expect(resolveFolderOrderTarget(entries, 'child', 'nested')).toBeNull();
    expect(resolveFolderOrderTarget(entries, 'child', 'root-a')).toBeNull();
    expect(resolveFolderOrderTarget(entries, 'a', 'leaf')).toBeNull();
  });

  it('places insertion indicators outside the whole expanded folder group', () => {
    const visible = [{ id: 'first', depth: 1 }, { id: 'folder', depth: 1 }, { id: 'child', depth: 2 }, { id: 'leaf', depth: 3 }, { id: 'last', depth: 1 }];
    expect(findDropIndicator(visible, { targetId: 'folder', placement: 'after' })).toEqual({ id: 'leaf', depth: 1, placement: 'after' });
    expect(findDropIndicator(visible, { targetId: 'folder', placement: 'before' })).toEqual({ id: 'folder', depth: 1, placement: 'before' });
    expect(findDropIndicator(visible, { targetId: 'folder', placement: 'inside' })).toEqual({ id: 'folder', depth: 1, placement: 'inside' });
    expect(findDropIndicator(visible.filter((node) => node.depth < 2), { targetId: 'folder', placement: 'after' })).toEqual({ id: 'folder', depth: 1, placement: 'after' });
  });
});

describe('sidebar insertion space preview', () => {
  const visible = [{ id: 'bar', depth: 0 }, { id: 'a', depth: 1 }, { id: 'folder', depth: 1 }, { id: 'child', depth: 2 }, { id: 'leaf', depth: 3 }, { id: 'b', depth: 1 }, { id: 'c', depth: 1 }];
  const ids = (rows: ReturnType<typeof previewNodeOrder>['rows']) => rows.map((node) => node?.id ?? null);

  it('moves the vacant slot in either direction and closes the source slot', () => {
    const down = previewNodeOrder(visible, 'a', { targetId: 'c', placement: 'after' });
    expect(ids(down.rows)).toEqual(['bar', 'folder', 'child', 'leaf', 'b', 'c', null]);
    expect(down).toMatchObject({ gapIndex: 6, depth: 1 });
    const up = previewNodeOrder(visible, 'c', { targetId: 'a', placement: 'before' });
    expect(ids(up.rows)).toEqual(['bar', null, 'a', 'folder', 'child', 'leaf', 'b']);
    expect(up).toMatchObject({ gapIndex: 1, depth: 1 });
    expect(visible.map((node) => node.id)).toEqual(['bar', 'a', 'folder', 'child', 'leaf', 'b', 'c']);
    expect(down.rows[1]).toBe(visible[2]);
  });

  it('opens a slot after the full expanded target group', () => {
    const preview = previewNodeOrder(visible, 'c', { targetId: 'folder', placement: 'after' });
    expect(ids(preview.rows)).toEqual(['bar', 'a', 'folder', 'child', 'leaf', null, 'b']);
    expect(preview).toMatchObject({ gapIndex: 5, depth: 1 });
  });

  it('lifts expanded source subtrees together while reserving only one row', () => {
    const preview = previewNodeOrder(visible, 'folder', { targetId: 'c', placement: 'after' });
    expect(ids(preview.rows)).toEqual(['bar', 'a', 'b', 'c', null]);
    expect(preview).toMatchObject({ gapIndex: 4, depth: 1 });
    expect(visible.slice(2, 5).map((node) => node.id)).toEqual(['folder', 'child', 'leaf']);
  });

  it('matches the destination depth when moving bookmarks to another directory', () => {
    const preview = previewNodeOrder(visible, 'b', { targetId: 'leaf', placement: 'before' });
    expect(ids(preview.rows)).toEqual(['bar', 'a', 'folder', 'child', null, 'leaf', 'c']);
    expect(preview).toMatchObject({ gapIndex: 4, depth: 3 });
  });

  it('keeps the initial slot for folder moves, missing targets and source-descendant targets', () => {
    for (const drop of [null, { targetId: 'folder', placement: 'inside' }, { targetId: 'missing', placement: 'after' }] as const) {
      expect(ids(previewNodeOrder(visible, 'b', drop).rows)).toEqual(['bar', 'a', 'folder', 'child', 'leaf', null, 'c']);
    }
    expect(ids(previewNodeOrder(visible, 'folder', { targetId: 'leaf', placement: 'after' }).rows)).toEqual(['bar', 'a', null, 'b', 'c']);
    expect(previewNodeOrder(visible, 'missing', null)).toMatchObject({ rows: visible, gapIndex: -1 });
  });
});
