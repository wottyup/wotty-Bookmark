import { afterEach, expect, it, vi } from 'vitest';
import { loadFolderPickerHeight, normalizeFolderPickerHeight, saveFolderPickerHeight } from './folder-picker-preferences';

const storage = new Map<string, unknown>();
vi.mock('./extension-api', () => ({ browser: { storage: { local: {
  get: vi.fn(async (key: string) => ({ [key]: storage.get(key) })),
  set: vi.fn(async (values: Record<string, unknown>) => { Object.entries(values).forEach(([key, value]) => storage.set(key, value)); }),
  remove: vi.fn(async (key: string) => { storage.delete(key); }),
} } } }));
afterEach(() => { storage.clear(); vi.clearAllMocks(); });

it('uses automatic sizing for absent or malformed preferences and bounds valid heights', () => {
  for (const value of [undefined, null, '400', {}, NaN, Infinity]) expect(normalizeFolderPickerHeight(value)).toBeNull();
  expect(normalizeFolderPickerHeight(359.7)).toBe(360);
  expect(normalizeFolderPickerHeight(-1)).toBe(120);
  expect(normalizeFolderPickerHeight(10000)).toBe(1600);
});

it('restores the saved device height and removes it when resetting', async () => {
  expect(await loadFolderPickerHeight()).toBeNull();
  await saveFolderPickerHeight(480);
  expect(await loadFolderPickerHeight()).toBe(480);
  await saveFolderPickerHeight(null);
  expect(await loadFolderPickerHeight()).toBeNull();
});
