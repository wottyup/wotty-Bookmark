import { useEffect, useRef, useState, type RefObject } from 'react';
import { planBookmarkMove, resolveFolderOrderTarget, type NodeDrop, type NodePlacement, type SortableNode } from './bookmark-order';

export type BookmarkDrag = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  depth: number;
  drop: NodeDrop | null;
  previewDrop: { targetId: string; placement: NodePlacement } | null;
};
type Options = {
  container: RefObject<HTMLElement | null>;
  enabled: boolean;
  entries: ReadonlyMap<string, SortableNode>;
  folders: ReadonlySet<string>;
  onActiveChange: (active: boolean) => void;
  onDrop: (id: string, targetId: string, placement: NodePlacement) => void;
  onMove: (id: string, parentId: string | null) => void;
};

/** Pointer tracking belongs to the scroll container, so virtual rows may unmount. */
export function useBookmarkDrag(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const [drag, setDrag] = useState<BookmarkDrag | null>(null);
  const cancelRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const container = options.container.current;
    if (!container) return;
    let session: (BookmarkDrag & { pointerId: number; touch: boolean; startX: number; startY: number; active: boolean; timer: number }) | null = null;
    let frame = 0;
    let suppressClickUntil = 0;
    let previousFrame = 0;

    const hitTest = (): NodeDrop | null => {
      if (!session) return null;
      const rect = container.getBoundingClientRect();
      if (session.x < rect.left || session.x > rect.right || session.y < rect.top || session.y > rect.bottom) return null;
      const source = latest.current.entries.get(session.id);
      if (!source) return null;
      // The pointer can grab any part of the row. Resolve both the target and
      // insertion side from the lifted row's center, matching its visible position.
      const centerY = session.y - session.offsetY + session.height / 2;
      const gap = container.querySelector<HTMLElement>('.bookmark-drop-gap');
      if (gap) {
        const bounds = gap.getBoundingClientRect();
        // Moving the neighboring rows must not change the drop under a still
        // pointer. The vacant slot represents the last insertion position.
        if (centerY >= bounds.top && centerY < bounds.bottom) return session.previewDrop;
      }
      const probeY = Math.max(rect.top + 1, Math.min(centerY, rect.bottom - 1));
      let row = document.elementFromPoint(session.x, probeY)?.closest<HTMLElement>('.bookmark-row[data-node-id]');
      const pointedRow = document.elementFromPoint(session.x, session.y)?.closest<HTMLElement>('.bookmark-row[data-node-id]');
      const folderId = row?.dataset.nodeId;
      if (row && row === pointedRow && container.contains(row) && folderId
        && latest.current.folders.has(folderId)) {
        const bounds = row.getBoundingClientRect();
        const fraction = (centerY - bounds.top) / bounds.height;
        if (fraction >= 0.25 && fraction <= 0.75
          && planBookmarkMove(latest.current.entries, latest.current.folders, session.id, folderId, false)) {
          return { targetId: folderId, placement: 'inside' };
        }
      }
      const isSortableRow = (candidate: HTMLElement | null | undefined) => candidate && container.contains(candidate)
        && latest.current.entries.has(candidate.dataset.nodeId ?? '');
      if (!isSortableRow(row)) {
        // At a directory boundary the lifted center can overlap its folder
        // neighbor while the grab point still sits on the final bookmark.
        if (isSortableRow(pointedRow)) row = pointedRow;
      }
      if (!row || !container.contains(row)) {
        // The row can be placed just beyond the end of the list. Do not bridge
        // folder rows or other directories when looking for that boundary.
        const rows = container.querySelectorAll<HTMLElement>('.bookmark-row[data-node-id]');
        const first = rows[0];
        const last = rows[rows.length - 1];
        if (first && centerY < first.getBoundingClientRect().top) row = first;
        else if (last && centerY >= last.getBoundingClientRect().bottom) row = last;
      }
      const targetId = row?.dataset.nodeId;
      if (!row || !container.contains(row) || !targetId || targetId === session.id) return null;
      const target = latest.current.entries.get(targetId);
      if (!target) return null;
      if (!source.url) {
        const siblingId = resolveFolderOrderTarget(latest.current.entries, session.id, targetId);
        if (!siblingId) return null;
        if (siblingId !== targetId) return { targetId: siblingId, placement: 'after' };
      } else if (source.parentId !== target.parentId && !target.url) return null;
      const bounds = row.getBoundingClientRect();
      return { targetId, placement: centerY < bounds.top + bounds.height / 2 ? 'before' : 'after' };
    };
    const finish = (save = false) => {
      const previous = session;
      session = null;
      if (!previous) return;
      window.clearTimeout(previous.timer);
      window.cancelAnimationFrame(frame);
      frame = 0;
      container.classList.remove('is-reordering');
      if (container.hasPointerCapture(previous.pointerId)) container.releasePointerCapture(previous.pointerId);
      if (previous.active) {
        suppressClickUntil = Date.now() + 600;
        setDrag(null);
        latest.current.onActiveChange(false);
        if (save && previous.drop) {
          if (previous.drop.placement === 'inside') latest.current.onMove(previous.id, previous.drop.targetId);
          else latest.current.onDrop(previous.id, previous.drop.targetId, previous.drop.placement);
        }
      }
    };
    const tick = (time: number) => {
      if (!session?.active) return;
      const bounds = container.getBoundingClientRect();
      const elapsed = previousFrame ? Math.min(32, time - previousFrame) / 16 : 1;
      previousFrame = time;
      if (session.x >= bounds.left && session.x <= bounds.right && session.y >= bounds.top && session.y <= bounds.bottom) {
        const edge = Math.min(44, bounds.height / 4);
        const speed = session.y < bounds.top + edge ? -Math.min(14, (bounds.top + edge - session.y) / 3)
          : session.y > bounds.bottom - edge ? Math.min(14, (session.y - bounds.bottom + edge) / 3) : 0;
        if (speed) container.scrollTop += speed * elapsed;
      }
      session.drop = hitTest();
      if (session.drop && session.drop.placement !== 'inside') session.previewDrop = { targetId: session.drop.targetId, placement: session.drop.placement };
      const { id, x, y, width, height, offsetX, offsetY, depth, drop, previewDrop } = session;
      const next = { id, x, y, width, height, offsetX, offsetY, depth, drop, previewDrop };
      setDrag((current) => current?.x === next.x && current?.y === next.y && current?.drop?.targetId === next.drop?.targetId && current?.drop?.placement === next.drop?.placement && current?.previewDrop?.targetId === next.previewDrop?.targetId && current?.previewDrop?.placement === next.previewDrop?.placement ? current : next);
      frame = window.requestAnimationFrame(tick);
    };
    const activate = () => {
      if (!session || !latest.current.enabled) return;
      session.active = true;
      window.clearTimeout(session.timer);
      container.classList.add('is-reordering');
      try { container.setPointerCapture(session.pointerId); } catch { /* Pointer may already have ended. */ }
      window.getSelection()?.removeAllRanges();
      latest.current.onActiveChange(true);
      previousFrame = 0;
      frame = window.requestAnimationFrame(tick);
    };
    const onDown = (event: PointerEvent) => {
      if (session) { finish(); return; }
      suppressClickUntil = 0; // A new press is intentional; only suppress the drag's release click.
      if (!latest.current.enabled || !event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
      if (!event.target.closest('.drag-handle')) return;
      const row = event.target.closest<HTMLElement>('.bookmark-row[data-node-id][data-sortable="true"]');
      const id = row?.dataset.nodeId;
      if (!row || !container.contains(row) || !id) return;
      const entry = latest.current.entries.get(id);
      if (!entry) return;
      const bounds = row.getBoundingClientRect();
      session = {
        id, pointerId: event.pointerId, touch: event.pointerType !== 'mouse',
        startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
        width: bounds.width, height: bounds.height,
        offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top,
        depth: Number(row.dataset.depth) || 0,
        active: false, timer: 0, drop: null, previewDrop: null,
      };
      if (session.touch) session.timer = window.setTimeout(activate, 400);
    };
    const onMove = (event: PointerEvent) => {
      if (!session || event.pointerId !== session.pointerId) return;
      session.x = event.clientX;
      session.y = event.clientY;
      if (!session.active && Math.hypot(session.x - session.startX, session.y - session.startY) >= 7) {
        if (session.touch) finish(); // Early movement remains ordinary touch scrolling.
        else activate();
      }
      if (session?.active && event.cancelable) event.preventDefault();
    };
    const onUp = (event: PointerEvent) => {
      if (!session || event.pointerId !== session.pointerId) return;
      if (session.active) {
        session.x = event.clientX;
        session.y = event.clientY;
        session.drop = hitTest();
        event.preventDefault();
      }
      finish(true);
    };
    const onCancel = () => finish();
    const onPointerCancel = (event: PointerEvent) => { if (event.pointerId === session?.pointerId) finish(); };
    const onKey = (event: KeyboardEvent) => {
      if (session?.active && (event.key === 'Escape' || event.key === 'Tab')) {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); }
        finish();
      }
    };
    const onClick = (event: MouseEvent) => {
      if (event.detail !== 0 && Date.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    const onTouchMove = (event: TouchEvent) => { if (session?.active && event.cancelable) event.preventDefault(); };
    const onContextMenu = (event: Event) => { if (session?.touch) event.preventDefault(); };
    const onNativeDrag = (event: Event) => { if (session) event.preventDefault(); };
    const onVisibility = () => { if (document.hidden) finish(); };
    const onSidebar = (event: MessageEvent) => { if (event.source === window.parent && event.data?.type === 'wotty-bookmark:sidebar-visibility' && !event.data.open) finish(); };
    cancelRef.current = onCancel;
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onPointerCancel, true);
    container.addEventListener('lostpointercapture', onPointerCancel);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    container.addEventListener('contextmenu', onContextMenu);
    container.addEventListener('dragstart', onNativeDrag);
    window.addEventListener('blur', onCancel);
    window.addEventListener('resize', onCancel);
    window.addEventListener('message', onSidebar);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      finish();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onPointerCancel, true);
      container.removeEventListener('lostpointercapture', onPointerCancel);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('touchmove', onTouchMove, true);
      container.removeEventListener('contextmenu', onContextMenu);
      container.removeEventListener('dragstart', onNativeDrag);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('resize', onCancel);
      window.removeEventListener('message', onSidebar);
      document.removeEventListener('visibilitychange', onVisibility);
      cancelRef.current = () => undefined;
    };
  }, [options.container]);

  useEffect(() => { cancelRef.current(); }, [options.enabled, options.entries]);
  return drag;
}
