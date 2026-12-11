import { describe, expect, it } from 'vitest';
import {
  collectBookmarkUrls,
  countBookmarks,
  flattenVisibleNodes,
  getFolderOptions,
  restoreExpandedFolders,
  searchBookmarks,
} from './bookmark-tree';
import type { BookmarkNode } from './browser-api';

const tree: BookmarkNode[] = [
  {
    id: 'bar',
    title: '书签栏',
    children: [
      { id: 'design', title: '设计灵感', children: [{ id: 'linear', title: 'Linear', url: 'https://linear.app' }] },
      { id: 'docs', title: '浏览器文档', url: 'https://developer.chrome.com' },
    ],
  },
];

describe('bookmark tree helpers', () => {
  it('collects every nested bookmark in saved order independently of expansion', () => {
    expect(collectBookmarkUrls(tree)).toEqual(['https://linear.app', 'https://developer.chrome.com']);
  });

  it('preserves duplicate bookmarks and skips empty branches and blank addresses', () => {
    expect(collectBookmarkUrls([{ id: 'empty', title: '空', children: [] }, { id: 'blank', title: '空地址', url: ' ' },
      { id: 'first', title: '一', url: ' https://same.test/ ' }, { id: 'second', title: '二', url: 'https://same.test/' },
    ])).toEqual(['https://same.test/', 'https://same.test/']);
    expect(collectBookmarkUrls([])).toEqual([]);
  });
  it('opens only top-level folders when there is no saved expansion state', () => {
    expect([...restoreExpandedFolders(new Set(['bar', 'design', 'deep']), new Set(['bar']), { knownFolderIds: [], expandedFolderIds: [] })]).toEqual(['bar']);
  });

  it('restores chosen branches, keeps collapsed folders closed and discards deleted ids', () => {
    expect([...restoreExpandedFolders(new Set(['bar', 'design', 'new-root', 'new-child']), new Set(['bar', 'new-root']), {
      knownFolderIds: ['bar', 'design', 'deleted'], expandedFolderIds: ['design', 'deleted'],
    })]).toEqual(['design', 'new-root']);
  });
  it('flattens only expanded branches and keeps depth', () => {
    expect(flattenVisibleNodes(tree, new Set(['bar']))).toMatchObject([
      { id: 'bar', depth: 0 },
      { id: 'design', depth: 1 },
      { id: 'docs', depth: 1 },
    ]);
    expect(flattenVisibleNodes(tree, new Set(['bar', 'design']))).toMatchObject([
      { id: 'bar', depth: 0 },
      { id: 'design', depth: 1 },
      { id: 'linear', depth: 2 },
      { id: 'docs', depth: 1 },
    ]);
  });

  it('searches titles, urls, and folder breadcrumbs', () => {
    expect(searchBookmarks(tree, 'linear')).toEqual([
      { node: tree[0]!.children![0]!.children![0], breadcrumb: ['书签栏', '设计灵感'] },
    ]);
    expect(searchBookmarks(tree, 'chrome')).toHaveLength(1);
    expect(searchBookmarks(tree, '设计灵感')).toEqual([
      { node: tree[0]!.children![0]!.children![0], breadcrumb: ['书签栏', '设计灵感'] },
    ]);
  });

  it('counts bookmarks and excludes the edited folder from destinations', () => {
    expect(countBookmarks(tree)).toBe(2);
    expect(getFolderOptions(tree, 'bar')).toEqual([]);
    expect(getFolderOptions(tree)).toMatchObject([{ id: 'bar' }, { id: 'design' }]);
  });

  it('keeps folder rows eligible for expanded and collapsed folder icons', () => {
    expect(tree[0]?.children?.[0]?.children).toBeDefined();
    expect(tree[0]?.children?.[0]?.url).toBeUndefined();
  });

  it('keeps nested folder depth available for sidebar indentation', () => {
    const rows = flattenVisibleNodes(tree, new Set(['bar', 'design']));
    expect(rows.find((row) => row.id === 'bar')?.depth).toBe(0);
    expect(rows.find((row) => row.id === 'design')?.depth).toBe(1);
  });
});
