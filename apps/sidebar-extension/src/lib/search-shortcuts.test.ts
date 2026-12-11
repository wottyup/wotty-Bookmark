import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SEARCH_SHORTCUTS, formatSearchShortcut, getSearchShortcutError, getSearchShortcutIndex, loadSearchShortcuts, normalizeSearchShortcuts, saveSearchShortcuts, searchShortcutAriaLabel } from './search-shortcuts';

const storage = new Map<string, unknown>();
vi.mock('./extension-api', () => ({ browser: { storage: { local: {
  get: vi.fn(async (key: string) => ({ [key]: storage.get(key) })),
  set: vi.fn(async (values: Record<string, unknown>) => {
    Object.entries(values).forEach(([key, value]) => storage.set(key, value));
  }),
} } } }));

const event = (overrides: Partial<Parameters<typeof getSearchShortcutIndex>[0]> = {}) => ({
  key: '!', code: 'Digit1', ctrlKey: false, altKey: true, shiftKey: true, metaKey: false,
  isComposing: false, keyCode: 49, getModifierState: () => false, ...overrides,
});

const ctrlShift = { ctrl: true, alt: false, shift: true, meta: false };
const numpadNavigationKeys = [
  ['1', 'End'], ['2', 'ArrowDown'], ['3', 'PageDown'], ['4', 'ArrowLeft'], ['5', 'Clear'],
  ['6', 'ArrowRight'], ['7', 'Home'], ['8', 'ArrowUp'], ['9', 'PageUp'],
] as const;
const windowsNumpadEvent = (digit: string, key: string, numLock: boolean) => event({
  code: `Numpad${digit}`, key, ctrlKey: true, altKey: false, shiftKey: false,
  getModifierState: (modifier) => modifier === 'NumLock' && numLock,
});

describe('numbered search shortcuts', () => {
  afterEach(() => { storage.clear(); vi.clearAllMocks(); });

  const enter = (overrides: Partial<Parameters<typeof getSearchShortcutIndex>[0]> = {}) => event({ key: 'Enter', code: 'Enter', altKey: false, shiftKey: false, keyCode: 13, ...overrides });

  it('opens the first result with ordinary Enter independently of numbered shortcut settings', () => {
    for (const preferences of [DEFAULT_SEARCH_SHORTCUTS, ctrlShift, null]) {
      for (const code of ['Enter', 'NumpadEnter', '']) expect(getSearchShortcutIndex(enter({ code }), preferences)).toBe(0);
    }
  });

  it('leaves modified Enter and input method confirmation alone', () => {
    for (const overrides of [
      { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { metaKey: true },
      { isComposing: true }, { keyCode: 229 }, { getModifierState: (key: string) => key === 'AltGraph' },
    ]) expect(getSearchShortcutIndex(enter(overrides), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
  });

  it('does not use numbered shortcuts before their settings are ready', () => {
    expect(getSearchShortcutIndex(event(), null)).toBeNull();
  });

  it('maps physical digit keys even when Shift changes their characters', () => {
    expect(getSearchShortcutIndex(event(), DEFAULT_SEARCH_SHORTCUTS)).toBe(0);
    expect(getSearchShortcutIndex(event({ key: '(', code: 'Digit9' }), DEFAULT_SEARCH_SHORTCUTS)).toBe(8);
    expect(getSearchShortcutIndex(event({ key: 'End', code: 'Numpad1' }), DEFAULT_SEARCH_SHORTCUTS)).toBe(0);
    expect(getSearchShortcutIndex(event({ key: '9', code: 'Numpad9' }), DEFAULT_SEARCH_SHORTCUTS)).toBe(8);
  });

  it('requires every modifier to match and leaves ordinary numeric input alone', () => {
    expect(getSearchShortcutIndex(event({ altKey: false, shiftKey: false, key: '1' }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutIndex(event({ ctrlKey: true }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutIndex(event({ shiftKey: false }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    const custom = { ctrl: true, alt: true, shift: false, meta: false };
    expect(getSearchShortcutIndex(event({ ctrlKey: true, shiftKey: false, code: 'Digit3' }), custom)).toBe(2);
  });

  it.each(numpadNavigationKeys)('recognizes Ctrl + Shift + Numpad%s when Windows suppresses the Shift flag', (digit, navigationKey) => {
    expect(getSearchShortcutIndex(windowsNumpadEvent(digit, navigationKey, true), ctrlShift, 'Win32')).toBe(Number(digit) - 1);
    expect(getSearchShortcutIndex(windowsNumpadEvent(digit, digit, false), ctrlShift, 'Win32')).toBe(Number(digit) - 1);
  });

  it('does not treat ordinary Windows numpad input as holding Shift', () => {
    for (const [digit, navigationKey] of numpadNavigationKeys) {
      expect(getSearchShortcutIndex(windowsNumpadEvent(digit, digit, true), ctrlShift, 'Win32')).toBeNull();
      expect(getSearchShortcutIndex(windowsNumpadEvent(digit, navigationKey, false), ctrlShift, 'Win32')).toBeNull();
    }
  });

  it('does not apply Windows Shift recovery to other platforms or top-row keys', () => {
    for (const platform of ['MacIntel', 'Linux x86_64', '']) {
      expect(getSearchShortcutIndex(windowsNumpadEvent('1', 'End', true), ctrlShift, platform)).toBeNull();
      expect(getSearchShortcutIndex(windowsNumpadEvent('1', '1', false), ctrlShift, platform)).toBeNull();
    }
    expect(getSearchShortcutIndex({ ...windowsNumpadEvent('1', '1', false), code: 'Digit1' }, ctrlShift, 'Win32')).toBeNull();
    expect(getSearchShortcutIndex(windowsNumpadEvent('1', 'ArrowDown', true), ctrlShift, 'Win32')).toBeNull();
  });

  it('preserves exact modifier and composition checks when recovering Windows Shift', () => {
    const inverted = windowsNumpadEvent('1', 'End', true);
    expect(getSearchShortcutIndex({ ...inverted, altKey: true }, ctrlShift, 'Win32')).toBeNull();
    expect(getSearchShortcutIndex({ ...inverted, ctrlKey: false }, ctrlShift, 'Win32')).toBeNull();
    expect(getSearchShortcutIndex({ ...inverted, metaKey: true }, ctrlShift, 'Win32')).toBeNull();
    expect(getSearchShortcutIndex({ ...inverted, isComposing: true }, ctrlShift, 'Win32')).toBeNull();
    expect(getSearchShortcutIndex({ ...inverted, keyCode: 229 }, ctrlShift, 'Win32')).toBeNull();
    expect(getSearchShortcutIndex({ ...inverted, altKey: true }, { ctrl: true, alt: true, shift: false, meta: false }, 'Win32')).toBeNull();
  });

  it('ignores IME composition, legacy composition events, and AltGraph typing', () => {
    expect(getSearchShortcutIndex(event({ isComposing: true }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutIndex(event({ keyCode: 229 }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutIndex(event({ getModifierState: (key) => key === 'AltGraph' }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
  });

  it('ignores zero, non-digit keys, and supports events without physical key codes', () => {
    expect(getSearchShortcutIndex(event({ key: ')', code: 'Digit0' }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutIndex(event({ key: '1', code: 'KeyQ' }), DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutIndex(event({ key: '2', code: '' }), DEFAULT_SEARCH_SHORTCUTS)).toBe(1);
  });

  it('rejects plain typing and browser tab switching combinations', () => {
    expect(getSearchShortcutError({ ctrl: false, alt: false, shift: false, meta: false })).toBeTruthy();
    expect(getSearchShortcutError({ ctrl: false, alt: false, shift: true, meta: false })).toBeTruthy();
    expect(getSearchShortcutError({ ctrl: true, alt: false, shift: false, meta: false })).toBeTruthy();
    expect(getSearchShortcutError({ ctrl: false, alt: false, shift: false, meta: true })).toBeTruthy();
    expect(getSearchShortcutError(DEFAULT_SEARCH_SHORTCUTS)).toBeNull();
    expect(getSearchShortcutError({ ctrl: false, alt: false, shift: true, meta: true })).toBeNull();
  });

  it('falls back safely when persisted settings are absent, malformed, or invalid', () => {
    for (const value of [undefined, null, {}, { ...DEFAULT_SEARCH_SHORTCUTS, alt: 'true' }, { ctrl: false, alt: false, shift: false, meta: false }]) {
      expect(normalizeSearchShortcuts(value)).toEqual(DEFAULT_SEARCH_SHORTCUTS);
    }
    expect(normalizeSearchShortcuts(undefined)).not.toBe(DEFAULT_SEARCH_SHORTCUTS);
  });

  it('persists custom modifiers and does not write invalid combinations', async () => {
    await expect(loadSearchShortcuts()).resolves.toEqual(DEFAULT_SEARCH_SHORTCUTS);
    const custom = { ctrl: true, alt: true, shift: false, meta: false };
    await saveSearchShortcuts(custom);
    await expect(loadSearchShortcuts()).resolves.toEqual(custom);
    await expect(saveSearchShortcuts({ ctrl: false, alt: false, shift: false, meta: false })).rejects.toThrow();
    await expect(loadSearchShortcuts()).resolves.toEqual(custom);
  });

  it('keeps visible hints and accessible shortcut names consistent', () => {
    expect(formatSearchShortcut(DEFAULT_SEARCH_SHORTCUTS)).toBe('Alt + Shift + 1–9');
    expect(formatSearchShortcut(DEFAULT_SEARCH_SHORTCUTS, '3')).toBe('Alt + Shift + 3');
    expect(searchShortcutAriaLabel({ ctrl: true, alt: false, shift: true, meta: false }, 2)).toBe('Control+Shift+2');
  });
});
