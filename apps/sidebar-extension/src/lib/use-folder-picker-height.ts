import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { DEFAULT_FOLDER_PICKER_HEIGHT, loadFolderPickerHeight, MAX_FOLDER_PICKER_HEIGHT, MIN_FOLDER_PICKER_HEIGHT, normalizeFolderPickerHeight, saveFolderPickerHeight } from './folder-picker-preferences';

export function useFolderPickerHeight(open: boolean, container: RefObject<HTMLDivElement | null>) {
  const menu = useRef<HTMLDivElement>(null);
  const [preferredHeight, setPreferredHeight] = useState<number | null>(null);
  const [availableHeight, setAvailableHeight] = useState(MAX_FOLDER_PICKER_HEIGHT);
  const [actualHeight, setActualHeight] = useState(DEFAULT_FOLDER_PICKER_HEIGHT);
  const [resizing, setResizing] = useState(false);
  const limit = useRef(MAX_FOLDER_PICKER_HEIGHT);
  const touched = useRef(false);
  const mounted = useRef(true);
  const cancelResize = useRef<(() => void) | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancelResize.current?.(); };
  }, []);

  const measure = useCallback(() => {
    if (!menu.current) return;
    const viewport = window.visualViewport;
    let bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    // Inline pickers must also stay within their scrolling form or modal.
    for (let parent = container.current?.parentElement; parent; parent = parent.parentElement) {
      if (!/(auto|scroll|hidden|clip)/.test(getComputedStyle(parent).overflowY)) continue;
      const bounds = parent.getBoundingClientRect();
      // An inline form can grow with the picker until its dialog reaches its
      // maximum height. Clamping to its current bounds would trap each drag
      // at the initial height and repeatedly resize the dialog on opening.
      const dialog = parent.closest<HTMLElement>('.modal-card');
      const maxDialogHeight = dialog ? parseFloat(getComputedStyle(dialog).maxHeight) : NaN;
      const growRoom = dialog && Number.isFinite(maxDialogHeight) ? Math.max(0, maxDialogHeight - dialog.offsetHeight) : 0;
      if (bounds.height > 0) bottom = Math.min(bottom, bounds.bottom + growRoom);
    }
    limit.current = Math.min(MAX_FOLDER_PICKER_HEIGHT, Math.max(0, Math.floor(bottom - menu.current.getBoundingClientRect().top - 8)));
    setAvailableHeight(limit.current);
    if (!cancelResize.current) setActualHeight(Math.round(menu.current.getBoundingClientRect().height));
  }, [container]);

  useLayoutEffect(() => { if (open) measure(); }, [open, preferredHeight, resizing, measure]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    touched.current = false;
    void loadFolderPickerHeight().then(height => {
      if (active && !touched.current) setPreferredHeight(height);
    }).catch(() => undefined);
    const observer = new ResizeObserver(measure);
    if (menu.current) observer.observe(menu.current);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', measure);
    return () => {
      active = false;
      cancelResize.current?.();
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.visualViewport?.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('scroll', measure);
    };
  }, [open, measure]);

  const clamp = (height: number) => Math.max(Math.min(MIN_FOLDER_PICKER_HEIGHT, limit.current), Math.min(limit.current, Math.round(height)));
  const remember = (height: number | null) => {
    touched.current = true;
    const value = normalizeFolderPickerHeight(height);
    setPreferredHeight(value);
    void saveFolderPickerHeight(value).catch(() => undefined);
  };

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.isPrimary === false || cancelResize.current || !menu.current) return;
    event.preventDefault();
    touched.current = true;
    const handle = event.currentTarget;
    handle.focus({ preventScroll: true });
    const pointerId = event.pointerId, startY = event.clientY;
    const initial = preferredHeight, startHeight = menu.current.getBoundingClientRect().height;
    let height = startHeight, frame: number | null = null, finished = false, changed = false;
    setResizing(true);
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      next.preventDefault();
      height = clamp(startHeight + next.clientY - startY);
      changed = changed || Math.abs(next.clientY - startY) >= 2;
      if (frame === null && changed) frame = requestAnimationFrame(() => { frame = null; setPreferredHeight(height); setActualHeight(height); });
    };
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', cancelPointer);
      window.removeEventListener('blur', cancel);
      handle.removeEventListener('lostpointercapture', cancelPointer);
      cancelResize.current = null;
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      if (mounted.current) {
        setResizing(false);
        if (commit && changed) remember(clamp(height));
        else setPreferredHeight(initial);
      }
    };
    const release = (next: globalThis.PointerEvent) => { if (next.pointerId === pointerId) finish(true); };
    const cancel = () => finish(false);
    const cancelPointer = (next: globalThis.PointerEvent) => { if (next.pointerId === pointerId) cancel(); };
    cancelResize.current = cancel;
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('blur', cancel);
    handle.addEventListener('lostpointercapture', cancelPointer);
    try { handle.setPointerCapture(pointerId); } catch { /* Window listeners also support environments without capture. */ }
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const current = menu.current?.getBoundingClientRect().height ?? actualHeight;
    const step = event.shiftKey ? 50 : 20;
    const next = event.key === 'ArrowDown' ? current + step : event.key === 'ArrowUp' ? current - step : event.key === 'Home' ? MIN_FOLDER_PICKER_HEIGHT : event.key === 'End' ? limit.current : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    remember(clamp(next));
  };

  const height = Math.min(preferredHeight ?? DEFAULT_FOLDER_PICKER_HEIGHT, availableHeight);
  return {
    menu, resizing, actualHeight,
    style: { height: preferredHeight === null ? undefined : height, maxHeight: height, minHeight: Math.min(MIN_FOLDER_PICKER_HEIGHT, availableHeight) },
    reset: () => remember(null),
    handleProps: {
      'aria-valuemin': Math.min(MIN_FOLDER_PICKER_HEIGHT, availableHeight),
      'aria-valuemax': availableHeight,
      'aria-valuenow': actualHeight,
      onPointerDown: startResize,
      onKeyDown: resizeWithKeyboard,
    },
  };
}
