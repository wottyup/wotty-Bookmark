import { browser } from './extension-api';

export type SearchShortcuts = { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean };
type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'isComposing' | 'keyCode' | 'getModifierState'>;

const SEARCH_SHORTCUTS_KEY = 'bookmark-vault.search-shortcuts.v1';
export const DEFAULT_SEARCH_SHORTCUTS: SearchShortcuts = { ctrl: false, alt: true, shift: true, meta: false };
const NUMPAD_NAVIGATION_KEYS: Readonly<Record<string, string>> = {
  '1': 'End', '2': 'ArrowDown', '3': 'PageDown', '4': 'ArrowLeft', '5': 'Clear',
  '6': 'ArrowRight', '7': 'Home', '8': 'ArrowUp', '9': 'PageUp',
};

export function getSearchShortcutError(value: SearchShortcuts): string | null {
  if (!value.ctrl && !value.alt && !value.meta) return '请至少选择 Ctrl、Alt 或 ⌘ / Win 中的一个';
  if (!value.alt && !value.shift && value.ctrl !== value.meta) return '该组合通常用于切换浏览器标签页，请再选择 Alt 或 Shift';
  return null;
}

export function normalizeSearchShortcuts(value: unknown): SearchShortcuts {
  if (!value || typeof value !== 'object') return { ...DEFAULT_SEARCH_SHORTCUTS };
  const stored = value as Partial<SearchShortcuts>;
  if (typeof stored.ctrl !== 'boolean' || typeof stored.alt !== 'boolean' || typeof stored.shift !== 'boolean' || typeof stored.meta !== 'boolean') return { ...DEFAULT_SEARCH_SHORTCUTS };
  const preferences = { ctrl: stored.ctrl, alt: stored.alt, shift: stored.shift, meta: stored.meta };
  return getSearchShortcutError(preferences) ? { ...DEFAULT_SEARCH_SHORTCUTS } : preferences;
}

export function formatSearchShortcut(value: SearchShortcuts, digit = '1–9'): string {
  return [value.ctrl && 'Ctrl', value.alt && 'Alt', value.shift && 'Shift', value.meta && 'Meta', digit].filter(Boolean).join(' + ');
}

export function searchShortcutAriaLabel(value: SearchShortcuts, digit: number): string {
  return [value.ctrl && 'Control', value.alt && 'Alt', value.shift && 'Shift', value.meta && 'Meta', String(digit)].filter(Boolean).join('+');
}

export function getSearchShortcutIndex(event: ShortcutEvent, preferences: SearchShortcuts | null, platform = typeof navigator === 'undefined' ? '' : navigator.platform): number | null {
  if (event.isComposing || event.keyCode === 229 || event.getModifierState?.('AltGraph')) return null;
  if (event.key === 'Enter') return event.ctrlKey || event.altKey || event.shiftKey || event.metaKey ? null : 0;
  if (!preferences) return null;
  const numpadDigit = /^Numpad([1-9])$/.exec(event.code)?.[1];
  let effectiveShift = event.shiftKey;
  if (!effectiveShift && numpadDigit && /^Win/i.test(platform) && typeof event.getModifierState === 'function') {
    // Windows can temporarily release Shift while reversing Num Lock behavior.
    // Only recover it when this physical numpad key reports the inverted meaning.
    effectiveShift = event.getModifierState('NumLock')
      ? event.key === NUMPAD_NAVIGATION_KEYS[numpadDigit]
      : event.key === numpadDigit;
  }
  if (event.ctrlKey !== preferences.ctrl || event.altKey !== preferences.alt || effectiveShift !== preferences.shift || event.metaKey !== preferences.meta) return null;
  // Shift changes characters such as 1 to !; physical digit codes retain the result number.
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
    ?? (!event.code && /^[1-9]$/.test(event.key) ? event.key : undefined);
  return digit ? Number(digit) - 1 : null;
}

export async function loadSearchShortcuts(): Promise<SearchShortcuts> {
  const values = await browser.storage.local.get(SEARCH_SHORTCUTS_KEY);
  return normalizeSearchShortcuts(values[SEARCH_SHORTCUTS_KEY]);
}

export async function saveSearchShortcuts(preferences: SearchShortcuts): Promise<void> {
  const error = getSearchShortcutError(preferences);
  if (error) throw new Error(error);
  await browser.storage.local.set({ [SEARCH_SHORTCUTS_KEY]: normalizeSearchShortcuts(preferences) });
}
