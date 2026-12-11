export const SIDEBAR_READY_MESSAGE = 'wotty-bookmark:sidebar-ready';
export const SIDEBAR_READY_REQUEST_MESSAGE = 'wotty-bookmark:sidebar-ready-request';

/** Call after React commits the cached view and restored theme, including offscreen prewarms. */
export function announceSidebarReady(frameWindow: Window = window): (() => void) | undefined {
  if (frameWindow.parent === frameWindow) return;
  const load = Number(new URLSearchParams(frameWindow.location.search).get('load'));
  const reportReady = () => frameWindow.parent.postMessage({ type: SIDEBAR_READY_MESSAGE, load }, '*');
  const onReadyRequest = (event: MessageEvent<unknown>) => {
    if (event.source !== frameWindow.parent || typeof event.data !== 'object' || event.data === null) return;
    if ('type' in event.data && event.data.type === SIDEBAR_READY_REQUEST_MESSAGE && 'load' in event.data && event.data.load === load) reportReady();
  };
  frameWindow.addEventListener('message', onReadyRequest);
  // Offscreen iframes can have requestAnimationFrame paused indefinitely. The
  // committed view and theme are sufficient; readiness must not depend on painting.
  reportReady();
  return () => frameWindow.removeEventListener('message', onReadyRequest);
}
