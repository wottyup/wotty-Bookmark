// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FolderPickerDropdown } from './FolderPickerDropdown';
import { loadFolderPickerHeight, saveFolderPickerHeight } from '../lib/folder-picker-preferences';

vi.mock('../lib/folder-picker-preferences', async original => ({
  ...await original<typeof import('../lib/folder-picker-preferences')>(),
  loadFolderPickerHeight: vi.fn(), saveFolderPickerHeight: vi.fn(),
}));

let root: Root, host: HTMLDivElement;
let viewport: EventTarget & { height: number; offsetTop: number };
const change = vi.fn();
const options = Array.from({ length: 16 }, (_, index) => ({ id: String(index), title: `文件夹 ${index}`, depth: index % 3 }));
const menu = () => host.querySelector<HTMLElement>('.folder-picker-dropdown')!;
const handle = () => host.querySelector<HTMLElement>('[role="separator"]')!;
const flushFrame = () => act(() => { vi.runOnlyPendingTimers(); });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  viewport = Object.assign(new EventTarget(), { height: 700, offsetTop: 0 });
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (!this.classList.contains('folder-picker-dropdown')) return new DOMRect();
    return new DOMRect(0, 100, 220, parseFloat(this.style.height) || Math.min(240, parseFloat(this.style.maxHeight) || 240));
  });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.mocked(loadFolderPickerHeight).mockReset().mockResolvedValue(null);
  vi.mocked(saveFolderPickerHeight).mockReset().mockResolvedValue();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

async function open(onCreateSubfolder?: (parentId: string) => void) {
  await act(async () => root.render(<FolderPickerDropdown compact onChange={change} onCreateSubfolder={onCreateSubfolder} options={options} value="0" />));
  await act(async () => host.querySelector<HTMLButtonElement>('.folder-picker-trigger')!.click());
  flushFrame();
}
function pointer(target: EventTarget, type: string, y: number, pointerId = 11) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY: y });
  Object.defineProperties(event, { pointerId: { value: pointerId }, isPrimary: { value: true } });
  act(() => { target.dispatchEvent(event); });
}
function key(value: string, shiftKey = false) {
  act(() => { handle().dispatchEvent(new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true })); });
}

it('restores a saved height and keeps search and folder selection usable', async () => {
  vi.mocked(loadFolderPickerHeight).mockResolvedValue(450);
  await open();
  expect(menu().style.height).toBe('450px');
  expect(host.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain('文件夹 0');
  const search = host.querySelector<HTMLInputElement>('.folder-picker-search input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '文件夹 15');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(host.querySelectorAll('[role="option"]')).toHaveLength(1);
  act(() => host.querySelector<HTMLButtonElement>('[role="option"]')!.click());
  expect(change).toHaveBeenCalledExactlyOnceWith('15');
  expect(menu()).toBeNull();
});

it('resizes live and saves only when the pointer is released', async () => {
  await open();
  pointer(handle(), 'pointerdown', 340);
  pointer(window, 'pointermove', 510); flushFrame();
  expect(menu().style.height).toBe('410px');
  expect(handle().getAttribute('aria-valuenow')).toBe('410');
  expect(saveFolderPickerHeight).not.toHaveBeenCalled();
  pointer(window, 'pointercancel', 510, 12);
  expect(menu().style.height).toBe('410px');
  pointer(window, 'pointerup', 510);
  expect(saveFolderPickerHeight).toHaveBeenCalledExactlyOnceWith(410);
  expect(change).not.toHaveBeenCalled();
});

it('does not save a mere tap on the resize handle', async () => {
  await open();
  pointer(handle(), 'pointerdown', 340); pointer(window, 'pointerup', 340);
  expect(saveFolderPickerHeight).not.toHaveBeenCalled();
  expect(menu().style.height).toBe('');
});

it('keeps an inline form picker open when its resize handle is clicked', async () => {
  await act(async () => root.render(<label>保存到<FolderPickerDropdown onChange={change} options={options} value="0" /></label>));
  await act(async () => host.querySelector<HTMLButtonElement>('.folder-picker-trigger')!.click());
  act(() => { handle().click(); });
  expect(menu()).not.toBeNull();
});

it('restores the previous height when a drag is cancelled and cleans up after closing', async () => {
  vi.mocked(loadFolderPickerHeight).mockResolvedValue(300);
  await open();
  pointer(handle(), 'pointerdown', 400); pointer(window, 'pointermove', 550); flushFrame();
  expect(menu().style.height).toBe('450px');
  pointer(window, 'pointercancel', 550);
  expect(menu().style.height).toBe('300px');
  pointer(handle(), 'pointerdown', 400); pointer(window, 'pointermove', 450); flushFrame();
  key('Escape');
  expect(menu()).toBeNull();
  pointer(window, 'pointermove', 620); pointer(window, 'pointerup', 620); flushFrame();
  expect(saveFolderPickerHeight).not.toHaveBeenCalled();
});

it('supports keyboard resizing and an explicit reset to automatic height', async () => {
  await open();
  key('ArrowDown'); expect(menu().style.height).toBe('260px');
  key('ArrowUp', true); expect(menu().style.height).toBe('210px');
  key('Home'); expect(menu().style.height).toBe('120px');
  key('End'); expect(menu().style.height).toBe('592px');
  act(() => host.querySelector<HTMLButtonElement>('.folder-picker-height-reset')!.click());
  expect(menu().style.height).toBe('');
  expect(saveFolderPickerHeight).toHaveBeenLastCalledWith(null);
});

it('clamps to the visual viewport without overwriting the preference', async () => {
  vi.mocked(loadFolderPickerHeight).mockResolvedValue(500);
  await open(); expect(menu().style.height).toBe('500px');
  act(() => { viewport.height = 350; viewport.dispatchEvent(new Event('resize')); });
  expect(menu().style.height).toBe('242px');
  act(() => { viewport.height = 700; viewport.dispatchEvent(new Event('resize')); });
  expect(menu().style.height).toBe('500px');
  expect(saveFolderPickerHeight).not.toHaveBeenCalled();
});

it('does not overwrite a user adjustment with a late preference load', async () => {
  let loaded!: (height: number) => void;
  vi.mocked(loadFolderPickerHeight).mockImplementation(() => new Promise(resolve => { loaded = resolve; }));
  await open();
  key('ArrowDown');
  await act(async () => loaded(800));
  expect(menu().style.height).toBe('260px');
  expect(saveFolderPickerHeight).toHaveBeenLastCalledWith(260);
});

it('keeps selection usable when preference storage is unavailable', async () => {
  vi.mocked(loadFolderPickerHeight).mockRejectedValue(new Error('offline'));
  vi.mocked(saveFolderPickerHeight).mockRejectedValue(new Error('offline'));
  await open();
  await act(async () => key('ArrowDown'));
  act(() => host.querySelector<HTMLButtonElement>('[role="option"]')!.click());
  expect(change).toHaveBeenCalledWith('0');
});

it('creates under the right-clicked folder without selecting it or saving a bookmark', async () => {
  const create = vi.fn();
  await open(create);
  const option = host.querySelectorAll<HTMLButtonElement>('[role="option"]')[15]!;
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 });
  act(() => { option.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true);
  expect(change).not.toHaveBeenCalled();
  expect(host.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain('文件夹 0');
  expect(host.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
  expect(host.querySelector('[role="menuitem"]')?.textContent).toBe('新增子文件夹');
  act(() => host.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
  expect(create).toHaveBeenCalledExactlyOnceWith('15');
  expect(change).not.toHaveBeenCalled();
  expect(menu()).toBeNull();
});

it('opens the context menu from the keyboard and dismisses one layer at a time', async () => {
  const create = vi.fn();
  await open(create);
  const option = host.querySelectorAll<HTMLButtonElement>('[role="option"]')[4]!;
  act(() => { option.focus(); option.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })); });
  const item = host.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
  expect(document.activeElement).toBe(item);
  act(() => { item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  expect(host.querySelector('[role="menu"]')).toBeNull();
  expect(menu()).not.toBeNull();
  expect(document.activeElement).toBe(option);
  act(() => { option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  expect(menu()).toBeNull();
  expect(change).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled();
});

it('closes the context menu when the folder list scrolls without choosing a folder', async () => {
  const create = vi.fn();
  await open(create);
  act(() => { host.querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  expect(host.querySelector('[role="menu"]')).not.toBeNull();
  act(() => { host.querySelector('.folder-picker-list')!.dispatchEvent(new Event('scroll')); });
  expect(host.querySelector('[role="menu"]')).toBeNull();
  expect(menu()).not.toBeNull();
  expect(change).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled();
});
