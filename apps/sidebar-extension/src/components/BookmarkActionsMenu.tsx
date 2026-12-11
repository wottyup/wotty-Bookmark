import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, FolderInput, MoreHorizontal, Pencil, Trash2 } from '../icons';

type Props = { onEdit: () => void; onMove: () => void; onDelete: () => void; order?: { onUp?: () => void; onDown?: () => void } };

export function BookmarkActionsMenu({ onEdit, onMove, onDelete, order }: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const firstFocusRef = useRef<'first' | 'last'>('first');
  const menuId = useId();
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return;
    const anchor = triggerRef.current.getBoundingClientRect();
    const menu = menuRef.current;
    const below = anchor.bottom + 4;
    setPosition({
      top: Math.max(8, Math.min(below + menu.offsetHeight <= window.innerHeight - 8 ? below : anchor.top - menu.offsetHeight - 4, window.innerHeight - menu.offsetHeight - 8)),
      left: Math.max(8, Math.min(anchor.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)),
    });
    const items = menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    items[firstFocusRef.current === 'last' ? items.length - 1 : 0]?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node) && !triggerRef.current?.contains(event.target as Node)) close();
    };
    const onViewportChange = (event: Event) => {
      if (!(event.target instanceof Node) || !menuRef.current?.contains(event.target)) close();
    };
    const onSidebarVisibility = (event: MessageEvent) => {
      if (event.source === window.parent && event.data?.type === 'wotty-bookmark:sidebar-visibility' && event.data.open === false) close();
    };
    const onContextMenu = () => close();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('message', onSidebarVisibility);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('message', onSidebarVisibility);
    };
  }, [open]);

  const select = (action: () => void, restoreFocus = false) => {
    close(restoreFocus);
    action();
  };
  const portalRoot = triggerRef.current?.closest('.app-shell');

  return <div className="bookmark-actions">
    <button aria-controls={open ? menuId : undefined} aria-expanded={open} aria-haspopup="menu" aria-label="更多操作" className="row-more-button" onClick={() => { firstFocusRef.current = 'first'; setOpen(!open); }} onKeyDown={(event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      firstFocusRef.current = event.key === 'ArrowUp' ? 'last' : 'first';
      setOpen(true);
    }} ref={triggerRef} title="更多操作" type="button"><MoreHorizontal size={16} /></button>
    {open && portalRoot && createPortal(<div aria-label="书签操作" className="bookmark-actions-menu" id={menuId} onKeyDown={(event) => {
      const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      let next: number | undefined;
      if (event.key === 'ArrowDown') next = (current + 1) % items.length;
      if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = items.length - 1;
      if (next !== undefined) { event.preventDefault(); items[next]?.focus(); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
      if (event.key === 'Tab') close(true);
    }} ref={menuRef} role="menu" style={position}>
      <button onClick={() => select(onEdit)} role="menuitem" type="button"><Pencil size={14} /><span>编辑</span></button>
      <button onClick={() => select(onMove)} role="menuitem" type="button"><FolderInput size={14} /><span>移动</span></button>
      {order && <>
        <button disabled={!order.onUp} onClick={() => order.onUp && select(order.onUp, true)} role="menuitem" type="button"><ArrowUp size={14} /><span>上移</span></button>
        <button disabled={!order.onDown} onClick={() => order.onDown && select(order.onDown, true)} role="menuitem" type="button"><ArrowDown size={14} /><span>下移</span></button>
      </>}
      <button className="is-danger" onClick={() => select(onDelete)} role="menuitem" type="button"><Trash2 size={14} /><span>删除</span></button>
    </div>, portalRoot)}
  </div>;
}
