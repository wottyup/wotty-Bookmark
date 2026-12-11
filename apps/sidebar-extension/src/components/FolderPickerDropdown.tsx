import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Folder, RotateCcw, Search, X } from '../icons';
import { useFolderPickerHeight } from '../lib/use-folder-picker-height';
import { BookmarkContextMenu, type BookmarkContextTarget } from './BookmarkContextMenu';
export type FolderOption = {
  id: string;
  title: string;
  depth: number;
};

interface FolderPickerDropdownProps {
  value: string;
  onChange: (folderId: string) => void;
  onCreateSubfolder?: (parentId: string) => void;
  options: FolderOption[];
  disabled?: boolean;
  compact?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}

export function FolderPickerDropdown({
  value,
  onChange,
  onCreateSubfolder,
  options,
  disabled = false,
  compact = false,
  placeholder = '收藏夹栏',
  ariaLabel = '选择文件夹',
}: FolderPickerDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<BookmarkContextTarget | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const height = useFolderPickerHeight(open, containerRef);
  const contextFolder = contextMenu ? options.find((folder) => folder.id === contextMenu.nodeId) : undefined;

  const closeContextMenu = useCallback((restoreFocus = false) => {
    setContextMenu(null);
    if (restoreFocus && contextMenu?.trigger.isConnected) contextMenu.trigger.focus({ preventScroll: true });
  }, [contextMenu]);
  const openContextMenu = useCallback((folderId: string, trigger: HTMLButtonElement, x: number, y: number) => {
    if (!onCreateSubfolder || disabled) return;
    setContextMenu({ nodeId: folderId, trigger, x, y });
  }, [disabled, onCreateSubfolder]);

  useEffect(() => {
    if (!open || disabled || !contextFolder || !onCreateSubfolder) setContextMenu(null);
  }, [open, disabled, contextFolder, onCreateSubfolder]);

  const selectedFolder = useMemo(() => {
    return options.find((opt) => opt.id === value) ?? options[0] ?? null;
  }, [value, options]);

  const selectedTitle = selectedFolder ? selectedFolder.title : placeholder;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.title.toLowerCase().includes(q));
  }, [options, query]);

  // 点击外部自动收起
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    // Closing on mousedown can move the surrounding form before mouseup,
    // so the user's Save click never reaches its original button.
    document.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // 打开时自动聚焦搜索框并确保在弹窗/容器可视区域内
  useEffect(() => {
    if (open) {
      setQuery('');
      const frame = requestAnimationFrame(() => {
        if (window.parent !== window || new URLSearchParams(window.location.search).get('mobile') !== '1') searchInputRef.current?.focus();
        containerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [open]);

  const handleSelect = useCallback((folderId: string) => {
    onChange(folderId);
    setOpen(false);
  }, [onChange]);

  const optionElements = useMemo(() => filteredOptions.map((folder) => {
    const isSelected = selectedFolder?.id === folder.id;
    return <button aria-selected={isSelected} className={`folder-picker-item ${isSelected ? 'is-selected' : ''}`} key={folder.id} onClick={() => handleSelect(folder.id)} onContextMenu={(event) => {
      if (!onCreateSubfolder) return;
      event.preventDefault(); event.stopPropagation();
      openContextMenu(folder.id, event.currentTarget, event.clientX, event.clientY);
    }} onKeyDown={(event) => {
      if (!onCreateSubfolder || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return;
      event.preventDefault(); event.stopPropagation();
      const bounds = event.currentTarget.getBoundingClientRect();
      openContextMenu(folder.id, event.currentTarget, bounds.left + 12, bounds.bottom);
    }} role="option" type="button">
      <span className="folder-item-indent" style={{ width: `${folder.depth * 14}px` }} />
      <Folder className="folder-item-icon" size={13} />
      <span className="folder-item-name">{folder.title}</span>
      {isSelected && <Check className="folder-item-check" size={13} />}
    </button>;
  }), [filteredOptions, handleSelect, selectedFolder?.id, onCreateSubfolder, openContextMenu]);

  return (
    <div
      className={`folder-picker ${compact ? 'is-compact' : ''} ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''}`}
      ref={containerRef}
    >
      <button
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className="folder-picker-trigger"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        type="button"
      >
        <Folder className="folder-trigger-icon" size={compact ? 13 : 14} />
        <span className="folder-trigger-text">{selectedTitle}</span>
        <ChevronDown className={`folder-trigger-arrow ${open ? 'rotated' : ''}`} size={compact ? 12 : 14} />
      </button>

      {open && (
        <div className={`folder-picker-dropdown ${height.resizing ? 'is-resizing' : ''}`} ref={height.menu} style={height.style}>
          <div className="folder-picker-search">
            <Search size={13} />
            <input
              aria-label="搜索文件夹"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文件夹…"
              ref={searchInputRef}
              type="text"
              value={query}
            />
            {query && (
              <button
                className="folder-search-clear"
                onClick={() => setQuery('')}
                type="button"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div aria-label={ariaLabel} className="folder-picker-list" id={listId} role="listbox">
            {optionElements}

            {filteredOptions.length === 0 && (
              <div className="folder-picker-empty">
                <span>无匹配文件夹</span>
              </div>
            )}
          </div>
          <div className="folder-picker-resize-row">
            <div {...height.handleProps} aria-label="调整菜单高度" aria-orientation="horizontal" className="folder-picker-resize-handle" onClick={(event) => { event.preventDefault(); event.stopPropagation(); }} onDoubleClick={height.reset} role="separator" tabIndex={0} title="拖动或使用上下方向键调整高度；双击恢复默认">
              <span aria-hidden="true" className="folder-picker-resize-grip" />
              <span aria-hidden="true" className="folder-picker-height-value" data-i18n-skip>{height.actualHeight} px</span>
            </div>
            <button aria-label="恢复默认菜单高度" className="folder-picker-height-reset" onClick={height.reset} title="恢复默认菜单高度" type="button"><RotateCcw size={12} /></button>
          </div>
        </div>
      )}
      {open && contextMenu && contextFolder && onCreateSubfolder && <BookmarkContextMenu
        actions={['create-folder']}
        canPaste={false}
        disabled={disabled}
        node={contextFolder}
        onAction={() => { setContextMenu(null); setOpen(false); onCreateSubfolder(contextFolder.id); }}
        onClose={closeContextMenu}
        target={contextMenu}
      />}
    </div>
  );
}
