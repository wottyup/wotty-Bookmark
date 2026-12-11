import { browser } from './extension-api';

const HEIGHT_KEY = 'bookmark-vault.folder-picker-height.v1';
export const DEFAULT_FOLDER_PICKER_HEIGHT = 240;
export const MIN_FOLDER_PICKER_HEIGHT = 120;
export const MAX_FOLDER_PICKER_HEIGHT = 1600;

export function normalizeFolderPickerHeight(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_FOLDER_PICKER_HEIGHT, Math.max(MIN_FOLDER_PICKER_HEIGHT, Math.round(value)))
    : null;
}

export async function loadFolderPickerHeight(): Promise<number | null> {
  const values = await browser.storage.local.get(HEIGHT_KEY);
  return normalizeFolderPickerHeight(values[HEIGHT_KEY]);
}

export async function saveFolderPickerHeight(height: number | null): Promise<void> {
  const normalized = normalizeFolderPickerHeight(height);
  if (normalized === null) await browser.storage.local.remove(HEIGHT_KEY);
  else await browser.storage.local.set({ [HEIGHT_KEY]: normalized });
}
