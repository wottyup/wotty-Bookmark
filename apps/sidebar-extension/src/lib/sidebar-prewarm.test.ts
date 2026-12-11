import { describe, expect, it } from 'vitest';
import { shouldDiscardUnusedPrewarm, shouldPrewarmSidebar, SIDEBAR_PREWARM_WINDOW_MS } from './sidebar-prewarm';

describe('sidebar background prewarm policy', () => {
  const now = 1_000_000_000;

  it('warms only a visible page after recent sidebar use', () => {
    expect(shouldPrewarmSidebar(now - 60_000, 'visible', false, false, now)).toBe(true);
    expect(shouldPrewarmSidebar(null, 'visible', false, false, now)).toBe(false);
    expect(shouldPrewarmSidebar(now - SIDEBAR_PREWARM_WINDOW_MS, 'visible', false, false, now)).toBe(false);
    expect(shouldPrewarmSidebar(now + 1, 'visible', false, false, now)).toBe(false);
    expect(shouldPrewarmSidebar(now - 60_000, 'hidden', false, false, now)).toBe(false);
  });

  it('does not start a second iframe when loading or already open', () => {
    expect(shouldPrewarmSidebar(now - 60_000, 'visible', true, false, now)).toBe(false);
    expect(shouldPrewarmSidebar(now - 60_000, 'visible', false, true, now)).toBe(false);
  });

  it('releases an unused warmed iframe when its tab goes into the background', () => {
    expect(shouldDiscardUnusedPrewarm(true, false, 'hidden')).toBe(true);
    expect(shouldDiscardUnusedPrewarm(true, true, 'hidden')).toBe(false);
    expect(shouldDiscardUnusedPrewarm(true, false, 'visible')).toBe(false);
  });
});
