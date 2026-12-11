import { browser } from 'wxt/browser';

export const DRAWER_LOAD_MESSAGE = 'wotty-bookmark:load-floating-drawer';
export const DRAWER_FACTORY_KEY = '__wotty_bookmark_drawer_v1__';
export const DRAWER_OPEN_DURATION_MS = 120;
export const DRAWER_CLOSE_DURATION_MS = 90;

export interface FloatingDrawerOptions {
  shadow: ShadowRoot;
  panel: HTMLElement;
  resizeHandle?: HTMLElement;
  mobile: boolean;
  onClose: () => void;
  onOpened: () => void;
}

export interface FloatingDrawer {
  setOpen: (open: boolean) => void;
  destroy: () => void;
}

export type FloatingDrawerFactory = (options: FloatingDrawerOptions) => FloatingDrawer;
export type DrawerRuntime = typeof globalThis & { [DRAWER_FACTORY_KEY]?: FloatingDrawerFactory };

/** Load the React drawer only in tabs where the sidebar is used. */
export async function loadFloatingDrawer(): Promise<FloatingDrawerFactory> {
  const runtime = globalThis as DrawerRuntime;
  if (!runtime[DRAWER_FACTORY_KEY]) await browser.runtime.sendMessage({ type: DRAWER_LOAD_MESSAGE });
  const factory = runtime[DRAWER_FACTORY_KEY];
  if (!factory) throw new Error('抽屉暂时无法加载，请点击重试');
  return factory;
}
