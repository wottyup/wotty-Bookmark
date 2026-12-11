// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BookmarkNode } from '../lib/browser-api';
import { BookmarkContextMenu, type BookmarkContextTarget } from './BookmarkContextMenu';

let root: Root, host: HTMLDivElement, trigger: HTMLButtonElement;
let target: BookmarkContextTarget;
const action = vi.fn(), close = vi.fn();
const folder: BookmarkNode = { id: 'folder', title: '文件夹', children: [] };
const menu = () => host.querySelector<HTMLElement>('[role="menu"]')!;
const items = () => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];

beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('innerWidth', 1024); vi.stubGlobal('innerHeight', 768);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(176);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(172);
  host = document.createElement('div'); trigger = document.createElement('button');
  document.body.append(trigger, host); root = createRoot(host);
  target = { nodeId: 'folder', x: 1000, y: 750, trigger };
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); trigger.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function render(node = folder, canPaste = false, disabled = false) {
  function Harness() {
    const [open, setOpen] = useState(true);
    return open ? <BookmarkContextMenu canPaste={canPaste} disabled={disabled} node={node} onAction={action} onClose={(restoreFocus) => {
      close(restoreFocus); setOpen(false); if (restoreFocus) trigger.focus();
    }} target={target} /> : null;
  }
  act(() => root.render(<Harness />));
}
function key(key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => { document.activeElement!.dispatchEvent(event); });
  return event;
}

it('shows the folder actions and disables opening an empty folder and empty paste', () => {
  render();
  expect(items().map(item => item.textContent)).toEqual(['打开全部', '新增子文件夹', '重命名', '剪切', '粘贴', '删除']);
  expect(items()[0]?.disabled).toBe(true);
  expect(items()[4]?.disabled).toBe(true);
  act(() => items()[1]!.click());
  expect(action).toHaveBeenCalledExactlyOnceWith('create-folder'); expect(menu()).toBeNull();
});

it('opens all when bookmarks are only inside a nested folder', () => {
  render({ ...folder, children: [{ id: 'child', title: '下级', children: [{ id: 'page', title: '网页', url: 'https://example.test/' }] }] });
  expect(items()[0]?.disabled).toBe(false);
  act(() => items()[0]!.click());
  expect(action).toHaveBeenCalledExactlyOnceWith('open-all'); expect(menu()).toBeNull();
});

it('allows opening all bookmarks under a protected system root', () => {
  render({ ...folder, systemRoot: 'bookmark_bar', children: [{ id: 'page', title: '网页', url: 'https://example.test/' }] });
  expect(items()[0]?.disabled).toBe(false);
  act(() => items()[0]!.click());
  expect(action).toHaveBeenCalledExactlyOnceWith('open-all');
});

it('shows only cut and delete for a bookmark and restores focus after cutting', () => {
  render({ id: 'bookmark', title: '网页', url: 'https://example.test/' });
  expect(items().map(item => item.textContent)).toEqual(['剪切', '删除']);
  act(() => items()[0]!.click());
  expect(action).toHaveBeenCalledExactlyOnceWith('cut'); expect(close).toHaveBeenCalledWith(true);
  expect(document.activeElement).toBe(trigger);
});

it('protects system folders and skips disabled items during keyboard navigation', () => {
  render({ ...folder, systemRoot: 'bookmark_bar' }, true);
  expect(items().map(item => item.disabled)).toEqual([true, false, true, true, false, true]);
  expect(document.activeElement).toBe(items()[1]);
  expect(key('ArrowDown').defaultPrevented).toBe(true); expect(document.activeElement).toBe(items()[4]);
  key('Home'); expect(document.activeElement).toBe(items()[1]);
  key('End'); expect(document.activeElement).toBe(items()[4]);
  key('ArrowUp'); expect(document.activeElement).toBe(items()[1]);
  expect(key('Escape').defaultPrevented).toBe(true);
  expect(menu()).toBeNull(); expect(document.activeElement).toBe(trigger); expect(action).not.toHaveBeenCalled();
});

it('keeps the menu within the lower and right viewport edges and suppresses its native menu', () => {
  render(); expect(menu().style.left).toBe('840px'); expect(menu().style.top).toBe('588px');
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  act(() => { menu().dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true); expect(menu()).not.toBeNull();
});

it.each(['pointerdown', 'scroll', 'resize', 'blur', 'sidebar-close'])('closes on %s and cleans up its listeners', type => {
  render();
  act(() => {
    menu().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    menu().dispatchEvent(new Event('scroll', { bubbles: false }));
  });
  expect(menu()).not.toBeNull();
  act(() => {
    if (type === 'sidebar-close') window.dispatchEvent(new MessageEvent('message', { source: window, data: { type: 'wotty-bookmark:sidebar-visibility', open: false } }));
    else if (type === 'pointerdown' || type === 'scroll') document.body.dispatchEvent(new Event(type, { bubbles: true }));
    else window.dispatchEvent(new Event(type));
  });
  expect(menu()).toBeNull(); expect(close).toHaveBeenCalledTimes(1);
  act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
  expect(close).toHaveBeenCalledTimes(1);
});

it('does not run actions while another operation is busy', () => {
  render(folder, true, true);
  expect(items().every(item => item.disabled)).toBe(true);
  act(() => items().forEach(item => item.click()));
  expect(action).not.toHaveBeenCalled();
});
