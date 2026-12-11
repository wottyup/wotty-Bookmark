import { expect, it } from 'vitest';
import type { BookmarkNode } from './browser-api';
import { planClipboardMove } from './bookmark-clipboard';

const nodes: BookmarkNode[] = [{ id: 'bar', title: '收藏夹栏', systemRoot: 'bookmark_bar', children: [
  { id: 'source', title: '源文件夹', parentId: 'bar', children: [
    { id: 'child', title: '子文件夹', parentId: 'source', children: [{ id: 'grandchild', title: '下级', parentId: 'child', children: [] }] },
    { id: 'bookmark', title: '网页', url: 'https://example.test/', parentId: 'source' },
  ] },
  { id: 'destination', title: '目标文件夹', parentId: 'bar', children: [] },
] }];

it('moves either a bookmark or an entire folder into a destination folder', () => {
  expect(planClipboardMove(nodes, 'bookmark', 'destination')).toEqual({ id: 'bookmark', parentId: 'destination' });
  expect(planClipboardMove(nodes, 'source', 'destination')).toEqual({ id: 'source', parentId: 'destination' });
});

it('rejects a folder being pasted into itself, its child or its grandchild', () => {
  for (const id of ['source', 'child', 'grandchild']) expect(planClipboardMove(nodes, 'source', id)).toBeNull();
});

it('protects system roots while allowing them as destinations', () => {
  expect(planClipboardMove(nodes, 'bar', 'destination')).toBeNull();
  expect(planClipboardMove(nodes, 'bookmark', 'bar')).toEqual({ id: 'bookmark', parentId: 'bar' });
});

it('rejects same-parent moves, stale items and non-folder destinations', () => {
  expect(planClipboardMove(nodes, 'source', 'bar')).toBeNull();
  expect(planClipboardMove(nodes, 'bookmark', 'source')).toBeNull();
  expect(planClipboardMove(nodes, 'missing', 'destination')).toBeNull();
  expect(planClipboardMove(nodes, 'source', 'missing')).toBeNull();
  expect(planClipboardMove(nodes, 'source', 'bookmark')).toBeNull();
});
