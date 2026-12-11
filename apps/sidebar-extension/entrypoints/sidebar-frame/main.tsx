import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { announceSidebarReady } from '../../src/lib/sidebar-ready';
import '../../src/styles.css';

const SIDEBAR_ACTIVITY_MESSAGE = 'wotty-bookmark:sidebar-activity';
const ACTIVITY_REPORT_INTERVAL_MS = 200;
let lastActivityReportAt = 0;

function SidebarReadySignal({ viewReady }: { viewReady: boolean }) {
  useEffect(() => {
    if (!viewReady || !document.getElementById('root')?.firstElementChild) return;
    return announceSidebarReady();
  }, [viewReady]);
  return null;
}

function SidebarFrame() {
  const [viewReady, setViewReady] = useState(false);
  const reportViewReady = useCallback(() => setViewReady(true), []);
  return <>
    <App onInitialViewReady={reportViewReady} />
    <SidebarReadySignal viewReady={viewReady} />
  </>;
}

const reportSidebarActivity = (event: Event) => {
  if (window.parent === window) return;
  const now = Date.now();
  if (now - lastActivityReportAt < ACTIVITY_REPORT_INTERVAL_MS) return;
  lastActivityReportAt = now;
  const pointerInside = event instanceof PointerEvent && event.pointerType !== 'touch' ? true : undefined;
  window.parent.postMessage({ type: SIDEBAR_ACTIVITY_MESSAGE, pointerInside }, '*');
};

const reportSidebarPointerBoundary = (event: PointerEvent) => {
  if (window.parent === window || event.pointerType === 'touch') return;
  // Enter/leave must bypass activity throttling so a quick return cancels
  // the parent's pending close even when the pointer then stays motionless.
  window.parent.postMessage({ type: SIDEBAR_ACTIVITY_MESSAGE, pointerInside: event.type === 'pointerenter' }, '*');
};

document.documentElement.addEventListener('pointerenter', reportSidebarPointerBoundary, { passive: true });
document.documentElement.addEventListener('pointerleave', reportSidebarPointerBoundary, { passive: true });

['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'change', 'scroll'].forEach((type) => {
  window.addEventListener(type, reportSidebarActivity, { capture: true, passive: true });
});

// Keyboard events do not cross the extension iframe boundary. Inner menus and
// dialogs consume Escape first; otherwise the outer drawer owns dismissal.
window.addEventListener('keydown', (event) => {
  if (window.parent === window || event.key !== 'Escape' || event.isComposing) return;
  const innerInteraction = document.querySelector('[role="dialog"], [role="menu"], .folder-picker.is-open, .bookmark-drag-preview, .is-cut');
  window.setTimeout(() => {
    if (!event.defaultPrevented && !innerInteraction) window.parent.postMessage({ type: 'wotty-bookmark:close-mobile-panel' }, '*');
  }, 0);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SidebarFrame />
  </StrictMode>,
);
