import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ClipboardPaste, ExternalLink, FolderPlus, Pencil, Scissors, Trash2 } from '../icons';
import type { BookmarkNode } from '../lib/browser-api';
import { collectBookmarkUrls } from '../lib/bookmark-tree';

export type BookmarkContextTarget = { nodeId: string; x: number; y: number; trigger: HTMLElement };
export type BookmarkContextAction = 'open-all' | 'create-folder' | 'rename' | 'cut' | 'paste' | 'delete';

type Props = {
  target: BookmarkContextTarget;
  node: BookmarkNode;
  disabled: boolean;
  canPaste: boolean;
  onAction: (action: BookmarkContextAction) => void;
  onClose: (restoreFocus?: boolean) => void;
  actions?: readonly BookmarkContextAction[];
};

export function BookmarkContextMenu({ target, node, disabled, canPaste, onAction, onClose, actions }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: target.y, left: target.x });
  const folder = !node.url;
  const protectedNode = Boolean(node.systemRoot);
  const includes = (action: BookmarkContextAction) => !actions || actions.includes(action);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? window.innerWidth);
    const bottom = top + (viewport?.height ?? window.innerHeight);
    setPosition({
      left: Math.max(left + 8, Math.min(target.x, right - menu.offsetWidth - 8)),
      top: Math.max(top + 8, Math.min(target.y, bottom - menu.offsetHeight - 8)),
    });
    menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [target]);

  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!(event.target instanceof Node) || !menuRef.current?.contains(event.target)) onClose(); };
    const viewportChanged = (event: Event) => { if (!(event.target instanceof Node) || !menuRef.current?.contains(event.target)) onClose(); };
    const blur = () => onClose();
    const visibility = (event: MessageEvent) => {
      if (event.source === window.parent && event.data?.type === 'wotty-bookmark:sidebar-visibility' && event.data.open === false) onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', viewportChanged, true);
    window.addEventListener('resize', viewportChanged);
    window.addEventListener('blur', blur);
    window.addEventListener('message', visibility);
    window.visualViewport?.addEventListener('resize', viewportChanged);
    window.visualViewport?.addEventListener('scroll', viewportChanged);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', viewportChanged, true);
      window.removeEventListener('resize', viewportChanged);
      window.removeEventListener('blur', blur);
      window.removeEventListener('message', visibility);
      window.visualViewport?.removeEventListener('resize', viewportChanged);
      window.visualViewport?.removeEventListener('scroll', viewportChanged);
    };
  }, [onClose]);

  const select = (action: BookmarkContextAction) => { onClose(action === 'cut'); onAction(action); };

  return <div aria-label={folder ? '文件夹右键菜单' : '书签右键菜单'} className="bookmark-actions-menu bookmark-context-menu" onContextMenu={(event) => event.preventDefault()} onKeyDown={(event) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (current + 1) % items.length : event.key === 'ArrowUp' ? (current - 1 + items.length) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null;
    if (next !== null) { event.preventDefault(); event.stopPropagation(); items[next]?.focus(); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(true); }
    if (event.key === 'Tab') onClose(true);
  }} ref={menuRef} role="menu" style={position} tabIndex={-1}>
    {folder && includes('open-all') && <button disabled={disabled || !collectBookmarkUrls(node.children ?? []).length} onClick={() => select('open-all')} role="menuitem" type="button"><ExternalLink size={14} /><span>打开全部</span></button>}
    {folder && includes('create-folder') && <button disabled={disabled} onClick={() => select('create-folder')} role="menuitem" type="button"><FolderPlus size={14} /><span>新增子文件夹</span></button>}
    {folder && includes('rename') && <button disabled={disabled || protectedNode} onClick={() => select('rename')} role="menuitem" type="button"><Pencil size={14} /><span>重命名</span></button>}
    {includes('cut') && <button disabled={disabled || protectedNode} onClick={() => select('cut')} role="menuitem" type="button"><Scissors size={14} /><span>剪切</span></button>}
    {folder && includes('paste') && <button disabled={disabled || !canPaste} onClick={() => select('paste')} role="menuitem" type="button"><ClipboardPaste size={14} /><span>粘贴</span></button>}
    {includes('delete') && <button className="is-danger" disabled={disabled || protectedNode} onClick={() => select('delete')} role="menuitem" type="button"><Trash2 size={14} /><span>删除</span></button>}
  </div>;
}
