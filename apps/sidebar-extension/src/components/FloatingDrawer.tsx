import { Drawer } from '@animate-ui/react/primitives/base-ui/drawer';
import { useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { DRAWER_CLOSE_DURATION_MS, DRAWER_OPEN_DURATION_MS, type FloatingDrawer, type FloatingDrawerOptions } from '../lib/floating-drawer';

// Exit includes the 8px viewport gap and 48px shadow clearance, plus any scrollbar.
const styles = `
.drawer-portal { font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
.drawer-backdrop { position: absolute; inset: 0; z-index: 1; background: rgb(15 23 42 / .14); pointer-events: auto; }
.drawer-viewport { position: absolute; inset: 0; z-index: 2; overflow: clip; pointer-events: none; }
.drawer-popup {
  --closed-transform: translate3d(calc(100% + 56px + var(--wotty-scrollbar-width, 0px)), 0, 0);
  position: absolute;
  top: 8px;
  right: calc(8px + var(--wotty-scrollbar-width, 0px));
  width: var(--wotty-sidebar-width, 390px);
  height: calc(100% - 16px);
  overflow: visible;
  border: 1px solid var(--wotty-sidebar-line, #e2e8f0);
  border-radius: 22px;
  background: var(--wotty-sidebar-canvas, #f8fafc);
  color-scheme: var(--wotty-sidebar-color-scheme, light);
  box-shadow: -8px 8px 32px rgb(15 23 42 / .2);
  pointer-events: auto;
  outline: none;
  isolation: isolate;
  transition-property: transform;
}
.drawer-popup[data-mobile='true'] {
  --closed-transform: translate3d(calc(100% + var(--wotty-drawer-exit-offset, 56px)), 0, 0);
  left: var(--wotty-drawer-left);
  top: var(--wotty-drawer-top);
  right: auto;
  width: var(--wotty-drawer-width);
  height: var(--wotty-drawer-height);
  border-width: var(--wotty-drawer-border, 1px);
  border-radius: var(--wotty-drawer-radius, 22px);
}
.drawer-body { width: 100%; height: 100%; overflow: hidden; border-radius: inherit; }
.drawer-resize-slot { display: contents; }
.drawer-popup[data-ending-style][data-swipe-dismiss] { transition-duration: ${DRAWER_CLOSE_DURATION_MS}ms; }
.drawer-grip { position: absolute; z-index: 3; top: 0; left: calc(50% - 28px); width: 56px; height: 16px; cursor: grab; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.drawer-grip::after { position: absolute; top: 4px; left: 14px; width: 28px; height: 3px; border-radius: 3px; background: #94a3b8; opacity: .65; content: ''; }
.drawer-popup[data-swiping] .drawer-grip { cursor: grabbing; }
.drawer-label { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
:host([data-open='false'][data-instant-close='true']) .drawer-popup,
:host([data-open='false'][data-instant-close='true']) .drawer-backdrop { visibility: hidden !important; pointer-events: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) {
  .drawer-popup, .drawer-backdrop { transition: none !important; }
}
`;

function FloatingDrawerView({ open, options }: { open: boolean; options: FloatingDrawerOptions }) {
  const attachPanel = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    if (options.panel.parentNode !== node) node.append(options.panel);
    // The lazy-loading panel must stay hidden until the drawer contains it.
    options.panel.hidden = false;
  }, [options.panel]);
  const attachResizeHandle = useCallback((node: HTMLDivElement | null) => {
    if (node && options.resizeHandle && options.resizeHandle.parentNode !== node) node.append(options.resizeHandle);
  }, [options.resizeHandle]);

  return <Drawer.Root open={open} modal={false} disablePointerDismissal swipeDirection="right"
    onOpenChange={(next) => { if (!next) options.onClose(); }}
    onOpenChangeComplete={(next) => { if (next) options.onOpened(); }}>
    <Drawer.Portal container={options.shadow} keepMounted className="drawer-portal">
      <Drawer.Backdrop className="drawer-backdrop" onClick={options.onClose} transition={{ duration: DRAWER_OPEN_DURATION_MS / 1000 }} exitTransition={{ duration: DRAWER_CLOSE_DURATION_MS / 1000 }} />
      <Drawer.Viewport className="drawer-viewport">
        <Drawer.Popup className="drawer-popup" data-mobile={options.mobile} initialFocus={false} finalFocus={false}
          transition={{ duration: DRAWER_OPEN_DURATION_MS / 1000, ease: [.22, 1, .36, 1] }} exitTransition={{ duration: DRAWER_CLOSE_DURATION_MS / 1000, ease: [.22, 1, .36, 1] }}>
          <Drawer.Title className="drawer-label">书签侧栏</Drawer.Title>
          <div className="drawer-grip" title="向右拖动收起书签侧栏" aria-hidden="true" />
          <div className="drawer-body" ref={attachPanel} />
          {options.resizeHandle && <div className="drawer-resize-slot" ref={attachResizeHandle} />}
        </Drawer.Popup>
      </Drawer.Viewport>
    </Drawer.Portal>
  </Drawer.Root>;
}

/** Keep the existing iframe in one mounted popup, including while closed. */
export function mountFloatingDrawer(options: FloatingDrawerOptions): FloatingDrawer {
  const mount = document.createElement('div');
  const style = document.createElement('style');
  style.textContent = styles;
  options.shadow.append(style, mount);
  const root = createRoot(mount);
  let currentOpen = false;
  flushSync(() => root.render(<FloatingDrawerView open={false} options={options} />));
  return {
    setOpen: (open) => {
      if (currentOpen === open) return;
      currentOpen = open;
      // Commit the interaction before iframe work or focus can delay React's task.
      flushSync(() => root.render(<FloatingDrawerView open={open} options={options} />));
    },
    destroy: () => { root.unmount(); mount.remove(); style.remove(); },
  };
}
