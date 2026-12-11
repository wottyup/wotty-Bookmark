// Keep this module free of extension APIs and image processing: the lightweight
// content script needs only the small theme setting, never the background image.
export const SIDEBAR_THEME_PREFERENCES_KEY = 'bookmark-vault.sidebar-theme.v1';
export const SIDEBAR_SURFACE_MESSAGE = 'wotty-bookmark:sidebar-surface';

const surfaces = {
  light: { canvas: '#f8fafc', paper: '#ffffff', muted: '#475569', line: '#e2e8f0', colorScheme: 'light' },
  dark: { canvas: '#171717', paper: '#212121', muted: '#989898', line: '#2e2e2e', colorScheme: 'dark' },
  warm: { canvas: '#f3ebdf', paper: '#fcf7ef', muted: '#756858', line: '#e8ddcf', colorScheme: 'light' },
  custom: { canvas: '#a7b0b9', paper: '#e2e6ea', muted: '#334155', line: '#8995a2', colorScheme: 'light' },
} as const;

export function isSidebarTheme(value: unknown): value is keyof typeof surfaces {
  return value === 'light' || value === 'dark' || value === 'warm' || value === 'custom';
}

export function applySidebarSurface(target: HTMLElement, theme: unknown) {
  const surface = surfaces[isSidebarTheme(theme) ? theme : 'light'];
  target.style.setProperty('--wotty-sidebar-canvas', surface.canvas);
  target.style.setProperty('--wotty-sidebar-paper', surface.paper);
  target.style.setProperty('--wotty-sidebar-button-background', theme === 'dark' ? '#2c2c2e' : surface.paper);
  target.style.setProperty('--wotty-sidebar-muted', surface.muted);
  target.style.setProperty('--wotty-sidebar-line', surface.line);
  target.style.setProperty('--wotty-sidebar-color-scheme', surface.colorScheme);
  target.style.setProperty('--wotty-sidebar-accent', theme === 'dark' ? '#fafafa' : '#2563eb');
  target.style.setProperty('--wotty-sidebar-accent-soft', theme === 'dark' ? surface.line : '#bfdbfe');
  return surface;
}
