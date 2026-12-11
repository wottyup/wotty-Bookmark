import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSidebarBookmark, openSidebarBookmarks } from './sidebar-navigation';
import { SIDEBAR_CLOSE_MESSAGE } from './sidebar-messages';

const tabs = vi.hoisted(() => ({ create: vi.fn(), sendMessage: vi.fn(), update: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { tabs } }));

describe('sidebar bookmark navigation', () => {
  afterEach(() => vi.resetAllMocks());

  it('waits for creation and the source panel to close before activating the destination', async () => {
    let finishCreation!: (tab: { id: number }) => void;
    let finishClosing!: () => void;
    tabs.create.mockReturnValueOnce(new Promise((resolve) => { finishCreation = resolve; }));
    tabs.sendMessage.mockReturnValueOnce(new Promise<void>((resolve) => { finishClosing = resolve; }));
    tabs.update.mockResolvedValueOnce({ id: 22, active: true });

    const opening = openSidebarBookmark('https://bookmark.test/', 11);
    expect(tabs.create).toHaveBeenCalledExactlyOnceWith({ url: 'https://bookmark.test/', active: false });
    expect(tabs.sendMessage).not.toHaveBeenCalled();
    expect(tabs.update).not.toHaveBeenCalled();

    finishCreation({ id: 22 });
    await Promise.resolve();
    expect(tabs.sendMessage).toHaveBeenCalledExactlyOnceWith(11, { type: SIDEBAR_CLOSE_MESSAGE }, { frameId: 0 });
    expect(tabs.update).not.toHaveBeenCalled();

    finishClosing();
    await expect(opening).resolves.toEqual({ id: 22, active: true });
    expect(tabs.update).toHaveBeenCalledExactlyOnceWith(22, { active: true });
  });

  it('leaves the source panel open if the destination cannot be created', async () => {
    const error = new Error('Cannot create tab');
    tabs.create.mockRejectedValueOnce(error);
    await expect(openSidebarBookmark('javascript:void(0)', 11)).rejects.toBe(error);
    expect(tabs.sendMessage).not.toHaveBeenCalled();
    expect(tabs.update).not.toHaveBeenCalled();
  });

  it('still shows the new page if the source page has disappeared', async () => {
    tabs.create.mockResolvedValueOnce({ id: 22 });
    tabs.sendMessage.mockRejectedValueOnce(new Error('No receiving tab'));
    tabs.update.mockResolvedValueOnce({ id: 22, active: true });

    await expect(openSidebarBookmark('https://bookmark.test/', 11)).resolves.toEqual({ id: 22, active: true });
    expect(tabs.update).toHaveBeenCalledExactlyOnceWith(22, { active: true });
  });

  it('does not close the source panel if the browser returns no destination tab ID', async () => {
    tabs.create.mockResolvedValueOnce({});
    await expect(openSidebarBookmark('https://bookmark.test/', 11)).rejects.toThrow('无法获取新标签页');
    expect(tabs.sendMessage).not.toHaveBeenCalled();
    expect(tabs.update).not.toHaveBeenCalled();
  });
});

describe('opening every bookmark in a folder', () => {
  afterEach(() => vi.resetAllMocks());

  it('creates every tab in order before closing the source and activating the first', async () => {
    const calls: string[] = [];
    tabs.create.mockImplementation(async ({ url }) => { calls.push(url); return { id: calls.length + 20 }; });
    tabs.sendMessage.mockImplementation(async () => { calls.push('close'); });
    tabs.update.mockImplementation(async id => { calls.push('activate:' + id); });
    await expect(openSidebarBookmarks(['https://one.test/', 'https://two.test/', 'https://three.test/'], 11)).resolves.toEqual({ opened: 3, failed: 0 });
    expect(calls).toEqual(['https://one.test/', 'https://two.test/', 'https://three.test/', 'close', 'activate:21']);
    expect(tabs.create.mock.calls.map(([details]) => details.active)).toEqual([false, false, false]);
    expect(tabs.sendMessage).toHaveBeenCalledExactlyOnceWith(11, { type: SIDEBAR_CLOSE_MESSAGE }, { frameId: 0 });
  });

  it('continues opening after a failed URL and reports partial success', async () => {
    tabs.create.mockResolvedValueOnce({ id: 21 }).mockRejectedValueOnce(new Error('Invalid URL')).mockResolvedValueOnce({ id: 23 });
    tabs.sendMessage.mockResolvedValue(undefined); tabs.update.mockResolvedValue({ id: 21 });
    await expect(openSidebarBookmarks(['https://one.test/', 'javascript:void(0)', 'https://three.test/'], 11)).resolves.toEqual({ opened: 2, failed: 1 });
    expect(tabs.create).toHaveBeenCalledTimes(3); expect(tabs.update).toHaveBeenCalledExactlyOnceWith(21, { active: true });
  });

  it('keeps the source open when every tab fails and treats an empty batch as a no-op', async () => {
    await expect(openSidebarBookmarks([], 11)).resolves.toEqual({ opened: 0, failed: 0 });
    expect(tabs.create).not.toHaveBeenCalled();
    tabs.create.mockRejectedValueOnce(new Error('Failed')).mockResolvedValueOnce({});
    await expect(openSidebarBookmarks(['https://one.test/', 'https://two.test/'], 11)).resolves.toEqual({ opened: 0, failed: 2 });
    expect(tabs.sendMessage).not.toHaveBeenCalled(); expect(tabs.update).not.toHaveBeenCalled();
  });

  it('keeps created tabs counted if the source or the first tab disappears', async () => {
    tabs.create.mockResolvedValueOnce({ id: 21 }).mockResolvedValueOnce({ id: 22 });
    tabs.sendMessage.mockRejectedValueOnce(new Error('Source closed'));
    tabs.update.mockRejectedValueOnce(new Error('First tab closed')).mockResolvedValueOnce({ id: 22 });
    await expect(openSidebarBookmarks(['https://one.test/', 'https://two.test/'], 11)).resolves.toEqual({ opened: 2, failed: 0 });
    expect(tabs.update.mock.calls).toEqual([[21, { active: true }], [22, { active: true }]]);
  });

  it('supports a standalone extension page without an owner tab', async () => {
    tabs.create.mockResolvedValueOnce({ id: 21 }); tabs.update.mockResolvedValueOnce({ id: 21 });
    await expect(openSidebarBookmarks(['https://one.test/'])).resolves.toEqual({ opened: 1, failed: 0 });
    expect(tabs.sendMessage).not.toHaveBeenCalled(); expect(tabs.update).toHaveBeenCalledExactlyOnceWith(21, { active: true });
  });
});
