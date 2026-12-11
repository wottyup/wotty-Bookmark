import { describe, expect, it, vi } from 'vitest';
import { announceSidebarReady, SIDEBAR_READY_MESSAGE, SIDEBAR_READY_REQUEST_MESSAGE } from './sidebar-ready';

function createFrame() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const frame = {
    parent: { postMessage: vi.fn() },
    location: { search: '?load=3&prewarm=1' },
    requestAnimationFrame: vi.fn(), // A hidden iframe never runs these callbacks.
    addEventListener: vi.fn((_type: string, listener: (event: MessageEvent) => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: (event: MessageEvent) => void) => listeners.delete(listener)),
  };
  const request = (source: unknown = frame.parent, load = 3) => {
    for (const listener of listeners) listener({ source, data: { type: SIDEBAR_READY_REQUEST_MESSAGE, load } } as MessageEvent);
  };
  return { frame, request };
}

describe('sidebar cached-view readiness', () => {
  it('announces a committed prewarm immediately even when animation frames never run', () => {
    const { frame } = createFrame();
    announceSidebarReady(frame as unknown as Window);
    expect(frame.parent.postMessage).toHaveBeenCalledWith({ type: SIDEBAR_READY_MESSAGE, load: 3 }, '*');
    expect(frame.requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('can recover a missed notification when the parent opens the same loaded frame', () => {
    const { frame, request } = createFrame();
    announceSidebarReady(frame as unknown as Window);
    frame.parent.postMessage.mockClear();
    request();
    expect(frame.parent.postMessage).toHaveBeenCalledExactlyOnceWith({ type: SIDEBAR_READY_MESSAGE, load: 3 }, '*');
  });

  it('ignores a different sender and requests for a previous load', () => {
    const { frame, request } = createFrame();
    announceSidebarReady(frame as unknown as Window);
    frame.parent.postMessage.mockClear();
    request({});
    request(frame.parent, 2);
    expect(frame.parent.postMessage).not.toHaveBeenCalled();
  });

  it('stops responding after cleanup and does not notify a standalone page', () => {
    const { frame, request } = createFrame();
    announceSidebarReady(frame as unknown as Window)?.();
    frame.parent.postMessage.mockClear();
    request();
    expect(frame.parent.postMessage).not.toHaveBeenCalled();
    const standalone = { ...frame, parent: null as unknown };
    standalone.parent = standalone;
    expect(announceSidebarReady(standalone as unknown as Window)).toBeUndefined();
  });
});
