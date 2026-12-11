export const SIDEBAR_LAST_OPENED_KEY = 'bookmark-vault.sidebar-last-opened-at.v1';
export const SIDEBAR_PREWARM_WINDOW_MS = 30 * 60_000;

export function shouldPrewarmSidebar(lastOpenedAt: unknown, visibilityState: DocumentVisibilityState, frameLoadStarted: boolean, isOpen: boolean, now = Date.now()): boolean {
  return typeof lastOpenedAt === 'number'
    && Number.isFinite(lastOpenedAt)
    && lastOpenedAt <= now
    && now - lastOpenedAt < SIDEBAR_PREWARM_WINDOW_MS
    && visibilityState === 'visible'
    && !frameLoadStarted
    && !isOpen;
}

export function shouldDiscardUnusedPrewarm(frameWasPrewarmed: boolean, hasOpenedThisPage: boolean, visibilityState: DocumentVisibilityState): boolean {
  return frameWasPrewarmed && !hasOpenedThisPage && visibilityState === 'hidden';
}
