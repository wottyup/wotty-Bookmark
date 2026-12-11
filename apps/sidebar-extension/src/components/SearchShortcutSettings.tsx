import { useEffect, useRef, useState } from 'react';
import { Keyboard, X } from '../icons';
import { DEFAULT_SEARCH_SHORTCUTS, formatSearchShortcut, getSearchShortcutError, type SearchShortcuts } from '../lib/search-shortcuts';

const modifierOptions = [
  { id: 'ctrl', label: 'Ctrl' },
  { id: 'alt', label: 'Alt' },
  { id: 'shift', label: 'Shift' },
  { id: 'meta', label: '⌘ / Win' },
] as const;

export function SearchShortcutSettings({ preferences, onSave, onClose }: {
  preferences: SearchShortcuts;
  onSave: (preferences: SearchShortcuts) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState({ ...preferences });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const validationError = getSearchShortcutError(draft);

  useEffect(() => {
    panelRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (saving || !(event.target instanceof Node) || panelRef.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest('.search-shortcut-settings-button')) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [onClose, saving]);

  return <section aria-label="搜索快捷键" className="theme-settings-panel search-shortcut-settings" ref={panelRef} role="dialog">
    <header className="theme-settings-header">
      <span aria-hidden="true" className="theme-settings-mark"><Keyboard size={16} /></span>
      <div><strong>搜索快捷键</strong><small>只保存在当前设备</small></div>
      <button aria-label="关闭快捷键设置" className="theme-settings-close" disabled={saving} onClick={onClose} type="button"><X size={16} /></button>
    </header>
    <form className="search-shortcut-form" onSubmit={(event) => {
      event.preventDefault();
      if (validationError || saving) return;
      setSaving(true);
      setSaveError(null);
      void onSave(draft).catch(() => setSaveError('快捷键保存失败，请重试')).finally(() => setSaving(false));
    }}>
      <p className="search-shortcut-intro">搜索后，按住组合键，再按 1–9 打开对应书签。</p>
      <fieldset className="search-shortcut-modifiers" disabled={saving}>
        <legend>组合键</legend>
        <div>{modifierOptions.map(({ id, label }) => <label key={id}>
          <input checked={draft[id]} onChange={(event) => { setDraft({ ...draft, [id]: event.currentTarget.checked }); setSaveError(null); }} type="checkbox" />
          <span data-i18n-skip>{label}</span>
        </label>)}</div>
      </fieldset>
      <div className="search-shortcut-preview"><span>快捷键预览</span><kbd data-i18n-skip>{formatSearchShortcut(draft)}</kbd></div>
      <p className="search-shortcut-note">仅在搜索框内生效，对应前 9 项结果。浏览器或系统占用的组合键可能无法触发。</p>
      {(validationError || saveError) && <p className="theme-settings-error" role="alert">{validationError || saveError}</p>}
      <div className="search-shortcut-actions">
        <button className="secondary-button" disabled={saving} onClick={() => { setDraft({ ...DEFAULT_SEARCH_SHORTCUTS }); setSaveError(null); }} type="button">恢复默认</button>
        <button className="primary-button" disabled={Boolean(validationError) || saving} type="submit">{saving ? '正在保存…' : '保存快捷键'}</button>
      </div>
    </form>
  </section>;
}
