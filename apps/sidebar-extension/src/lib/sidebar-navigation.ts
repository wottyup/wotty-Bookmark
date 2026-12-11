import { browser } from 'wxt/browser';
import { SIDEBAR_CLOSE_MESSAGE } from './sidebar-messages';
import type { OpenBookmarksResult } from './sidebar-messages';

/** Finish closing the source overlay before its page can be backgrounded. */
export async function openSidebarBookmark(url: string, sourceTabId: number) {
  const tab = await browser.tabs.create({ url, active: false });
  if (tab.id == null) throw new Error('无法获取新标签页');
  // The source page may have closed during navigation. Its disappearance must
  // not prevent the successfully created bookmark tab from becoming visible.
  await browser.tabs.sendMessage(sourceTabId, { type: SIDEBAR_CLOSE_MESSAGE }, { frameId: 0 }).catch(() => undefined);
  return browser.tabs.update(tab.id, { active: true });
}

/** Complete the batch in the background before leaving the source page. */
export async function openSidebarBookmarks(urls: string[], sourceTabId?: number): Promise<OpenBookmarksResult> {
  const openedIds: number[] = [];
  let failed = 0;
  for (const url of urls) {
    try {
      const tab = await browser.tabs.create({ url, active: false });
      if (tab.id == null) throw new Error('无法获取新标签页');
      openedIds.push(tab.id);
    } catch { failed += 1; }
  }
  if (openedIds.length) {
    if (sourceTabId != null) await browser.tabs.sendMessage(sourceTabId, { type: SIDEBAR_CLOSE_MESSAGE }, { frameId: 0 }).catch(() => undefined);
    for (const id of openedIds) {
      try { await browser.tabs.update(id, { active: true }); break; } catch { /* A newly opened tab may already have been closed. */ }
    }
  }
  return { opened: openedIds.length, failed };
}
