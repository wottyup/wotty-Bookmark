import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { getMobileBookmarkPanelGeometry, getMobileFloatingEntryGeometry } from '../src/lib/mobile-floating-entry';
import { shouldDiscardUnusedPrewarm, shouldPrewarmSidebar, SIDEBAR_LAST_OPENED_KEY } from '../src/lib/sidebar-prewarm';
import { SIDEBAR_READY_MESSAGE, SIDEBAR_READY_REQUEST_MESSAGE } from '../src/lib/sidebar-ready';
import { SIDEBAR_CLOSE_MESSAGE } from '../src/lib/sidebar-messages';
import { DRAWER_OPEN_DURATION_MS, loadFloatingDrawer, type FloatingDrawer } from '../src/lib/floating-drawer';
import { applySidebarSurface, isSidebarTheme, SIDEBAR_SURFACE_MESSAGE, SIDEBAR_THEME_PREFERENCES_KEY } from '../src/lib/sidebar-surface';

const HOST_ID = 'wotty-bookmark-floating-sidebar';
const TOGGLE_FLOATING_SIDEBAR_MESSAGE = 'wotty-bookmark:toggle-floating-sidebar';
const SIDEBAR_VISIBILITY_MESSAGE = 'wotty-bookmark:sidebar-visibility';
const SIDEBAR_ACTIVITY_MESSAGE = 'wotty-bookmark:sidebar-activity';
const FRAME_API_REQUEST = 'wotty-bookmark:frame-api-request';
const FRAME_API_RESPONSE = 'wotty-bookmark:frame-api-response';
const MOBILE_CLOSE_MESSAGE = 'wotty-bookmark:close-mobile-panel';
const AUTO_CLOSE_DELAY_MS = 3_000;
const FLOATING_SIDEBAR_WIDTH_KEY = 'bookmark-vault.floating-sidebar-width.v1';
const FLOATING_TOGGLE_POSITION_KEY = 'bookmark-vault.floating-sidebar-toggle-position.v1';
const DEFAULT_SIDEBAR_WIDTH = 390;
const MIN_SIDEBAR_WIDTH = 280;
const SIDEBAR_EDGE_RESERVE = 44;
const DEFAULT_TOGGLE_POSITION = 0.5;
const TOGGLE_HEIGHT = 34;
const TOGGLE_EDGE_INSET = 8;
const OVERLAY_SCROLLBAR_RESERVE = 14;
const TOGGLE_DRAG_THRESHOLD = 4;
const RECENT_USE_WRITE_INTERVAL_MS = 60_000;

async function restoreSidebarSurface(host: HTMLElement) {
  try {
    const values = await browser.storage.local.get(SIDEBAR_THEME_PREFERENCES_KEY);
    const settings = values[SIDEBAR_THEME_PREFERENCES_KEY];
    applySidebarSurface(host, settings && typeof settings === 'object' && 'theme' in settings ? settings.theme : 'light');
  } catch {
    applySidebarSurface(host, 'light');
  }
}

const mobileStyles = `
:host {
  all: initial !important;
  position: fixed !important;
  inset: 0 !important;
  z-index: 2147483647 !important;
  display: block !important;
  width: 100vw !important;
  height: 100vh !important;
  pointer-events: none !important;
}
*, *::before, *::after { box-sizing: border-box; }
.mobile-toggle {
  position: absolute;
  z-index: 4;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.mobile-toggle::before {
  position: absolute;
  inset: 10%;
  border: var(--wotty-mobile-toggle-border-width, 1px) solid #bfdbfe;
  border-radius: 50%;
  background: #f8fafc;
  box-shadow: 0 var(--wotty-mobile-toggle-shadow-y, 4px) var(--wotty-mobile-toggle-shadow-blur, 12px) rgba(15, 23, 42, 0.26);
  content: '';
  pointer-events: none;
}
.mobile-toggle:active::before { background: #dbeafe; }
.mobile-toggle:focus-visible { outline: none; }
.mobile-toggle:focus-visible::before { outline: var(--wotty-mobile-toggle-focus-width, 2px) solid #2563eb; outline-offset: var(--wotty-mobile-toggle-focus-offset, 2px); }
.mobile-toggle[data-error='true']::before { border-color: #ef4444; }
.mobile-toggle img { position: relative; display: block; width: 46%; height: 46%; object-fit: contain; pointer-events: none; }
.mobile-panel {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--wotty-sidebar-canvas, #f8fafc);
  pointer-events: none;
}
:host([data-open='true']) .mobile-panel { pointer-events: auto; }
.mobile-panel iframe { display: block; width: 100%; height: 100%; border: 0; background: var(--wotty-sidebar-canvas, #f8fafc); visibility: hidden; }
.mobile-panel[data-frame-ready='true'] iframe { visibility: visible; }
.mobile-frame-placeholder {
  position: absolute;
  inset: 0;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 8px;
  padding: 16px;
  background: var(--wotty-sidebar-canvas, #f8fafc);
  color: var(--wotty-sidebar-muted, #475569);
  font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  text-align: center;
}
.mobile-frame-spinner {
  width: 22px;
  height: 22px;
  border: 2px solid var(--wotty-sidebar-accent-soft, #bfdbfe);
  border-top-color: var(--wotty-sidebar-accent, #2563eb);
  border-radius: 50%;
  animation: wotty-mobile-spin 700ms linear infinite;
}
.mobile-frame-error { display: none; }
.mobile-frame-retry {
  margin-top: 10px;
  padding: 8px 12px;
  border: 1px solid var(--wotty-sidebar-line, #e2e8f0);
  border-radius: 8px;
  background: var(--wotty-sidebar-button-background, #fff);
  color: var(--wotty-sidebar-muted, #475569);
  font: inherit;
}
.mobile-panel[data-frame-error='true'] .mobile-frame-spinner,
.mobile-panel[data-frame-error='true'] .mobile-frame-message { display: none; }
.mobile-panel[data-frame-error='true'] .mobile-frame-error { display: block; }
.mobile-panel[data-frame-ready='true'] .mobile-frame-placeholder { display: none; }
@keyframes wotty-mobile-spin { to { transform: rotate(360deg); } }
`;

const styles = `
:host {
  all: initial !important;
  position: fixed !important;
  inset: 0 !important;
  z-index: 2147483647 !important;
  display: block !important;
  width: 100vw !important;
  height: 100vh !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  pointer-events: none !important;
  overflow: clip !important;
  --wotty-sidebar-width: min(390px, calc(100vw - 44px));
  --wotty-toggle-top: 50%;
  --wotty-scrollbar-width: 0px;
}

*, *::before, *::after { box-sizing: border-box; }

.panel {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--wotty-sidebar-canvas, #f8fafc);
  pointer-events: none;
}
:host([data-open='true']) .panel { pointer-events: auto; }
:host([data-open='false'][data-instant-close='true']) .resize-handle { transition: none; visibility: hidden; }

.panel iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: var(--wotty-sidebar-canvas, #f8fafc);
  visibility: hidden;
}
.panel[data-frame-ready='true'] iframe { visibility: visible; }

.frame-placeholder {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 10px;
  background: var(--wotty-sidebar-canvas, #f8fafc);
  color: var(--wotty-sidebar-muted, #475569);
  font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

.frame-placeholder-spinner {
  width: 22px;
  height: 22px;
  border: 2px solid var(--wotty-sidebar-accent-soft, #bfdbfe);
  border-top-color: var(--wotty-sidebar-accent, #2563eb);
  border-radius: 50%;
  animation: wotty-sidebar-spin 700ms linear infinite;
}

.frame-placeholder-error {
  display: none;
  max-width: 260px;
  padding: 0 18px;
  text-align: center;
}

.frame-placeholder-retry {
  display: block;
  margin: 12px auto 0;
  padding: 7px 12px;
  border: 1px solid var(--wotty-sidebar-line, #e2e8f0);
  border-radius: 7px;
  background: var(--wotty-sidebar-button-background, #ffffff);
  color: var(--wotty-sidebar-muted, #475569);
  cursor: pointer;
}

.panel[data-frame-error='true'] .frame-placeholder-spinner,
.panel[data-frame-error='true'] .frame-placeholder-message {
  display: none;
}

.panel[data-frame-error='true'] .frame-placeholder-error { display: block; }
.panel[data-frame-ready='true'] .frame-placeholder { display: none; }

@keyframes wotty-sidebar-spin { to { transform: rotate(360deg); } }

.resize-handle {
  position: absolute;
  top: 0;
  left: -5px;
  z-index: 3;
  width: 8px;
  height: 100%;
  cursor: col-resize;
  opacity: 0;
  pointer-events: none;
  touch-action: none;
}

.resize-handle::after {
  position: absolute;
  top: 50%;
  left: 2px;
  width: 3px;
  height: 44px;
  border-radius: 999px;
  background: #cbd5e1;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.9), 0 1px 5px rgba(15, 23, 42, 0.16);
  content: '';
  transform: translateY(-50%);
  transition: background 160ms ease, box-shadow 160ms ease, transform 160ms ease;
}

:host([data-open='true']) .resize-handle {
  opacity: 0.6;
  pointer-events: auto;
}

.resize-handle:hover,
:host([data-resizing='true']) .resize-handle {
  opacity: 1;
}

.resize-handle:hover::after,
:host([data-resizing='true']) .resize-handle::after {
  background: #2563eb;
  box-shadow: 0 0 0 1px #ffffff, 0 2px 8px rgba(37, 99, 235, 0.38);
  transform: translateY(-50%) scaleY(1.18);
}

.resize-handle:focus-visible::after {
  background: #2563eb;
  box-shadow: 0 0 0 3px #bfdbfe;
}

.edge-toggle {
  position: absolute;
  z-index: 4;
  top: var(--wotty-toggle-top);
  right: calc(5px + var(--wotty-scrollbar-width));
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  padding: 0;
  border: 1px solid #ffffff;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 0 0 1px rgba(37, 99, 235, 0.42), 0 4px 12px rgba(15, 23, 42, 0.26);
  cursor: pointer;
  opacity: 0;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  visibility: hidden;
  transform: translateY(-50%);
  transition: right ${DRAWER_OPEN_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), transform 160ms ease, background 160ms ease, box-shadow 160ms ease, opacity 120ms ease;
}

:host([data-toggle-ready='true']) .edge-toggle {
  opacity: 1;
  visibility: visible;
}

.edge-toggle:hover {
  background: #eff6ff;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.2), 0 6px 16px rgba(15, 23, 42, 0.3);
  transform: translateY(-50%) scale(1.08);
}

.edge-toggle:focus-visible {
  outline: 3px solid #93c5fd;
  outline-offset: -4px;
}

:host([data-open='true']) .edge-toggle {
  right: calc(1px + var(--wotty-scrollbar-width));
  width: 24px;
  height: 24px;
  background: #eff6ff;
  box-shadow: 0 0 0 1px rgba(37, 99, 235, 0.46), 0 4px 12px rgba(15, 23, 42, 0.24);
}

:host([data-open='true']) .edge-toggle img {
  width: 18px;
  height: 18px;
}

:host([data-positioning='true']) .edge-toggle {
  cursor: grabbing;
  transform: translateY(-50%);
  transition: none;
}

.edge-toggle img {
  display: block;
  width: 25px;
  height: 25px;
  object-fit: contain;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .panel, .resize-handle, .resize-handle::after, .edge-toggle { transition: none; }
}
`;

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  main(context) {
    const hostBuild = browser.runtime.getManifest().version;
    if (/Android/i.test(navigator.userAgent)) {
      const existingHost = document.getElementById(HOST_ID);
      if (existingHost?.dataset.build === hostBuild) return;
      const wasOpen = existingHost?.dataset.open === 'true' || document.documentElement.getAttribute('data-wotty-sidebar-restore-open') === 'true';
      existingHost?.remove();
      document.documentElement.removeAttribute('data-wotty-sidebar-restore-open');

      const host = document.createElement('wotty-bookmark-floating-sidebar');
      host.id = HOST_ID;
      host.dataset.build = hostBuild;
      host.dataset.open = 'false';
      host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:block!important;width:100vw!important;height:100vh!important;pointer-events:none!important;';
      const shadow = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = mobileStyles;
      const panel = document.createElement('aside');
      panel.className = 'mobile-panel';
      panel.hidden = true;
      panel.id = 'wotty-bookmark-mobile-panel';
      panel.setAttribute('role', 'complementary');
      panel.setAttribute('aria-label', '书签库');
      panel.setAttribute('aria-hidden', 'true');
      const frame = document.createElement('iframe');
      frame.title = '书签库';
      frame.tabIndex = -1;
      const framePlaceholder = document.createElement('div');
      framePlaceholder.className = 'mobile-frame-placeholder';
      framePlaceholder.setAttribute('role', 'status');
      framePlaceholder.innerHTML = '<span class="mobile-frame-spinner" aria-hidden="true"></span><span class="mobile-frame-message">正在打开书签库…</span><span class="mobile-frame-error">书签库暂时无法打开。<button class="mobile-frame-retry" type="button">重试</button></span>';
      panel.append(frame, framePlaceholder);
      const toggle = document.createElement('button');
      toggle.className = 'mobile-toggle';
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', panel.id);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', '打开书签库；可上下拖动调整位置');
      toggle.title = '打开书签库；可上下拖动调整位置';
      const icon = document.createElement('img');
      icon.alt = '';
      icon.src = browser.runtime.getURL('/logo.webp');
      toggle.append(icon);
      shadow.append(style, panel, toggle);
      document.documentElement.append(host);

      const surfaceReady = restoreSidebarSurface(host);
      let drawer: FloatingDrawer | undefined;
      let drawerPromise: Promise<FloatingDrawer> | undefined;
      const ensureDrawer = () => drawerPromise ??= Promise.all([loadFloatingDrawer(), surfaceReady]).then(([mount]) => {
        if (!host.isConnected) throw new Error('侧栏已关闭');
        drawer = mount({ shadow, panel, mobile: true, onClose: () => setOpen(false), onOpened: () => { if (isOpen && !frameLoadStarted) startFrameLoad(); } });
        return drawer;
      }).catch((error: unknown) => { drawerPromise = undefined; throw error; });
      const prepareDrawer = () => { if (!drawer) void ensureDrawer().catch(() => undefined); };

      let isOpen = false;
      let frameReady = false;
      let frameLoadStarted = false;
      let frameLoadAttempt = 0;
      let frameReadyTimer: number | undefined;
      let preferredPosition = DEFAULT_TOGGLE_POSITION;
      let pointerId: number | undefined;
      let pointerStartY = 0;
      let pointerStartCenterY = 0;
      let positioning = false;
      let suppressClick = false;
      const frameUrl = browser.runtime.getURL('/sidebar-frame.html');
      const frameOrigin = new URL(frameUrl).origin;
      const viewport = window.visualViewport;
      const getViewport = () => ({
        offsetLeft: viewport?.offsetLeft ?? 0,
        offsetTop: viewport?.offsetTop ?? 0,
        width: viewport?.width ?? window.innerWidth,
        height: viewport?.height ?? window.innerHeight,
        scale: viewport?.scale ?? 1,
      });
      const applyGeometry = () => {
        const view = getViewport();
        const entry = getMobileFloatingEntryGeometry(view, preferredPosition);
        const bookmarkPanel = getMobileBookmarkPanelGeometry(view);
        const { left, size, scale } = entry;
        toggle.style.left = `${left}px`;
        toggle.style.top = `${entry.top}px`;
        toggle.style.width = `${size}px`;
        toggle.style.height = `${size}px`;
        toggle.style.setProperty('--wotty-mobile-toggle-border-width', `${1 / scale}px`);
        toggle.style.setProperty('--wotty-mobile-toggle-shadow-y', `${4 / scale}px`);
        toggle.style.setProperty('--wotty-mobile-toggle-shadow-blur', `${12 / scale}px`);
        toggle.style.setProperty('--wotty-mobile-toggle-focus-width', `${2 / scale}px`);
        toggle.style.setProperty('--wotty-mobile-toggle-focus-offset', `${2 / scale}px`);
        host.style.setProperty('--wotty-drawer-left', `${bookmarkPanel.left}px`);
        host.style.setProperty('--wotty-drawer-top', `${bookmarkPanel.top}px`);
        host.style.setProperty('--wotty-drawer-width', `${bookmarkPanel.width}px`);
        host.style.setProperty('--wotty-drawer-height', `${bookmarkPanel.height}px`);
        host.style.setProperty('--wotty-drawer-border', `${1 / scale}px`);
        host.style.setProperty('--wotty-drawer-radius', `${22 / scale}px`);
        host.style.setProperty('--wotty-drawer-exit-offset', `${56 / scale}px`);
        frame.style.width = `${bookmarkPanel.contentWidth}px`;
        frame.style.height = `${bookmarkPanel.contentHeight}px`;
        frame.style.transform = `scale(${bookmarkPanel.contentScale})`;
        frame.style.transformOrigin = 'top left';
        framePlaceholder.style.width = `${bookmarkPanel.contentWidth}px`;
        framePlaceholder.style.height = `${bookmarkPanel.contentHeight}px`;
        framePlaceholder.style.transform = `scale(${bookmarkPanel.contentScale})`;
        framePlaceholder.style.transformOrigin = 'top left';
      };
      applyGeometry();
      void browser.storage.local.get(FLOATING_TOGGLE_POSITION_KEY).then((values) => {
        const saved = values[FLOATING_TOGGLE_POSITION_KEY];
        if (typeof saved === 'number' && Number.isFinite(saved)) preferredPosition = saved;
        applyGeometry();
      }).catch(() => undefined);

      const requestFrameReady = () => {
        if (frameLoadStarted && !frameReady) frame.contentWindow?.postMessage({ type: SIDEBAR_READY_REQUEST_MESSAGE, load: frameLoadAttempt }, '*');
      };
      const notifyFrameVisibility = () => {
        requestFrameReady();
        if (frameReady) frame.contentWindow?.postMessage({ type: SIDEBAR_VISIBILITY_MESSAGE, open: isOpen }, frameOrigin);
      };
      const startFrameLoad = () => {
        if (!drawer) {
          void ensureDrawer().then(() => { if (!frameLoadStarted) startFrameLoad(); }).catch(() => undefined);
          return;
        }
        frameLoadStarted = true;
        frameReady = false;
        window.clearTimeout(frameReadyTimer);
        delete panel.dataset.frameReady;
        delete panel.dataset.frameError;
        frameReadyTimer = window.setTimeout(() => {
          if (!frameReady) panel.dataset.frameError = 'true';
        }, 8_000);
        frame.src = `${frameUrl}?mobile=1&load=${++frameLoadAttempt}`;
      };
      const setOpen = (open: boolean, returnFocus = true) => {
        if (open) delete host.dataset.instantClose;
        isOpen = open;
        host.dataset.open = String(open);
        panel.setAttribute('aria-hidden', String(!open));
        frame.tabIndex = open ? 0 : -1;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', `${open ? '关闭' : '打开'}书签库；可上下拖动调整位置`);
        toggle.title = `${open ? '关闭' : '打开'}书签库；可上下拖动调整位置`;
        applyGeometry();
        if (open) {
          const showDrawer = (next: FloatingDrawer) => {
            next.setOpen(isOpen);
            if (isOpen && !frameLoadStarted) startFrameLoad();
          };
          if (drawer) showDrawer(drawer);
          else void ensureDrawer().then(showDrawer).catch((error: unknown) => {
            if (!host.isConnected) return;
            setOpen(false, false);
            toggle.title = error instanceof Error ? error.message : '抽屉加载失败，请点击重试';
          });
        } else drawer?.setOpen(false);
        notifyFrameVisibility();
        if (!open && returnFocus) toggle.focus({ preventScroll: true });
      };
      const toggleOpen = () => setOpen(!isOpen);
      const onRuntimeMessage = (message: unknown) => {
        if (typeof message !== 'object' || message === null || !('type' in message)) return;
        if (message.type === TOGGLE_FLOATING_SIDEBAR_MESSAGE) toggleOpen();
        if (message.type === SIDEBAR_CLOSE_MESSAGE) {
          host.dataset.instantClose = 'true';
          setOpen(false, false);
          return Promise.resolve({ closed: true });
        }
      };
      const onFrameMessage = (event: MessageEvent<unknown>) => {
        if (event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
        if (typeof event.data !== 'object' || event.data === null || !('type' in event.data)) return;
        if (event.data.type === SIDEBAR_SURFACE_MESSAGE && 'theme' in event.data && isSidebarTheme(event.data.theme)) {
          applySidebarSurface(host, event.data.theme);
          return;
        }
        if (event.data.type === FRAME_API_REQUEST) {
          const request = event.data as { id?: number; operation?: string; args?: unknown[] };
          if (!Number.isSafeInteger(request.id) || !Array.isArray(request.args)) return;
          void browser.runtime.sendMessage(request).then(
            (value) => frame.contentWindow?.postMessage({ type: FRAME_API_RESPONSE, id: request.id, value }, frameOrigin),
            (error: unknown) => frame.contentWindow?.postMessage({ type: FRAME_API_RESPONSE, id: request.id, error: error instanceof Error ? error.message : '扩展请求失败' }, frameOrigin),
          );
          return;
        }
        if (!frameReady && event.data.type === SIDEBAR_READY_MESSAGE && 'load' in event.data && event.data.load === frameLoadAttempt) {
          frameReady = true;
          window.clearTimeout(frameReadyTimer);
          panel.dataset.frameReady = 'true';
          delete panel.dataset.frameError;
          notifyFrameVisibility();
        }
        if (event.data.type === MOBILE_CLOSE_MESSAGE) setOpen(false);
      };

      const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0) return;
        prepareDrawer();
        event.preventDefault();
        pointerId = event.pointerId;
        pointerStartY = event.clientY;
        const view = getViewport();
        const entry = getMobileFloatingEntryGeometry(view, preferredPosition);
        pointerStartCenterY = entry.top + entry.size / 2;
        positioning = false;
        toggle.setPointerCapture(event.pointerId);
      };
      const onPointerMove = (event: PointerEvent) => {
        if (pointerId !== event.pointerId) return;
        if (!positioning && Math.abs(event.clientY - pointerStartY) < 6 / (viewport?.scale ?? 1)) return;
        positioning = true;
        const view = getViewport();
        preferredPosition = Math.min(1, Math.max(0, (pointerStartCenterY + event.clientY - pointerStartY - view.offsetTop) / Math.max(1, view.height)));
        applyGeometry();
      };
      const onPointerEnd = (event: PointerEvent) => {
        if (pointerId !== event.pointerId) return;
        if (toggle.hasPointerCapture(event.pointerId)) toggle.releasePointerCapture(event.pointerId);
        pointerId = undefined;
        if (positioning) {
          void browser.storage.local.set({ [FLOATING_TOGGLE_POSITION_KEY]: preferredPosition }).catch(() => undefined);
          suppressClick = true;
          window.setTimeout(() => { suppressClick = false; }, 0);
        }
        positioning = false;
      };
      const onClick = (event: MouseEvent) => {
        if (suppressClick) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick = false;
          return;
        }
        toggleOpen();
      };
      toggle.addEventListener('pointerdown', onPointerDown);
      toggle.addEventListener('pointermove', onPointerMove);
      toggle.addEventListener('pointerup', onPointerEnd);
      toggle.addEventListener('pointercancel', onPointerEnd);
      toggle.addEventListener('click', onClick);
      toggle.addEventListener('pointerenter', prepareDrawer, { passive: true });
      toggle.addEventListener('focus', prepareDrawer);
      framePlaceholder.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('.mobile-frame-retry')) startFrameLoad();
      });
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && isOpen) setOpen(false);
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('message', onFrameMessage);
      frame.addEventListener('load', requestFrameReady);
      browser.runtime.onMessage.addListener(onRuntimeMessage);
      viewport?.addEventListener('resize', applyGeometry);
      viewport?.addEventListener('scroll', applyGeometry);
      window.addEventListener('resize', applyGeometry);
      if (wasOpen) setOpen(true);
      context.onInvalidated(() => {
        window.clearTimeout(frameReadyTimer);
        toggle.removeEventListener('pointerdown', onPointerDown);
        toggle.removeEventListener('pointermove', onPointerMove);
        toggle.removeEventListener('pointerup', onPointerEnd);
        toggle.removeEventListener('pointercancel', onPointerEnd);
        toggle.removeEventListener('click', onClick);
        toggle.removeEventListener('pointerenter', prepareDrawer);
        toggle.removeEventListener('focus', prepareDrawer);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('message', onFrameMessage);
        frame.removeEventListener('load', requestFrameReady);
        browser.runtime.onMessage.removeListener(onRuntimeMessage);
        viewport?.removeEventListener('resize', applyGeometry);
        viewport?.removeEventListener('scroll', applyGeometry);
        window.removeEventListener('resize', applyGeometry);
        drawer?.destroy();
        host.remove();
      });
      return;
    }
    const existingHost = document.getElementById(HOST_ID);
    if (existingHost?.dataset.build === hostBuild) return;
    const wasOpen = existingHost?.dataset.open === 'true' || document.documentElement.getAttribute('data-wotty-sidebar-restore-open') === 'true';
    document.documentElement.removeAttribute('data-wotty-sidebar-restore-open');
    existingHost?.remove();

    const host = document.createElement('wotty-bookmark-floating-sidebar');
    host.id = HOST_ID;
    host.dataset.build = hostBuild;
    host.dataset.open = 'false';
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:block!important;width:100vw!important;height:100vh!important;margin:0!important;padding:0!important;border:0!important;pointer-events:none!important;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = styles;

    const panel = document.createElement('aside');
    panel.className = 'panel';
    panel.hidden = true;
    panel.id = 'wotty-bookmark-floating-panel';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', '书签侧栏');
    panel.setAttribute('aria-hidden', 'true');

    const frame = document.createElement('iframe');
    frame.title = '书签侧栏';
    frame.tabIndex = -1;

    const framePlaceholder = document.createElement('div');
    framePlaceholder.className = 'frame-placeholder';
    framePlaceholder.setAttribute('role', 'status');
    framePlaceholder.innerHTML = '<span class="frame-placeholder-spinner" aria-hidden="true"></span><span class="frame-placeholder-message">正在加载书签侧栏…</span><span class="frame-placeholder-error">侧栏暂时无法加载。<button class="frame-placeholder-retry" type="button">重新加载</button></span>';
    panel.append(framePlaceholder);

    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'resize-handle';
    resizeHandle.hidden = true;
    resizeHandle.setAttribute('aria-hidden', 'true');
    resizeHandle.setAttribute('aria-label', '调整书签侧栏宽度');
    resizeHandle.setAttribute('aria-orientation', 'vertical');
    resizeHandle.setAttribute('role', 'separator');
    resizeHandle.tabIndex = -1;
    resizeHandle.title = '拖动调整侧栏宽度；双击恢复默认宽度';

    const toggle = document.createElement('button');
    toggle.className = 'edge-toggle';
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', panel.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', '展开书签侧栏；可上下拖动调整位置');
    toggle.title = '展开书签侧栏；可上下拖动调整位置';
    const toggleIcon = document.createElement('img');
    toggleIcon.alt = '';
    toggleIcon.src = browser.runtime.getURL('/logo.webp');
    toggle.append(toggleIcon);

    shadow.append(style, panel, toggle);
    document.documentElement.append(host);

    const surfaceReady = restoreSidebarSurface(host);
    let drawer: FloatingDrawer | undefined;
    let drawerPromise: Promise<FloatingDrawer> | undefined;
    const ensureDrawer = () => drawerPromise ??= Promise.all([loadFloatingDrawer(), surfaceReady]).then(([mount]) => {
      if (!host.isConnected) throw new Error('侧栏已关闭');
      drawer = mount({ shadow, panel, resizeHandle, mobile: false, onClose: () => setOpen(false), onOpened: () => { finishOpening(); } });
      return drawer;
    }).catch((error: unknown) => { drawerPromise = undefined; throw error; });
    const prepareDrawer = () => {
      void ensureDrawer().then(() => {
        // Pointer/focus intent prepares the cached view before the click.
        if (host.isConnected && document.visibilityState === 'visible' && !frameLoadStarted) startFrameLoad(!isOpen);
      }).catch(() => undefined);
    };

    let isOpen = false;
    let frameReady = false;
    let frameLoadStarted = false;
    let frameWasPrewarmed = false;
    let framePointerInside = false;
    let pointerPosition: { x: number; y: number } | undefined;
    let hasOpenedThisPage = false;
    let frameReadyTimer: number | undefined;
    let openingTransitionTimer: number | undefined;
    let openingTransitionPending = false;
    let frameLoadAttempt = 0;
    let lastOpenedAt: number | null = null;
    let prewarmIdleCallback: number | undefined;
    let prewarmFallbackTimer: number | undefined;
    const frameUrl = browser.runtime.getURL('/sidebar-frame.html');
    const frameOrigin = new URL(frameUrl).origin;
    const requestFrameReady = () => {
      if (frameLoadStarted && !frameReady) frame.contentWindow?.postMessage({ type: SIDEBAR_READY_REQUEST_MESSAGE, load: frameLoadAttempt }, '*');
    };
    const notifyFrameVisibility = () => {
      if (!frameReady) {
        requestFrameReady();
        return;
      }
      // Reveal the cached view first; focus and refresh work can wait for the slide.
      if (isOpen && openingTransitionPending) return;
      if (isOpen && shadow.activeElement !== frame) frame.focus({ preventScroll: true });
      frame.contentWindow?.postMessage({ type: SIDEBAR_VISIBILITY_MESSAGE, open: isOpen, sync: !openingTransitionPending }, frameOrigin);
    };
    let autoCloseTimer: number | undefined;
    let preferredSidebarWidth = DEFAULT_SIDEBAR_WIDTH;
    let resizePointerId: number | undefined;
    let resizeStartX = 0;
    let resizeStartWidth = DEFAULT_SIDEBAR_WIDTH;
    let preferredTogglePosition = DEFAULT_TOGGLE_POSITION;
    let togglePointerId: number | undefined;
    let toggleStartClientY = 0;
    let isPositioningToggle = false;
    let suppressToggleClick = false;
    let scrollbarMeasureFrame: number | undefined;
    let scrollbarInset = 0;

    const getSidebarWidthBounds = () => {
      const max = Math.max(1, window.innerWidth - scrollbarInset - SIDEBAR_EDGE_RESERVE);
      return { min: Math.min(MIN_SIDEBAR_WIDTH, max), max };
    };
    const constrainSidebarWidth = (value: number) => {
      const { min, max } = getSidebarWidthBounds();
      return Math.min(max, Math.max(min, Math.round(value)));
    };
    const applySidebarWidth = () => {
      const width = constrainSidebarWidth(preferredSidebarWidth);
      host.style.setProperty('--wotty-sidebar-width', `${width}px`);
      const { min, max } = getSidebarWidthBounds();
      resizeHandle.setAttribute('aria-valuemin', String(min));
      resizeHandle.setAttribute('aria-valuemax', String(max));
      resizeHandle.setAttribute('aria-valuenow', String(width));
    };
    const applyScrollbarInset = () => {
      const root = document.documentElement;
      const layoutScrollbarWidth = Math.max(0, window.innerWidth - root.clientWidth);
      const hasVerticalScrollbar = root.scrollHeight > root.clientHeight;
      const scrollbarWidth = layoutScrollbarWidth || (hasVerticalScrollbar ? OVERLAY_SCROLLBAR_RESERVE : 0);
      if (scrollbarWidth === scrollbarInset) return;
      scrollbarInset = scrollbarWidth;
      host.style.setProperty('--wotty-scrollbar-width', `${scrollbarWidth}px`);
      applySidebarWidth();
    };
    const scheduleScrollbarInset = () => {
      if (scrollbarMeasureFrame !== undefined) return;
      scrollbarMeasureFrame = window.requestAnimationFrame(() => {
        scrollbarMeasureFrame = undefined;
        applyScrollbarInset();
      });
    };
    const saveSidebarWidth = () => {
      void browser.storage.local.set({ [FLOATING_SIDEBAR_WIDTH_KEY]: preferredSidebarWidth }).catch(() => undefined);
    };
    const setSidebarWidth = (width: number, persist = false) => {
      preferredSidebarWidth = constrainSidebarWidth(width);
      applySidebarWidth();
      if (persist) saveSidebarWidth();
    };
    const getTogglePositionBounds = () => {
      const halfHeight = TOGGLE_HEIGHT / 2;
      const minY = Math.min(window.innerHeight / 2, halfHeight + TOGGLE_EDGE_INSET);
      const maxY = Math.max(minY, window.innerHeight - halfHeight - TOGGLE_EDGE_INSET);
      return { min: minY / Math.max(1, window.innerHeight), max: maxY / Math.max(1, window.innerHeight) };
    };
    const constrainTogglePosition = (value: number) => {
      const { min, max } = getTogglePositionBounds();
      return Math.min(max, Math.max(min, value));
    };
    const applyTogglePosition = () => {
      const position = constrainTogglePosition(preferredTogglePosition);
      host.style.setProperty('--wotty-toggle-top', `${position * 100}%`);
    };
    const setTogglePosition = (position: number, persist = false) => {
      preferredTogglePosition = constrainTogglePosition(position);
      applyTogglePosition();
      if (persist) void browser.storage.local.set({ [FLOATING_TOGGLE_POSITION_KEY]: preferredTogglePosition }).catch(() => undefined);
    };

    applySidebarWidth();
    applyScrollbarInset();
    void browser.storage.local.get(FLOATING_SIDEBAR_WIDTH_KEY).then((values) => {
      const savedWidth = values[FLOATING_SIDEBAR_WIDTH_KEY];
      if (typeof savedWidth === 'number' && Number.isFinite(savedWidth)) preferredSidebarWidth = savedWidth;
      applySidebarWidth();
    }).catch(() => undefined);
    void browser.storage.local.get([FLOATING_TOGGLE_POSITION_KEY, SIDEBAR_LAST_OPENED_KEY]).then((values) => {
      const savedPosition = values[FLOATING_TOGGLE_POSITION_KEY];
      if (typeof savedPosition === 'number' && Number.isFinite(savedPosition)) preferredTogglePosition = savedPosition;
      const savedOpenedAt = values[SIDEBAR_LAST_OPENED_KEY];
      if (typeof savedOpenedAt === 'number' && Number.isFinite(savedOpenedAt) && savedOpenedAt > (lastOpenedAt ?? 0)) lastOpenedAt = savedOpenedAt;
      applyTogglePosition();
      scheduleFramePrewarm();
    }).catch(() => applyTogglePosition()).finally(() => {
      window.requestAnimationFrame(() => { host.dataset.toggleReady = 'true'; });
    });

    const autoCloseTargets = [panel, resizeHandle, toggle];
    // The viewport-sized host also covers the page. Cross-origin iframe hover
    // can lag behind the pointer, so combine its messages with surface hover.
    const isSidebarHovered = () => autoCloseTargets.some((element) => {
      if (!pointerPosition) return element.matches(':hover');
      const bounds = element.getBoundingClientRect();
      return pointerPosition.x >= bounds.left && pointerPosition.x < bounds.right
        && pointerPosition.y >= bounds.top && pointerPosition.y < bounds.bottom;
    });
    const shouldKeepSidebarOpen = () => framePointerInside || isSidebarHovered() || resizePointerId !== undefined || togglePointerId !== undefined;
    const resetAutoCloseTimer = () => {
      window.clearTimeout(autoCloseTimer);
      if (!isOpen || !frameReady || shouldKeepSidebarOpen()) return;
      autoCloseTimer = window.setTimeout(() => {
        if (shouldKeepSidebarOpen()) return;
        setOpen(false, document.activeElement === host);
      }, AUTO_CLOSE_DELAY_MS);
    };

    const cancelFramePrewarm = () => {
      if (prewarmIdleCallback !== undefined) window.cancelIdleCallback(prewarmIdleCallback);
      if (prewarmFallbackTimer !== undefined) window.clearTimeout(prewarmFallbackTimer);
      prewarmIdleCallback = undefined;
      prewarmFallbackTimer = undefined;
    };
    const rememberSidebarUse = () => {
      const now = Date.now();
      if (lastOpenedAt !== null && now >= lastOpenedAt && now - lastOpenedAt < RECENT_USE_WRITE_INTERVAL_MS) return;
      lastOpenedAt = now;
      void browser.storage.local.set({ [SIDEBAR_LAST_OPENED_KEY]: now }).catch(() => undefined);
    };
    const cancelOpeningTransition = () => {
      window.clearTimeout(openingTransitionTimer);
      openingTransitionTimer = undefined;
      openingTransitionPending = false;
    };
    const finishOpening = () => {
      if (!openingTransitionPending || !isOpen) return;
      cancelOpeningTransition();
      if (!frameLoadStarted) startFrameLoad();
      notifyFrameVisibility();
    };
    const updateResizeHandle = () => {
      const available = isOpen && frameReady;
      resizeHandle.hidden = !available;
      resizeHandle.setAttribute('aria-hidden', String(!available));
      resizeHandle.tabIndex = available ? 0 : -1;
    };
    const setOpen = (open: boolean, returnFocus = true) => {
      if (open) delete host.dataset.instantClose;
      isOpen = open;
      window.clearTimeout(autoCloseTimer);
      cancelOpeningTransition();
      host.dataset.open = String(open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? '收起书签侧栏；可上下拖动调整位置' : '展开书签侧栏；可上下拖动调整位置');
      toggle.title = open ? '收起书签侧栏；可上下拖动调整位置' : '展开书签侧栏；可上下拖动调整位置';
      panel.setAttribute('aria-hidden', String(!open));
      frame.tabIndex = open ? 0 : -1;
      updateResizeHandle();

      if (open) {
        hasOpenedThisPage = true;
        cancelFramePrewarm();
        rememberSidebarUse();
        openingTransitionPending = true;
        const showDrawer = (next: FloatingDrawer) => {
          next.setOpen(isOpen);
          if (!isOpen) return;
          // Load alongside the slide instead of waiting for the animation to end.
          if (!frameLoadStarted) startFrameLoad();
          if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finishOpening();
          else if (openingTransitionPending) openingTransitionTimer = window.setTimeout(finishOpening, DRAWER_OPEN_DURATION_MS + 50);
        };
        if (drawer) showDrawer(drawer);
        else void ensureDrawer().then(showDrawer).catch((error: unknown) => {
          if (!host.isConnected) return;
          setOpen(false, false);
          toggle.title = error instanceof Error ? error.message : '抽屉加载失败，请点击重试';
        });
        resetAutoCloseTimer();
      } else {
        framePointerInside = false;
        drawer?.setOpen(false);
      }
      notifyFrameVisibility();
      if (!open && returnFocus) toggle.focus({ preventScroll: true });
    };

    const openAndAutoClose = () => {
      setOpen(true);
    };

    const toggleOpen = () => {
      if (isOpen) setOpen(false);
      else openAndAutoClose();
    };
    const onRuntimeMessage = (message: unknown) => {
      if (typeof message !== 'object' || message === null || !('type' in message)) return;
      if (message.type === TOGGLE_FLOATING_SIDEBAR_MESSAGE) toggleOpen();
      if (message.type === SIDEBAR_CLOSE_MESSAGE) {
        host.dataset.instantClose = 'true';
        setOpen(false, false);
        return Promise.resolve({ closed: true });
      }
    };
    const onSidebarActivity = (event: MessageEvent<unknown>) => {
      if (event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
      if (typeof event.data !== 'object' || event.data === null || !('type' in event.data)) return;
      if (event.data.type === SIDEBAR_SURFACE_MESSAGE && 'theme' in event.data && isSidebarTheme(event.data.theme)) {
        applySidebarSurface(host, event.data.theme);
        return;
      }
      if (event.data.type === FRAME_API_REQUEST) {
        const request = event.data as { type: string; id?: number; operation?: string; args?: unknown[] };
        if (!Number.isSafeInteger(request.id) || !Array.isArray(request.args)) return;
        void browser.runtime.sendMessage(request).then(
          (value) => frame.contentWindow?.postMessage({ type: FRAME_API_RESPONSE, id: request.id, value }, '*'),
          (error: unknown) => frame.contentWindow?.postMessage({ type: FRAME_API_RESPONSE, id: request.id, error: error instanceof Error ? error.message : '扩展请求失败' }, '*'),
        );
        return;
      }
      if (event.data.type === SIDEBAR_READY_MESSAGE) {
        if (frameReady || !('load' in event.data) || event.data.load !== frameLoadAttempt) return;
        frameReady = true;
        window.clearTimeout(frameReadyTimer);
        panel.dataset.frameReady = 'true';
        delete panel.dataset.frameError;
        updateResizeHandle();
        resetAutoCloseTimer();
        notifyFrameVisibility();
        return;
      }
      if (event.data.type === MOBILE_CLOSE_MESSAGE) { setOpen(false); return; }
      if (event.data.type === SIDEBAR_ACTIVITY_MESSAGE) {
        if ('pointerInside' in event.data && typeof event.data.pointerInside === 'boolean') framePointerInside = isOpen && event.data.pointerInside;
        resetAutoCloseTimer();
      }
    };
    const startFrameLoad = (prewarm = false) => {
      if (!drawer) {
        void ensureDrawer().then(() => { if (!frameLoadStarted) startFrameLoad(prewarm); }).catch(() => undefined);
        return;
      }
      frameLoadStarted = true;
      frameWasPrewarmed = prewarm;
      frameReady = false;
      updateResizeHandle();
      framePointerInside = false;
      window.clearTimeout(autoCloseTimer);
      delete panel.dataset.frameReady;
      delete panel.dataset.frameError;
      window.clearTimeout(frameReadyTimer);
      frameReadyTimer = window.setTimeout(() => {
        if (!frameReady) {
          panel.dataset.frameError = 'true';
        }
      }, 8_000);
      if (!frame.isConnected) panel.insertBefore(frame, framePlaceholder);
      frame.src = `${frameUrl}?load=${++frameLoadAttempt}${prewarm ? '&prewarm=1' : ''}`;
    };
    const scheduleFramePrewarm = () => {
      if (!host.isConnected) return;
      if (!shouldPrewarmSidebar(lastOpenedAt, document.visibilityState, frameLoadStarted, isOpen)) return;
      if (prewarmIdleCallback !== undefined || prewarmFallbackTimer !== undefined) return;
      const prewarmIfStillUseful = () => {
        if (shouldPrewarmSidebar(lastOpenedAt, document.visibilityState, frameLoadStarted, isOpen)) startFrameLoad(true);
      };
      if (typeof window.requestIdleCallback === 'function') {
        prewarmIdleCallback = window.requestIdleCallback(() => {
          prewarmIdleCallback = undefined;
          prewarmIfStillUseful();
        });
      } else {
        prewarmFallbackTimer = window.setTimeout(() => {
          prewarmFallbackTimer = undefined;
          prewarmIfStillUseful();
        }, 1_200);
      }
    };
    const onDocumentVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        // This tab may have been injected before the sidebar was used elsewhere.
        // Read only the small usage marker when returning to it; subscribing to
        // all storage changes would copy large library snapshots into every tab.
        void browser.storage.local.get(SIDEBAR_LAST_OPENED_KEY).then((values) => {
          const savedOpenedAt = values[SIDEBAR_LAST_OPENED_KEY];
          if (typeof savedOpenedAt === 'number' && Number.isFinite(savedOpenedAt) && savedOpenedAt > (lastOpenedAt ?? 0)) lastOpenedAt = savedOpenedAt;
          scheduleFramePrewarm();
        }).catch(() => scheduleFramePrewarm());
      } else {
        cancelFramePrewarm();
        if (shouldDiscardUnusedPrewarm(frameWasPrewarmed, hasOpenedThisPage, document.visibilityState)) {
          window.clearTimeout(frameReadyTimer);
          frameReadyTimer = undefined;
          frame.remove();
          frame.removeAttribute('src');
          frameLoadStarted = false;
          frameReady = false;
          frameWasPrewarmed = false;
          delete panel.dataset.frameReady;
          delete panel.dataset.frameError;
        }
      }
    };
    framePlaceholder.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('.frame-placeholder-retry')) startFrameLoad();
    });
    const onPageActivity = () => resetAutoCloseTimer();
    const onDocumentPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      // Pointer events inside an iframe do not bubble into this document.
      // A parent-page movement also recovers a missed iframe leave message.
      const wasInside = isOpen && (framePointerInside || isSidebarHovered());
      pointerPosition = { x: event.clientX, y: event.clientY };
      framePointerInside = false;
      if (isOpen && wasInside !== isSidebarHovered()) resetAutoCloseTimer();
    };
    const onDocumentPointerLeave = () => {
      pointerPosition = undefined;
      framePointerInside = false;
      resetAutoCloseTimer();
    };
    const onResizeStart = (event: PointerEvent) => {
      if (!isOpen || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      resizePointerId = event.pointerId;
      resizeStartX = event.clientX;
      resizeStartWidth = constrainSidebarWidth(preferredSidebarWidth);
      resizeHandle.setPointerCapture(event.pointerId);
      host.dataset.resizing = 'true';
    };
    const onResizeMove = (event: PointerEvent) => {
      if (resizePointerId !== event.pointerId) return;
      event.stopPropagation();
      setSidebarWidth(resizeStartWidth + resizeStartX - event.clientX);
    };
    const onResizeEnd = (event: PointerEvent) => {
      if (resizePointerId !== event.pointerId) return;
      event.stopPropagation();
      if (resizeHandle.hasPointerCapture(event.pointerId)) resizeHandle.releasePointerCapture(event.pointerId);
      resizePointerId = undefined;
      delete host.dataset.resizing;
      saveSidebarWidth();
      resetAutoCloseTimer();
    };
    const onResizeKeyDown = (event: KeyboardEvent) => {
      const { min, max } = getSidebarWidthBounds();
      let nextWidth: number | undefined;
      if (event.key === 'ArrowLeft') nextWidth = preferredSidebarWidth + 20;
      if (event.key === 'ArrowRight') nextWidth = preferredSidebarWidth - 20;
      if (event.key === 'Home') nextWidth = min;
      if (event.key === 'End') nextWidth = max;
      if (nextWidth === undefined) return;
      event.preventDefault();
      setSidebarWidth(nextWidth, true);
    };
    const onResizeDoubleClick = () => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH, true);
    const onTogglePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      prepareDrawer();
      event.preventDefault();
      togglePointerId = event.pointerId;
      toggleStartClientY = event.clientY;
      isPositioningToggle = false;
      toggle.setPointerCapture(event.pointerId);
    };
    const onTogglePointerMove = (event: PointerEvent) => {
      if (togglePointerId !== event.pointerId) return;
      if (!isPositioningToggle && Math.abs(event.clientY - toggleStartClientY) < TOGGLE_DRAG_THRESHOLD) return;
      isPositioningToggle = true;
      host.dataset.positioning = 'true';
      setTogglePosition(event.clientY / Math.max(1, window.innerHeight));
    };
    const onTogglePointerEnd = (event: PointerEvent) => {
      if (togglePointerId !== event.pointerId) return;
      if (toggle.hasPointerCapture(event.pointerId)) toggle.releasePointerCapture(event.pointerId);
      togglePointerId = undefined;
      if (isPositioningToggle) {
        setTogglePosition(preferredTogglePosition, true);
        suppressToggleClick = true;
        window.setTimeout(() => { suppressToggleClick = false; }, 0);
      }
      isPositioningToggle = false;
      delete host.dataset.positioning;
      resetAutoCloseTimer();
    };
    const onToggleClick = (event: MouseEvent) => {
      if (suppressToggleClick) {
        event.preventDefault();
        event.stopPropagation();
        suppressToggleClick = false;
        return;
      }
      toggleOpen();
    };
    const onViewportResize = () => {
      applySidebarWidth();
      applyTogglePosition();
      applyScrollbarInset();
    };
    const scrollbarResizeObserver = typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(scheduleScrollbarInset);
    scrollbarResizeObserver?.observe(document.documentElement);
    if (document.body) scrollbarResizeObserver?.observe(document.body);
    const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'change', 'scroll'] as const;
    activityEvents.forEach((type) => host.addEventListener(type, onPageActivity, { capture: true, passive: true }));
    autoCloseTargets.forEach((element) => {
      element.addEventListener('pointerenter', resetAutoCloseTimer);
      element.addEventListener('pointerleave', resetAutoCloseTimer);
    });
    toggle.addEventListener('pointerdown', onTogglePointerDown);
    toggle.addEventListener('pointermove', onTogglePointerMove);
    toggle.addEventListener('pointerup', onTogglePointerEnd);
    toggle.addEventListener('pointercancel', onTogglePointerEnd);
    toggle.addEventListener('click', onToggleClick);
    toggle.addEventListener('pointerenter', prepareDrawer, { passive: true });
    toggle.addEventListener('focus', prepareDrawer);
    frame.addEventListener('load', requestFrameReady);
    resizeHandle.addEventListener('pointerdown', onResizeStart);
    resizeHandle.addEventListener('pointermove', onResizeMove);
    resizeHandle.addEventListener('pointerup', onResizeEnd);
    resizeHandle.addEventListener('pointercancel', onResizeEnd);
    resizeHandle.addEventListener('keydown', onResizeKeyDown);
    resizeHandle.addEventListener('dblclick', onResizeDoubleClick);
    browser.runtime.onMessage.addListener(onRuntimeMessage);
    window.addEventListener('message', onSidebarActivity);
    document.addEventListener('pointermove', onDocumentPointerMove, { capture: true, passive: true });
    document.documentElement.addEventListener('pointerleave', onDocumentPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onDocumentVisibilityChange);
    if (wasOpen) openAndAutoClose();
    window.addEventListener('resize', onViewportResize);
    context.onInvalidated(() => {
      window.clearTimeout(autoCloseTimer);
      window.clearTimeout(frameReadyTimer);
      cancelOpeningTransition();
      cancelFramePrewarm();
      activityEvents.forEach((type) => host.removeEventListener(type, onPageActivity, true));
      autoCloseTargets.forEach((element) => {
        element.removeEventListener('pointerenter', resetAutoCloseTimer);
        element.removeEventListener('pointerleave', resetAutoCloseTimer);
      });
      toggle.removeEventListener('pointerdown', onTogglePointerDown);
      toggle.removeEventListener('pointermove', onTogglePointerMove);
      toggle.removeEventListener('pointerup', onTogglePointerEnd);
      toggle.removeEventListener('pointercancel', onTogglePointerEnd);
      toggle.removeEventListener('click', onToggleClick);
      toggle.removeEventListener('pointerenter', prepareDrawer);
      toggle.removeEventListener('focus', prepareDrawer);
      frame.removeEventListener('load', requestFrameReady);
      resizeHandle.removeEventListener('pointerdown', onResizeStart);
      resizeHandle.removeEventListener('pointermove', onResizeMove);
      resizeHandle.removeEventListener('pointerup', onResizeEnd);
      resizeHandle.removeEventListener('pointercancel', onResizeEnd);
      resizeHandle.removeEventListener('keydown', onResizeKeyDown);
      resizeHandle.removeEventListener('dblclick', onResizeDoubleClick);
      window.removeEventListener('message', onSidebarActivity);
      document.removeEventListener('pointermove', onDocumentPointerMove, true);
      document.documentElement.removeEventListener('pointerleave', onDocumentPointerLeave);
      document.removeEventListener('visibilitychange', onDocumentVisibilityChange);
      window.removeEventListener('resize', onViewportResize);
      scrollbarResizeObserver?.disconnect();
      if (scrollbarMeasureFrame !== undefined) window.cancelAnimationFrame(scrollbarMeasureFrame);
      browser.runtime.onMessage.removeListener(onRuntimeMessage);
      drawer?.destroy();
      host.remove();
    });
  },
});
