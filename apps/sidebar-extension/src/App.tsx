import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Check, ChevronDown, ChevronRight, Cloud, ExternalLink, Folder, FolderOpen, GripVertical, Keyboard, Laptop, LayoutPanelTop, ListChevronsDownUp, ListChevronsUpDown, LoaderCircle, LogIn, MoreHorizontal, Palette, PanelTopOpen, Plus, RefreshCw, Search, Server, Trash2, X } from './icons';
import { BookmarkIcon as Bookmark, SaveBookmarkIcon } from './components/BookmarkIcon';
import { closeMobilePage, getActiveTab, getTabsApi, openBookmark, openBookmarks } from './lib/browser-api';
import type { BookmarkNode } from './lib/browser-api';
import { createBrowserBookmark, createBrowserFolder, deleteBrowserNode, getBrowserLibrary, moveBrowserNode, placeBrowserBookmark, saveBrowserNodeOrder, updateBrowserNode } from './lib/browser-library';
import { collectBookmarkUrls, collectFolders, findNode, flattenVisibleNodes, getFolderOptions, isFolder, restoreExpandedFolders, searchBookmarks } from './lib/bookmark-tree';
import type { FlatBookmarkNode } from './lib/bookmark-tree';
import { clearBackendConnection, connectToBackend, loadBackendConnection } from './lib/backend';
import type { BackendConnection } from './lib/backend';
import { createLibraryBookmark, createLibraryFolder, deleteLibraryNode, getLibrary, moveLibraryNode, placeLibraryBookmark, saveLibraryNodeOrder, updateLibraryNode } from './lib/library';
import type { LibraryFolder, LibraryTree } from './lib/library';
import { toNodes } from './lib/library-nodes';
import { loadCachedLibrary, saveCachedLibrary } from './lib/library-cache';
import { Favicon, FaviconProvider } from './components/Favicon';
import { loadSidebarLocale, loadSidebarSourceMode, loadSidebarSourceModeOverride, refreshSidebarPreferences, saveSidebarSourceModeOverride } from './lib/preferences';
import type { SidebarLocale, SidebarSourceMode } from './lib/preferences';
import { loadCompactToolbar, saveCompactToolbar } from './lib/layout-preferences';
import { loadFolderExpansionSnapshots, saveFolderExpansionSnapshot, type FolderExpansionSnapshot } from './lib/folder-expansion-preferences';
import { DEFAULT_SIDEBAR_THEME_PREFERENCES, loadSidebarThemePreferences, saveSidebarThemePreferences } from './lib/theme-preferences';
import type { SidebarThemePreferences } from './lib/theme-preferences';
import { getVirtualWindow } from './lib/virtual-list';
import { FolderPickerDropdown } from './components/FolderPickerDropdown';
import type { FolderOption } from './components/FolderPickerDropdown';
import { SidebarUiLocalization } from './sidebar-i18n';
import { BookmarkActionsMenu } from './components/BookmarkActionsMenu';
import { applyNodeOrder, findNodeSiblings, indexSortableNodes, planBookmarkMove, planNodeOrder, previewNodeOrder, type NodePlacement } from './lib/bookmark-order';
import { useBookmarkDrag } from './lib/use-bookmark-drag';
import { ThemeSettingsPanel } from './components/ThemeSettingsPanel';
import { addCreatedBookmark } from './lib/quick-save';
import { SearchShortcutSettings } from './components/SearchShortcutSettings';
import { DEFAULT_SEARCH_SHORTCUTS, formatSearchShortcut, getSearchShortcutIndex, loadSearchShortcuts, saveSearchShortcuts, searchShortcutAriaLabel, type SearchShortcuts } from './lib/search-shortcuts';
import { applyConfirmedMutation, type ConfirmedMutation } from './lib/confirmed-mutation';
import { BookmarkContextMenu, type BookmarkContextAction, type BookmarkContextTarget } from './components/BookmarkContextMenu';
import { planClipboardMove } from './lib/bookmark-clipboard';
import { applySidebarSurface, SIDEBAR_SURFACE_MESSAGE } from './lib/sidebar-surface';

type Modal = { type: 'connect' } | { type: 'create'; kind: 'bookmark' | 'folder'; parentId?: string } | { type: 'edit' | 'rename' | 'move' | 'delete'; nodeId: string } | null;
type Editor = { kind: 'bookmark' | 'folder'; title: string; url: string; parentId: string };
type RefreshOptions = { silent?: boolean; force?: boolean };
const AUTO_REFRESH_INTERVAL_MS = 10_000;
const LANGUAGE_REFRESH_INTERVAL_MS = 10 * 60_000;
const PREFERENCE_FOCUS_MIN_INTERVAL_MS = 10_000;
const isMobilePage = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mobile') === '1';
const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
const BOOKMARK_TREE_ROW_HEIGHT = isMobilePage ? 40 : 32;
const SEARCH_ROW_HEIGHT = isMobilePage ? 48 : 44;
const SIDEBAR_VISIBILITY_MESSAGE = 'wotty-bookmark:sidebar-visibility';
const isBackgroundPrewarm = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('prewarm') === '1';

function hostname(value: string) { try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return value; } }

function scrollToTop(workspace: HTMLElement | null) {
  if (workspace) {
    workspace.scrollTop = 0;
    try { workspace.scrollTo({ top: 0, behavior: 'auto' }); } catch { workspace.scrollTop = 0; }
  }
  if (typeof document !== 'undefined') {
    const root = document.scrollingElement;
    if (root && root !== workspace) {
      root.scrollTop = 0;
      try { root.scrollTo({ top: 0, behavior: 'auto' }); } catch { root.scrollTop = 0; }
    }
  }
  if (typeof window !== 'undefined') {
    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch { try { window.scrollTo(0, 0); } catch { /* 某些扩展环境禁用窗口滚动时，工作区和文档根节点仍已回顶 */ } }
  }
}

function flattenLibraryFolders(folders: LibraryFolder[], depth = 0): Array<LibraryFolder & { depth: number }> {
  return folders.flatMap((folder) => [{ ...folder, depth }, ...flattenLibraryFolders(folder.children, depth + 1)]);
}

function formatSyncTime(value: Date | null) {
  if (!value) return '尚未同步';
  const elapsed = Math.max(0, Date.now() - value.getTime());
  if (elapsed < 60_000) return '刚刚同步';
  return `同步于 ${value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function useWorkspaceVirtualScroll(workspaceRef: React.RefObject<HTMLElement | null>, listEnabled = true) {
  const listRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState({ scrollTop: 0, listOffsetTop: 0, viewportHeight: 600 });

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    const list = listRef.current;
    if (!workspace || !list || !listEnabled) return;

    const measure = () => {
      const next = {
        scrollTop: workspace.scrollTop,
        listOffsetTop: list.getBoundingClientRect().top - workspace.getBoundingClientRect().top + workspace.scrollTop,
        viewportHeight: workspace.clientHeight || 600,
      };
      setMetrics((current) => current.scrollTop === next.scrollTop
        && current.listOffsetTop === next.listOffsetTop
        && current.viewportHeight === next.viewportHeight ? current : next);
    };

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const scrollTop = workspace.scrollTop;
        setMetrics((current) => current.scrollTop === scrollTop ? current : { ...current, scrollTop });
      });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);

    measure();
    workspace.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure);
    observer?.observe(workspace);
    observer?.observe(list);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      workspace.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [workspaceRef, listEnabled]);

  return {
    listRef,
    scrollTop: Math.max(0, metrics.scrollTop - metrics.listOffsetTop),
    viewportHeight: metrics.viewportHeight,
  };
}

function BackToTopButton({ workspaceRef }: { workspaceRef: React.RefObject<HTMLElement | null> }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    let frame = 0;
    const update = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const next = workspace.scrollTop > 200;
        setVisible((current) => current === next ? current : next);
      });
    };
    update();
    workspace.addEventListener('scroll', update, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      workspace.removeEventListener('scroll', update);
    };
  }, [workspaceRef]);

  if (!visible) return null;
  return <button aria-label="回到顶部" className="back-to-top-button" onClick={() => scrollToTop(workspaceRef.current)} title="回到顶部" type="button"><ArrowUp size={16} /></button>;
}

function App({ onInitialViewReady }: { onInitialViewReady: () => void }) {
  const [connection, setConnection] = useState<BackendConnection | null>(null);
  const [locale, setLocale] = useState<SidebarLocale>('zh-CN');
  const [sourceMode, setSourceMode] = useState<SidebarSourceMode>('server');
  const [tree, setTree] = useState<LibraryTree | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialCacheChecked, setInitialCacheChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalStatus, setModalStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const modalMutationInFlightRef = useRef(false);
  const quickSaveInFlightRef = useRef(false);
  const [quickSaving, setQuickSaving] = useState(false);
  const [saveSuccessSequence, setSaveSuccessSequence] = useState(0);
  const [quickSaveResult, setQuickSaveResult] = useState<{ source: string; url: string } | null>(null);
  const [orderFeedback, setOrderFeedback] = useState<{ message: string; failed?: boolean } | null>(null);
  const dragInProgressRef = useRef(false);
  const orderSavingRef = useRef(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const folderExpansionSnapshotsRef = useRef<Record<SidebarSourceMode, FolderExpansionSnapshot>>({
    browser: { knownFolderIds: [], expandedFolderIds: [] },
    server: { knownFolderIds: [], expandedFolderIds: [] },
  });
  const [folderExpansionPreferencesLoaded, setFolderExpansionPreferencesLoaded] = useState(false);
  const [folderExpansionReady, setFolderExpansionReady] = useState(false);
  const [activeTab, setActiveTab] = useState<{ title: string; url: string } | null>(null);
  const [quickSaveFolder, setQuickSaveFolder] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<BookmarkContextTarget | null>(null);
  const [cutNode, setCutNode] = useState<{ id: string; source: string } | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [isShowingCachedLibrary, setIsShowingCachedLibrary] = useState(false);
  const [isCachedLibraryReadOnly, setIsCachedLibraryReadOnly] = useState(false);
  const [themePreferences, setThemePreferences] = useState<SidebarThemePreferences>(DEFAULT_SIDEBAR_THEME_PREFERENCES);
  const [themePreferencesLoaded, setThemePreferencesLoaded] = useState(false);
  const [isThemeSettingsOpen, setIsThemeSettingsOpen] = useState(false);
  const [isShortcutSettingsOpen, setIsShortcutSettingsOpen] = useState(false);
  const [searchShortcuts, setSearchShortcuts] = useState<SearchShortcuts>({ ...DEFAULT_SEARCH_SHORTCUTS });
  const [searchShortcutsReady, setSearchShortcutsReady] = useState(false);
  const searchOpeningRef = useRef(false);
  const folderOpeningRef = useRef(false);
  const [compactToolbar, setCompactToolbar] = useState(false);
  const refreshInFlightRef = useRef<{ id: number; key: string } | null>(null);
  const refreshSequenceRef = useRef(0);
  const initialLoadStartedRef = useRef(false);
  const initialCacheCheckedRef = useRef(false);
  const lastPreferenceSyncAtRef = useRef(0);
  const knownFoldersRef = useRef<Set<string>>(new Set());
  const expandedFoldersInitializedRef = useRef(false);
  const folderExpansionSourceRef = useRef<SidebarSourceMode | null>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(isMobilePage);
  const [sidebarSyncEnabled, setSidebarSyncEnabled] = useState(isMobilePage);
  const sidebarOpenMessageRef = useRef(isMobilePage);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const pendingSearchFocusRef = useRef(false);

  useEffect(() => { setModalError(null); setModalStatus(null); }, [modal]);

  useEffect(() => {
    if (!isMobilePage) return;
    const viewport = window.visualViewport;
    let baselineWidth = viewport?.width ?? window.innerWidth;
    let baselineHeight = viewport?.height ?? window.innerHeight;
    const updateKeyboardState = () => {
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      if (Math.abs(width - baselineWidth) > 80) {
        baselineWidth = width;
        baselineHeight = height;
      }
      baselineHeight = Math.max(baselineHeight, height);
      setKeyboardOpen(height < baselineHeight - 150);
    };
    viewport?.addEventListener('resize', updateKeyboardState);
    window.addEventListener('resize', updateKeyboardState);
    return () => {
      viewport?.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('resize', updateKeyboardState);
    };
  }, []);

  const reportInitialCacheChecked = () => {
    if (initialCacheCheckedRef.current) return;
    initialCacheCheckedRef.current = true;
    setInitialCacheChecked(true);
  };

  useEffect(() => {
    if (window.parent === window) return;
    const onVisibilityMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || typeof event.data !== 'object' || event.data === null || !('type' in event.data) || event.data.type !== SIDEBAR_VISIBILITY_MESSAGE || !('open' in event.data) || typeof event.data.open !== 'boolean') return;
      const justOpened = event.data.open && !sidebarOpenMessageRef.current;
      sidebarOpenMessageRef.current = event.data.open;
      setSidebarOpen(event.data.open);
      setSidebarSyncEnabled(event.data.open && (!('sync' in event.data) || event.data.sync !== false));
      if (justOpened && !isMobilePage) {
        pendingSearchFocusRef.current = true;
        setSearchFocusRequest((current) => current + 1);
      } else if (!event.data.open) {
        pendingSearchFocusRef.current = false;
        setQuery('');
        setIsShortcutSettingsOpen(false);
      }
      if (event.data.open) void getActiveTab().then(setActiveTab).catch(() => setActiveTab(null));
    };
    window.addEventListener('message', onVisibilityMessage);
    return () => window.removeEventListener('message', onVisibilityMessage);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!sidebarOpen) return;
    setSearchShortcutsReady(false);
    void loadSearchShortcuts().then((preferences) => {
      if (!cancelled) {
        setSearchShortcuts(preferences);
        setSearchShortcutsReady(true);
      }
    }).catch(() => { if (!cancelled) setError('快捷键设置读取失败，请重新展开侧栏'); });
    return () => { cancelled = true; };
  }, [sidebarOpen]);

  const closeShortcutSettings = useCallback(() => {
    setIsShortcutSettingsOpen(false);
    searchInputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    void loadCompactToolbar().then(setCompactToolbar).catch(() => undefined);
    void loadFolderExpansionSnapshots().then((snapshots) => {
      folderExpansionSnapshotsRef.current = snapshots;
    }).catch(() => undefined).finally(() => setFolderExpansionPreferencesLoaded(true));
    void loadSidebarThemePreferences().then((preferences) => {
      setThemePreferences(preferences);
      setThemePreferencesLoaded(true);
    }).catch(() => setThemePreferencesLoaded(true));
  }, []);

  useLayoutEffect(() => {
    if (!themePreferencesLoaded) return;
    const surface = applySidebarSurface(document.documentElement, themePreferences.theme);
    document.documentElement.style.backgroundColor = surface.canvas;
    document.documentElement.style.colorScheme = surface.colorScheme;
    document.body.style.backgroundColor = surface.canvas;
    if (window.parent !== window) window.parent.postMessage({ type: SIDEBAR_SURFACE_MESSAGE, theme: themePreferences.theme }, '*');
  }, [themePreferences.theme, themePreferencesLoaded]);

  useEffect(() => {
    // A cached library may finish before the asynchronous theme restore. Keep
    // the frame covered until both have committed, including hidden prewarms.
    if (initialCacheChecked && themePreferencesLoaded) onInitialViewReady();
  }, [initialCacheChecked, themePreferencesLoaded, onInitialViewReady]);

  useEffect(() => {
    if (!themePreferencesLoaded) return;
    void saveSidebarThemePreferences(themePreferences).catch(() => setError('主题设置保存失败'));
  }, [themePreferences, themePreferencesLoaded]);

  const updateThemePreferences = useCallback((patch: Partial<SidebarThemePreferences>) => {
    setThemePreferences((current) => ({ ...current, ...patch }));
  }, []);

  useEffect(() => { scrollToTop(workspaceRef.current); }, [query, keyboardOpen]);

  const restoreCachedServerLibrary = async (current: BackendConnection) => {
    const restoreSequence = refreshSequenceRef.current;
    try {
      const cached = await loadCachedLibrary(current);
      if (!cached) return false;
      if (refreshSequenceRef.current !== restoreSequence) return false;
      setTree(cached.tree);
      setLastSyncedAt(new Date(cached.savedAt));
      setIsShowingCachedLibrary(true);
      setIsCachedLibraryReadOnly(true);
      setLoading(false);
      return true;
    } catch {
      return false;
    }
  };

  const refresh = useCallback(async (current = connection, { silent = false, force = false }: RefreshOptions = {}, requestedMode = sourceMode) => {
    if (!force && (dragInProgressRef.current || orderSavingRef.current || quickSaveInFlightRef.current || modalMutationInFlightRef.current)) return;
    if (requestedMode === 'server' && !current) {
      refreshSequenceRef.current += 1;
      refreshInFlightRef.current = null;
      setTree(null);
      setLoading(false);
      setLastSyncedAt(null);
      setIsShowingCachedLibrary(false);
      setIsCachedLibraryReadOnly(false);
      return;
    }
    const requestKey = requestedMode === 'browser'
      ? 'browser'
      : `server:${current!.serverUrl.replace(/\/+$/, '').toLowerCase()}:${current!.loginIdentifier.toLowerCase()}`;
    if (!force && refreshInFlightRef.current?.key === requestKey) return;
    const requestId = ++refreshSequenceRef.current;
    refreshInFlightRef.current = { id: requestId, key: requestKey };
    if (!silent) setLoading(true);
    setError(null);
    try {
      const nextTree = requestedMode === 'browser' ? await getBrowserLibrary() : await getLibrary(current!);
      if (refreshInFlightRef.current?.id !== requestId) return;
      setTree(nextTree);
      setQuickSaveResult(null);
      setLastSyncedAt(new Date());
      setIsShowingCachedLibrary(false);
      setIsCachedLibraryReadOnly(false);
      if (requestedMode === 'server') void saveCachedLibrary(current!, nextTree).catch(() => undefined);
    } catch (reason) {
      if (refreshInFlightRef.current?.id !== requestId) return;
      setError(reason instanceof Error ? reason.message : requestedMode === 'browser' ? '无法读取浏览器书签' : '无法读取服务器书签库');
    } finally {
      if (refreshInFlightRef.current?.id === requestId) {
        refreshInFlightRef.current = null;
        setLoading(false);
      }
    }
  }, [connection, sourceMode]);

  const refreshTab = useCallback(() => { void getActiveTab().then(setActiveTab).catch(() => setActiveTab(null)); }, []);
  useEffect(() => {
    if (initialLoadStartedRef.current) return;
    initialLoadStartedRef.current = true;
    void (async () => {
      try {
        // Restore cached state before revealing the iframe; refresh the server
        // library in the background after the stored bookmarks are visible.
        const [localLocale, cachedSourceMode, sourceModeOverride, value] = await Promise.all([
          loadSidebarLocale().catch(() => 'zh-CN' as SidebarLocale),
          loadSidebarSourceMode().catch(() => 'server' as SidebarSourceMode),
          loadSidebarSourceModeOverride().catch(() => null),
          loadBackendConnection(),
        ]);
        const localSourceMode = sourceModeOverride ?? cachedSourceMode;
        setLocale(localLocale);
        setSourceMode(localSourceMode);
        setConnection(value);
        const cachedLibraryRestored = value && localSourceMode === 'server'
          ? await restoreCachedServerLibrary(value)
          : false;
        // Native bookmarks are already persisted by the browser. Prepare that
        // local snapshot during prewarm too, before revealing the iframe.
        if (localSourceMode === 'browser') await refresh(value, {}, localSourceMode);
        reportInitialCacheChecked();
        // The hidden idle prewarm prepares the local view only. Network work
        // resumes when the user actually opens the sidebar.
        if (isBackgroundPrewarm) return;
        const initialLoad = localSourceMode === 'server'
          ? refresh(value, { silent: cachedLibraryRestored }, localSourceMode)
          : Promise.resolve();
        let activeSourceMode = localSourceMode;
        if (value && localSourceMode === 'server') {
          lastPreferenceSyncAtRef.current = Date.now();
          try {
            const preferences = await refreshSidebarPreferences(value);
            setLocale(preferences.language);
            activeSourceMode = sourceModeOverride ?? preferences.sourceMode;
            setSourceMode(activeSourceMode);
          } catch {
            // Keep the cached preference when the API is temporarily unavailable.
          }
        }
        await initialLoad;
        if (activeSourceMode !== localSourceMode) await refresh(value, {}, activeSourceMode);
      } catch (reason) {
        setLoading(false);
        setError(reason instanceof Error ? reason.message : '侧栏初始化失败');
      } finally {
        reportInitialCacheChecked();
      }
    })();
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => { refreshTab(); const tabs = getTabsApi(); tabs?.onActivated?.addListener(refreshTab); window.addEventListener('focus', refreshTab); return () => { tabs?.onActivated?.removeListener(refreshTab); window.removeEventListener('focus', refreshTab); }; }, [refreshTab]);
  useEffect(() => {
    // Mobile pages start visible. Do not let their automatic sync invalidate
    // an in-flight cache restore before the first local snapshot is committed.
    if (!initialCacheChecked || !sidebarSyncEnabled || (sourceMode === 'server' && !connection)) return;
    const syncIfVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (lastSyncedAt && Date.now() - lastSyncedAt.getTime() < AUTO_REFRESH_INTERVAL_MS) return;
      void refresh(connection, { silent: true }, sourceMode);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncIfVisible();
    };
    const interval = window.setInterval(syncIfVisible, AUTO_REFRESH_INTERVAL_MS);
    window.addEventListener('focus', syncIfVisible);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    syncIfVisible();
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncIfVisible);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [connection, initialCacheChecked, lastSyncedAt, refresh, sidebarSyncEnabled, sourceMode]);
  useEffect(() => {
    if (!initialCacheChecked || !sidebarSyncEnabled || !connection || sourceMode !== 'server') return;
    let cancelled = false;
    const syncPreferencesIfVisible = () => {
      if (document.visibilityState === 'hidden' || dragInProgressRef.current || orderSavingRef.current || modalMutationInFlightRef.current) return;
      const now = Date.now();
      if (now - lastPreferenceSyncAtRef.current < PREFERENCE_FOCUS_MIN_INTERVAL_MS) return;
      lastPreferenceSyncAtRef.current = now;
      void refreshSidebarPreferences(connection).then(async (preferences) => {
        if (cancelled || dragInProgressRef.current || orderSavingRef.current || modalMutationInFlightRef.current) return;
        setLocale(preferences.language);
        const override = await loadSidebarSourceModeOverride().catch(() => null);
        if (cancelled || dragInProgressRef.current || orderSavingRef.current || modalMutationInFlightRef.current) return;
        const preferredMode = override ?? preferences.sourceMode;
        if (preferredMode === sourceMode) return;
        setSourceMode(preferredMode);
        setTree(null);
        setLastSyncedAt(null);
        setIsShowingCachedLibrary(false);
        setIsCachedLibraryReadOnly(false);
        await refresh(connection, {}, preferredMode);
      }).catch(() => undefined);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncPreferencesIfVisible();
    };
    const interval = window.setInterval(syncPreferencesIfVisible, LANGUAGE_REFRESH_INTERVAL_MS);
    window.addEventListener('focus', syncPreferencesIfVisible);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', syncPreferencesIfVisible);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [connection, initialCacheChecked, refresh, sidebarSyncEnabled, sourceMode]);

  const nodes = useMemo(() => tree ? toNodes(tree) : [], [tree]);
  const bookmarkStats = useMemo(() => {
    const folderBookmarkCounts = new Map<string, number>();
    let folderCount = 0;
    const countIn = (items: BookmarkNode[]): number => {
      let total = 0;
      for (const item of items) {
        if (isFolder(item)) {
          folderCount += 1;
          const childCount = countIn(item.children ?? []);
          folderBookmarkCounts.set(item.id, childCount);
          total += childCount;
        } else total += 1;
      }
      return total;
    };
    const bookmarkCount = countIn(nodes);
    return { bookmarkCount, folderCount, folderBookmarkCounts };
  }, [nodes]);
  const folders = useMemo(() => collectFolders(nodes), [nodes]);
  const topLevelFolders = useMemo(() => new Set(nodes.filter(isFolder).map((node) => node.id)), [nodes]);
  const sortableNodes = useMemo(() => indexSortableNodes(nodes), [nodes]);
  const folderOptions = useMemo(() => flattenLibraryFolders(tree?.folders ?? []), [tree]);
  const visible = useMemo(() => flattenVisibleNodes(nodes, expanded), [nodes, expanded]);
  const results = useMemo(() => searchBookmarks(nodes, query), [nodes, query]);
  const allFoldersExpanded = useMemo(() => folderExpansionReady && folders.size > 0 && [...folders].every((folderId) => expanded.has(folderId)), [expanded, folderExpansionReady, folders]);
  const bulkFolderAction = allFoldersExpanded ? '收起全部' : '展开全部';
  const quickSaveSource = sourceMode === 'browser' ? 'browser' : JSON.stringify([connection?.serverUrl, connection?.loginIdentifier]);
  const cutNodeId = cutNode?.source === quickSaveSource ? cutNode.id : null;
  const contextNode = contextMenu ? findNode(nodes, contextMenu.nodeId) : undefined;
  useEffect(() => {
    if (cutNode && (cutNode.source !== quickSaveSource || !findNode(nodes, cutNode.id))) setCutNode(null);
  }, [cutNode, nodes, quickSaveSource]);
  useEffect(() => { setContextMenu(null); }, [modal, sidebarOpen, isThemeSettingsOpen, isShortcutSettingsOpen, query, quickSaveSource]);
  useEffect(() => { if (contextMenu && !contextNode) setContextMenu(null); }, [contextMenu, contextNode]);
  const currentSaved = useMemo(() => Boolean(activeTab && (tree?.bookmarks.some((item) => item.url === activeTab.url) || (quickSaveResult?.source === quickSaveSource && quickSaveResult.url === activeTab.url))), [activeTab?.url, tree, quickSaveResult, quickSaveSource]);
  useEffect(() => {
    expandedFoldersInitializedRef.current = false;
    folderExpansionSourceRef.current = null;
    setFolderExpansionReady(false);
    knownFoldersRef.current = new Set();
  }, [sourceMode]);
  useEffect(() => {
    if (!tree && expandedFoldersInitializedRef.current) {
      expandedFoldersInitializedRef.current = false;
      folderExpansionSourceRef.current = null;
      setFolderExpansionReady(false);
      knownFoldersRef.current = new Set();
    }
  }, [tree]);
  useEffect(() => {
    if (!folderExpansionPreferencesLoaded || !tree || expandedFoldersInitializedRef.current) return;
    const snapshot = folderExpansionSnapshotsRef.current[sourceMode];
    const next = restoreExpandedFolders(folders, topLevelFolders, snapshot);
    const nextSnapshot = {
      knownFolderIds: [...new Set([...snapshot.knownFolderIds, ...folders])],
      expandedFolderIds: [...next],
    };
    folderExpansionSnapshotsRef.current = { ...folderExpansionSnapshotsRef.current, [sourceMode]: nextSnapshot };
    void saveFolderExpansionSnapshot(sourceMode, nextSnapshot).catch(() => undefined);
    knownFoldersRef.current = new Set(folders);
    expandedFoldersInitializedRef.current = true;
    folderExpansionSourceRef.current = sourceMode;
    setExpanded(next);
    setFolderExpansionReady(true);
  }, [folderExpansionPreferencesLoaded, folders, sourceMode, topLevelFolders, tree]);
  useEffect(() => {
    if (!folderExpansionReady || !expandedFoldersInitializedRef.current || folderExpansionSourceRef.current !== sourceMode) return;
    const previouslyKnownFolders = knownFoldersRef.current;
    const nextKnownFolders = new Set(folders);
    const newFolderIds = [...folders].filter((folderId) => !previouslyKnownFolders.has(folderId));
    const removedFolders = [...previouslyKnownFolders].some((folderId) => !nextKnownFolders.has(folderId));
    knownFoldersRef.current = nextKnownFolders;
    if (!newFolderIds.length && !removedFolders) return;
    setExpanded((current) => {
      const next = new Set([...current].filter((folderId) => nextKnownFolders.has(folderId)));
      for (const folderId of newFolderIds) {
        if (topLevelFolders.has(folderId)) next.add(folderId);
      }
      return next;
    });
  }, [folderExpansionReady, folders, sourceMode, topLevelFolders]);
  useEffect(() => {
    if (!folderExpansionReady || !expandedFoldersInitializedRef.current || folderExpansionSourceRef.current !== sourceMode) return;
    const snapshot = {
      knownFolderIds: [...folders],
      expandedFolderIds: [...expanded].filter((folderId) => folders.has(folderId)),
    };
    folderExpansionSnapshotsRef.current = { ...folderExpansionSnapshotsRef.current, [sourceMode]: snapshot };
    void saveFolderExpansionSnapshot(sourceMode, snapshot).catch(() => undefined);
  }, [expanded, folderExpansionReady, folders, sourceMode]);
  const handleFolderToggle = useCallback((nodeId: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      if (folderExpansionSourceRef.current === sourceMode && expandedFoldersInitializedRef.current) {
        const snapshot = {
          knownFolderIds: [...folders],
          expandedFolderIds: [...next].filter((folderId) => folders.has(folderId)),
        };
        folderExpansionSnapshotsRef.current = { ...folderExpansionSnapshotsRef.current, [sourceMode]: snapshot };
        void saveFolderExpansionSnapshot(sourceMode, snapshot).catch(() => undefined);
      }
      return next;
    });
  }, [folders, sourceMode]);
  useEffect(() => {
    if (quickSaveFolder && !folderOptions.some((folder) => folder.id === quickSaveFolder)) setQuickSaveFolder('');
  }, [folderOptions, quickSaveFolder]);

  const perform = useCallback(async (serverOperation: (active: BackendConnection, snapshot: LibraryTree | null) => Promise<unknown>, browserOperation: () => Promise<unknown>, mutation?: ConfirmedMutation) => {
    if (modalMutationInFlightRef.current) return;
    if (busy || orderSavingRef.current || dragInProgressRef.current || quickSaveInFlightRef.current) {
      setModalError('正在完成另一项操作，请稍后再试');
      return;
    }
    if (sourceMode === 'server' && !connection) { setModal({ type: 'connect' }); return; }
    modalMutationInFlightRef.current = true;
    refreshSequenceRef.current += 1;
    refreshInFlightRef.current = null;
    setLoading(false);
    setBusy(true);
    setError(null);
    setModalError(null);
    let confirmed = false;
    try {
      let snapshot = tree;
      if (sourceMode === 'server' && isCachedLibraryReadOnly) {
        setModalStatus('正在读取最新书签，随后提交…');
        snapshot = await getLibrary(connection!);
        if (modal && 'nodeId' in modal && !findNode(toNodes(snapshot), modal.nodeId)) throw new Error('该书签或文件夹已不存在，请关闭弹窗并刷新列表');
        setTree(snapshot);
        setIsShowingCachedLibrary(false);
        setIsCachedLibraryReadOnly(false);
        setLastSyncedAt(new Date());
      }
      setModalStatus(null);
      if (sourceMode === 'browser') await browserOperation();
      else await serverOperation(connection!, snapshot);
      if (mutation && snapshot) {
        const nextTree = applyConfirmedMutation(snapshot, mutation);
        setTree(nextTree);
        setModal(null);
        setOrderFeedback({ message: mutation.type === 'delete' ? '已删除' : '已保存' });
        if (sourceMode === 'server') await saveCachedLibrary(connection!, nextTree).catch(() => undefined);
        confirmed = true;
      } else {
        await refresh(connection, { force: true }, sourceMode);
        setModal(null);
      }
    } catch (reason) {
      setModalError(reason instanceof Error ? reason.message : '操作失败，请重试');
    } finally {
      modalMutationInFlightRef.current = false;
      setBusy(false);
      setModalStatus(null);
      if (confirmed) void refresh(connection, { force: true, silent: true }, sourceMode);
    }
  }, [busy, connection, isCachedLibraryReadOnly, modal, refresh, sourceMode, tree]);

  const saveCurrentPage = async (folderId = quickSaveFolder || folderOptions[0]?.id || '') => {
    if (busy || modalMutationInFlightRef.current || quickSaveInFlightRef.current || orderSavingRef.current || dragInProgressRef.current || !activeTab || (sourceMode === 'server' && !connection)) return;
    quickSaveInFlightRef.current = true;
    refreshSequenceRef.current += 1;
    refreshInFlightRef.current = null;
    setQuickSaving(true);
    setBusy(true);
    setError(null);
    if (tree) setLoading(false);
    let created = false;
    try {
      const tab = await getActiveTab();
      setActiveTab(tab);
      if (!tab) throw new Error('当前页面不可收藏');
      if (tree?.bookmarks.some((bookmark) => bookmark.url === tab.url)) return;
      const value = { title: tab.title, url: tab.url, parentId: folderId || null };
      // Adding a bookmark does not depend on a fresh sibling snapshot. The
      // server/native API validates the folder even while cached data is shown.
      const node = sourceMode === 'browser'
        ? await createBrowserBookmark(value).then((bookmark) => ({ id: bookmark.id, title: bookmark.title, url: bookmark.url ?? value.url, parentId: bookmark.parentId ?? value.parentId, position: bookmark.index }))
        : (await createLibraryBookmark(connection!, value)).node;
      created = true;
      setQuickSaveResult({ source: quickSaveSource, url: tab.url });
      setSaveSuccessSequence((sequence) => sequence + 1);
      setQuickSaving(false);
      if (tree) {
        const nextTree = addCreatedBookmark(tree, node);
        setTree(nextTree);
        if (sourceMode === 'server') await saveCachedLibrary(connection!, nextTree).catch(() => undefined);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '收藏失败，请重试');
    } finally {
      quickSaveInFlightRef.current = false;
      setQuickSaving(false);
      setBusy(false);
      if (created) void refresh(connection, { force: true, silent: true }, sourceMode);
    }
  };

  const handleDragActive = useCallback((active: boolean) => {
    dragInProgressRef.current = active;
    if (active) {
      // A refresh that started before the gesture must not replace its snapshot.
      refreshSequenceRef.current += 1;
      refreshInFlightRef.current = null;
    }
  }, []);
  const moveDraggedBookmark = async (id: string, parentId: string | null) => {
    if (!tree || loading || busy || orderSavingRef.current || (sourceMode === 'server' && (!connection || isCachedLibraryReadOnly))) return;
    if (!planBookmarkMove(sortableNodes, folders, id, parentId, false)) return;
    orderSavingRef.current = true;
    refreshSequenceRef.current += 1;
    refreshInFlightRef.current = null;
    setBusy(true);
    setError(null);
    setOrderFeedback({ message: '正在移动书签…' });
    try {
      if (sourceMode === 'browser') await moveBrowserNode(id, parentId);
      else await moveLibraryNode(connection!, id, parentId);
      const nextTree = sourceMode === 'browser' ? await getBrowserLibrary() : await getLibrary(connection!);
      if (nextTree.bookmarks.find((bookmark) => bookmark.id === id)?.parentId !== parentId) throw new Error('移动未确认，请刷新后重试');
      setTree(nextTree);
      setSelectedNodeId(id);
      setLastSyncedAt(new Date());
      setIsShowingCachedLibrary(false);
      setIsCachedLibraryReadOnly(false);
      if (sourceMode === 'server') await saveCachedLibrary(connection!, nextTree).catch(() => undefined);
      if (parentId && !expanded.has(parentId)) handleFolderToggle(parentId);
      setOrderFeedback({ message: '书签已移动' });
    } catch (reason) {
      await refresh(connection, { force: true, silent: true }, sourceMode);
      setError(reason instanceof Error ? reason.message : '书签移动失败，请重试');
      setOrderFeedback({ message: '移动未确认，请刷新后重试', failed: true });
    } finally {
      orderSavingRef.current = false;
      setBusy(false);
    }
  };
  const pasteCutNode = async (parentId: string) => {
    if (!cutNodeId || !tree || loading || busy || modalMutationInFlightRef.current || orderSavingRef.current || dragInProgressRef.current || quickSaveInFlightRef.current
      || (sourceMode === 'server' && !connection) || !planClipboardMove(nodes, cutNodeId, parentId)) return;
    orderSavingRef.current = true;
    refreshSequenceRef.current += 1;
    refreshInFlightRef.current = null;
    setBusy(true);
    setError(null);
    setOrderFeedback({ message: '正在粘贴…' });
    let moved = false;
    try {
      const snapshot = sourceMode === 'browser' ? await getBrowserLibrary() : await getLibrary(connection!);
      const currentNodes = toNodes(snapshot);
      if (!planClipboardMove(currentNodes, cutNodeId, parentId)) throw new Error('书签或目标文件夹已变化，请刷新后重新剪切');
      const node = findNode(currentNodes, cutNodeId)!;
      if (sourceMode === 'browser') await moveBrowserNode(cutNodeId, parentId);
      else await moveLibraryNode(connection!, cutNodeId, parentId);
      moved = true;
      const nextTree = applyConfirmedMutation(snapshot, { type: 'edit', id: cutNodeId, title: node.title, url: node.url, parentId });
      setTree(nextTree);
      setCutNode(null);
      setSelectedNodeId(cutNodeId);
      setExpanded((current) => new Set([...current, parentId]));
      setLastSyncedAt(new Date());
      setIsShowingCachedLibrary(false);
      setIsCachedLibraryReadOnly(false);
      setOrderFeedback({ message: '已粘贴' });
      if (sourceMode === 'server') await saveCachedLibrary(connection!, nextTree).catch(() => undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '粘贴失败，请重试');
      setOrderFeedback({ message: '粘贴失败，请重试', failed: true });
    } finally {
      orderSavingRef.current = false;
      setBusy(false);
      if (moved) void refresh(connection, { force: true, silent: true }, sourceMode);
    }
  };
  const reorderNode = async (id: string, targetId: string, placement: NodePlacement) => {
    if (!tree || loading || busy || orderSavingRef.current || (sourceMode === 'server' && (!connection || isCachedLibraryReadOnly))) return;
    const order = planNodeOrder(nodes, id, targetId, placement);
    if (!order) {
      const source = sortableNodes.get(id);
      const target = sortableNodes.get(targetId);
      if (!source?.url || !target?.url || source.parentId === target.parentId) return;
      orderSavingRef.current = true;
      refreshSequenceRef.current += 1;
      refreshInFlightRef.current = null;
      setBusy(true);
      setError(null);
      setOrderFeedback({ message: '正在移动书签…' });
      try {
        if (sourceMode === 'browser') await placeBrowserBookmark(id, targetId, placement);
        else await placeLibraryBookmark(connection!, id, targetId, placement);
        const nextTree = sourceMode === 'browser' ? await getBrowserLibrary() : await getLibrary(connection!);
        if (nextTree.bookmarks.find((bookmark) => bookmark.id === id)?.parentId !== target.parentId) throw new Error('移动未确认，请刷新后重试');
        setTree(nextTree);
        setSelectedNodeId(id);
        setLastSyncedAt(new Date());
        if (sourceMode === 'server') await saveCachedLibrary(connection!, nextTree).catch(() => undefined);
        setOrderFeedback({ message: '书签已移动' });
      } catch (reason) {
        await refresh(connection, { force: true, silent: true }, sourceMode);
        setError(reason instanceof Error ? reason.message : '书签移动失败，请重试');
        setOrderFeedback({ message: '移动未确认，请刷新后重试', failed: true });
      } finally { orderSavingRef.current = false; setBusy(false); }
      return;
    }
    const previousTree = tree;
    const nextTree = applyNodeOrder(tree, order);
    orderSavingRef.current = true;
    refreshSequenceRef.current += 1;
    refreshInFlightRef.current = null;
    setBusy(true);
    setError(null);
    setOrderFeedback({ message: '正在保存顺序…' });
    setTree(nextTree);
    try {
      if (sourceMode === 'browser') {
        await saveBrowserNodeOrder(order);
        setTree(await getBrowserLibrary());
      } else {
        await saveLibraryNodeOrder(connection!, order);
        const savedTree = await getLibrary(connection!);
        const saved = findNodeSiblings(toNodes(savedTree), id);
        if (!saved || saved.parentId !== order.parentId || saved.nodes.length !== order.siblingIds.length
          || saved.nodes.some((node, index) => node.id !== order.siblingIds[index])) throw new Error('服务器保存的顺序与拖放位置不一致，请刷新后重试');
        setTree(savedTree);
        await saveCachedLibrary(connection!, savedTree).catch(() => undefined);
      }
      setLastSyncedAt(new Date());
      setOrderFeedback({ message: '顺序已保存' });
    } catch (reason) {
      setTree(previousTree);
      // Native bookmark writes are not transactional. Re-read their actual
      // state on failure; also recover a cloud order changed in another client.
      await refresh(connection, { force: true, silent: true }, sourceMode);
      setError(reason instanceof Error ? reason.message : '排序保存失败，请刷新后重试');
      setOrderFeedback({ message: sourceMode === 'browser' ? '排序未完成，请刷新后重试' : '排序未确认，请刷新后重试', failed: true });
    } finally {
      orderSavingRef.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!orderFeedback || busy || orderFeedback.failed) return;
    const timer = window.setTimeout(() => setOrderFeedback(null), 2500);
    return () => window.clearTimeout(timer);
  }, [orderFeedback, busy]);

  const submitEditor = (value: Editor) => perform(async (active, snapshot) => {
    const node = modal && 'nodeId' in modal ? findNode(snapshot ? toNodes(snapshot) : nodes, modal.nodeId) : undefined;
    const parentId = value.parentId || null;
    if (modal?.type === 'create') {
      if (value.kind === 'folder') await createLibraryFolder(active, { title: value.title.trim(), parentId });
      else await createLibraryBookmark(active, { title: value.title.trim(), url: value.url.trim(), parentId });
    } else if (modal?.type === 'edit') {
      if (!node) throw new Error('该书签或文件夹已不存在，请关闭弹窗并刷新列表');
      await updateLibraryNode(active, node.id, { title: value.title.trim(), ...(node.url ? { url: value.url.trim() } : {}) });
      if ((node.parentId ?? '') !== (parentId ?? '')) await moveLibraryNode(active, node.id, parentId);
    }
  }, async () => {
    const node = modal && 'nodeId' in modal ? findNode(nodes, modal.nodeId) : undefined;
    const parentId = value.parentId || null;
    if (modal?.type === 'create') {
      if (value.kind === 'folder') await createBrowserFolder({ title: value.title.trim(), parentId });
      else await createBrowserBookmark({ title: value.title.trim(), url: value.url.trim(), parentId });
    } else if (modal?.type === 'edit') {
      if (!node) throw new Error('该书签或文件夹已不存在，请关闭弹窗并刷新列表');
      await updateBrowserNode(node.id, { title: value.title.trim(), ...(node.url ? { url: value.url.trim() } : {}) });
      if ((node.parentId ?? '') !== (parentId ?? '')) await moveBrowserNode(node.id, parentId);
    }
  }, modal?.type === 'edit' ? { type: 'edit', id: modal.nodeId, title: value.title.trim(), url: value.url.trim(), parentId: value.parentId || null } : undefined);

  const toggleCompactToolbar = () => {
    setCompactToolbar((current) => {
      const next = !current;
      void saveCompactToolbar(next);
      return next;
    });
  };

  const selectSourceMode = async (nextMode: SidebarSourceMode) => {
    if (nextMode === 'server' && isAndroid && document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select, [contenteditable]')) document.activeElement.blur();
    if (sourceMode === nextMode) {
      if (nextMode === 'server') setModal({ type: 'connect' });
      return;
    }
    refreshSequenceRef.current += 1;
    refreshInFlightRef.current = null;
    try {
      await saveSidebarSourceModeOverride(nextMode);
      setError(null);
      setOrderFeedback(null);
      setQuery('');
      setQuickSaveFolder('');
      setSelectedNodeId(null);
      setTree(null);
      setLastSyncedAt(null);
      setIsShowingCachedLibrary(false);
      setIsCachedLibraryReadOnly(false);
      setExpanded(new Set());
      knownFoldersRef.current = new Set();
      expandedFoldersInitializedRef.current = false;
      setSourceMode(nextMode);
      if (nextMode === 'server' && !connection) setModal({ type: 'connect' });
      setLoading(true);
      const cachedLibraryRestored = nextMode === 'server' && connection
        ? await restoreCachedServerLibrary(connection)
        : false;
      await refresh(connection, { silent: cachedLibraryRestored }, nextMode);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存书签来源失败');
    }
  };

  const isBrowserSource = sourceMode === 'browser';
  const needsServerConnection = !isBrowserSource && !connection;
  const sourceLabel = isBrowserSource ? '浏览器' : '服务器';
  const contextActionsEnabled = !loading && !busy && !modal && !isThemeSettingsOpen && !isShortcutSettingsOpen && !needsServerConnection;
  const orderingEnabled = contextActionsEnabled && !contextMenu && (isBrowserSource || !isCachedLibraryReadOnly);
  const closeContextMenu = useCallback((restoreFocus = false) => {
    setContextMenu(null);
    if (restoreFocus && contextMenu?.trigger.isConnected) contextMenu.trigger.focus({ preventScroll: true });
  }, [contextMenu]);
  const openContextMenu = (target: EventTarget, x = 0, y = 0) => {
    if (!(target instanceof Element) || !contextActionsEnabled || dragInProgressRef.current || orderSavingRef.current || modalMutationInFlightRef.current || quickSaveInFlightRef.current) return;
    const row = target.closest<HTMLElement>('[data-node-id]');
    const nodeId = row?.dataset.nodeId;
    if (!row || !nodeId || !findNode(nodes, nodeId)) { setContextMenu(null); return; }
    const trigger = target.closest<HTMLElement>('button') ?? row.querySelector<HTMLElement>('.bookmark-title, .result-main') ?? row;
    const bounds = trigger.getBoundingClientRect();
    setSelectedNodeId(nodeId);
    setContextMenu({ nodeId, x: x || bounds.left + 12, y: y || bounds.bottom, trigger });
  };
  const handleContextAction = (action: BookmarkContextAction) => {
    if (!contextNode || !contextActionsEnabled) return;
    if (action === 'open-all' && isFolder(contextNode)) {
      const urls = collectBookmarkUrls(contextNode.children ?? []);
      if (!urls.length || folderOpeningRef.current) return;
      folderOpeningRef.current = true;
      setBusy(true);
      setError(null);
      setOrderFeedback({ message: '正在打开所有书签…' });
      void openBookmarks(urls).then(({ opened, failed }) => {
        const message = failed ? `已打开 ${opened} 个书签，${failed} 个打开失败` : `已打开 ${opened} 个书签`;
        setOrderFeedback({ message, failed: failed > 0 });
        if (failed) setError(message);
      }).catch(() => {
        setError('无法批量打开书签，请重试');
        setOrderFeedback({ message: '无法批量打开书签，请重试', failed: true });
      }).finally(() => { folderOpeningRef.current = false; setBusy(false); });
    } else if (action === 'create-folder' && isFolder(contextNode)) {
      setExpanded((current) => new Set([...current, contextNode.id]));
      setModal({ type: 'create', kind: 'folder', parentId: contextNode.id });
    } else if (action === 'paste' && isFolder(contextNode)) void pasteCutNode(contextNode.id);
    else if (!contextNode.systemRoot) {
      if (action === 'rename' && isFolder(contextNode)) setModal({ type: 'rename', nodeId: contextNode.id });
      if (action === 'delete') setModal({ type: 'delete', nodeId: contextNode.id });
      if (action === 'cut') {
        setCutNode({ id: contextNode.id, source: quickSaveSource });
        setOrderFeedback({ message: '已剪切，请在目标文件夹中粘贴' });
      }
    }
  };

  const handleOpenBookmark = useCallback(async (url: string) => {
    try {
      await openBookmark(url);
    } catch {
      setError('无法打开书签，请重试');
    }
  }, []);

  const handleSearchShortcut = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!sidebarOpen || !query.trim() || needsServerConnection || modal || isThemeSettingsOpen || isShortcutSettingsOpen || event.defaultPrevented) return;
    const index = getSearchShortcutIndex(event.nativeEvent, searchShortcutsReady ? searchShortcuts : null);
    if (index === null) return;
    event.preventDefault();
    event.stopPropagation();
    const result = results[index];
    if (event.repeat || searchOpeningRef.current || !result?.node.url) return;
    searchOpeningRef.current = true;
    void handleOpenBookmark(result.node.url).finally(() => { searchOpeningRef.current = false; });
  };

  useEffect(() => {
    if (!sidebarOpen || needsServerConnection || modal || isThemeSettingsOpen || isShortcutSettingsOpen || searchFocusRequest === 0) return;
    if (!pendingSearchFocusRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const input = searchInputRef.current;
      if (!pendingSearchFocusRef.current || !input || input.disabled) return;
      pendingSearchFocusRef.current = false;
      input.focus({ preventScroll: true });
      input.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [sidebarOpen, searchFocusRequest, needsServerConnection, modal, isThemeSettingsOpen, isShortcutSettingsOpen]);

  return <SidebarUiLocalization locale={locale}><main className={`app-shell self-hosted-library app-theme--${themePreferences.theme} ${isMobilePage ? 'mobile-page' : ''} ${keyboardOpen ? 'keyboard-open' : ''} ${compactToolbar && !isMobilePage ? 'is-compact-toolbar' : ''}`} style={{ '--sidebar-theme-text-color': themePreferences.customTextColor, '--sidebar-theme-background-image': themePreferences.backgroundImage ? `url("${themePreferences.backgroundImage}")` : 'none', '--sidebar-theme-surface-opacity': (100 - themePreferences.customBackgroundTransparency) / 100 } as React.CSSProperties}>
    <header className="topbar"><div className="brand-lockup"><div className="brand-mark"><img alt="WOTTY BOOKMARK" className="brand-logo-img" src="/logo.webp" /></div><div><div className="brand-title">书签库</div><div className="brand-subtitle">wotty · bookmark library</div></div></div><div className="topbar-actions"><div aria-label="书签来源" className="source-mode-switch" role="group"><button aria-pressed={isBrowserSource} className={`source-mode-option ${isBrowserSource ? 'is-active' : ''}`} disabled={loading || busy} onClick={() => void selectSourceMode('browser')} title="切换到本地书签" type="button"><Laptop size={13} /><span>本地</span></button><button aria-pressed={!isBrowserSource} className={`source-mode-option ${!isBrowserSource ? 'is-active' : ''} ${connection ? 'has-connection' : ''}`} disabled={loading || busy} onClick={() => void selectSourceMode('server')} title={connection ? '云端书签设置' : '切换到云端书签'} type="button"><Cloud size={13} /><span>云端</span>{connection && <i aria-label="已连接" className="source-mode-status-dot" />}</button></div><button aria-expanded={isThemeSettingsOpen} aria-haspopup="dialog" aria-label="主题设置" className={`theme-settings-button ${isThemeSettingsOpen ? 'is-active' : ''}`} onClick={() => { setIsShortcutSettingsOpen(false); setIsThemeSettingsOpen((open) => !open); }} title="主题设置" type="button"><Palette size={15} /></button>{!isMobilePage && <button aria-label={compactToolbar ? '展开工具区' : '收起工具区'} aria-pressed={compactToolbar} className="compact-toolbar-button" onClick={toggleCompactToolbar} title={compactToolbar ? '展开工具区' : '收起工具区'} type="button">{compactToolbar ? <PanelTopOpen size={15} /> : <LayoutPanelTop size={15} />}</button>}{isMobilePage && <button aria-label="关闭书签库" className="mobile-close-button" onClick={() => void closeMobilePage().catch(() => setError('无法关闭书签库'))} title="关闭书签库" type="button"><X size={17} /></button>}</div></header>
    <div className="sidebar-tools">
      <div className="auxiliary-toolbar">
      <div className="quick-access-module">
      <div className="search-shell"><Search size={16} /><input aria-describedby={query.trim() ? 'search-shortcut-hint' : undefined} aria-label={`搜索${sourceLabel}书签`} disabled={needsServerConnection} onChange={(event) => setQuery(event.target.value)} onKeyDown={handleSearchShortcut} placeholder="搜索书签或网址" ref={searchInputRef} type="search" value={query} />{query && <button aria-label="清除搜索" className="icon-button" onClick={() => setQuery('')} type="button"><X size={14} /></button>}<button aria-expanded={isShortcutSettingsOpen} aria-haspopup="dialog" aria-label="快捷键设置" className={`icon-button search-shortcut-settings-button ${isShortcutSettingsOpen ? 'is-active' : ''}`} disabled={!searchShortcutsReady} onClick={() => { setIsThemeSettingsOpen(false); setIsShortcutSettingsOpen((open) => !open); }} title="快捷键设置" type="button"><Keyboard size={16} /></button></div>
      {query.trim() && <p className="search-shortcut-hint" id="search-shortcut-hint"><kbd data-i18n-skip>Enter</kbd><span>打开第一项</span>{searchShortcutsReady && <><span aria-hidden="true">·</span><kbd data-i18n-skip>{formatSearchShortcut(searchShortcuts)}</kbd><span>打开前 9 项</span></>}</p>}
      <section className={`quick-save-card ${!activeTab || needsServerConnection ? 'is-disabled' : ''}`} title="选择文件夹后立即收藏当前页">
        <div className="quick-save-actions">
          <FolderPickerDropdown
            ariaLabel="选择文件夹并收藏当前页"
            compact
            disabled={!activeTab || needsServerConnection || currentSaved || busy}
            onChange={(folderId) => { setQuickSaveFolder(folderId); void saveCurrentPage(folderId); }}
            onCreateSubfolder={contextActionsEnabled ? (parentId) => {
              setExpanded((current) => new Set([...current, parentId]));
              setModal({ type: 'create', kind: 'folder', parentId });
            } : undefined}
            options={folderOptions}
            value={quickSaveFolder || folderOptions[0]?.id || ''}
          />
          <button aria-busy={quickSaving} className={`save-current-button ${currentSaved ? 'is-saved' : ''}`} disabled={!activeTab || needsServerConnection || currentSaved || busy} title={activeTab?.title ?? '当前页面不可收藏'} onClick={() => void saveCurrentPage()} type="button"><SaveBookmarkIcon saved={currentSaved} saving={quickSaving} successSequence={saveSuccessSequence} /><span aria-live="polite">{quickSaving ? '正在收藏…' : currentSaved ? '已收藏' : '收藏当前页'}</span></button>
        </div>
      </section>
      </div>
      </div>
      <div className="section-heading">
        <div className="library-title-actions">
          <h1>{query.trim() ? '搜索结果' : '目录'}</h1>
          <button aria-label={bulkFolderAction} className="new-bookmark-button expand-all-button" disabled={!folderExpansionReady || folders.size === 0} onClick={() => setExpanded(allFoldersExpanded ? new Set<string>() : new Set(folders))} title={bulkFolderAction} type="button">
            {allFoldersExpanded ? <ListChevronsDownUp size={14} /> : <ListChevronsUpDown size={14} />}
            <span>{bulkFolderAction}</span>
          </button>
        </div>
        <div className="heading-actions"><button className="new-bookmark-button" disabled={needsServerConnection} onClick={() => setModal({ type: 'create', kind: 'folder' })} type="button"><Folder size={15} />文件夹</button><button className="new-bookmark-button primary" disabled={needsServerConnection} onClick={() => setModal({ type: 'create', kind: 'bookmark' })} type="button"><Plus size={15} />新增</button></div>
      </div>
    </div>
    <FaviconProvider connection={isBrowserSource ? null : connection} revision={lastSyncedAt?.getTime() ?? 0}>
    <section className="workspace" onContextMenu={(event) => { event.preventDefault(); openContextMenu(event.target, event.clientX, event.clientY); }} onKeyDown={(event) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); event.stopPropagation(); openContextMenu(event.target); }
      if (event.key === 'Escape' && cutNodeId && !contextMenu) { event.preventDefault(); event.stopPropagation(); setCutNode(null); setOrderFeedback(null); }
    }} ref={workspaceRef}>
      {needsServerConnection ? <Disconnected onConnect={() => setModal({ type: 'connect' })} />
        : error && !tree ? <Failure message={error} onRetry={() => void refresh()} />
        : loading && !tree ? <Loading sourceMode={sourceMode} />
        : query.trim() ? <VirtualSearchList cutNodeId={cutNodeId} onOpen={handleOpenBookmark} onMove={(nodeId) => setModal({ type: 'move', nodeId })} loadFavicons={sidebarOpen} onDelete={(nodeId) => setModal({ type: 'delete', nodeId })} onEdit={(nodeId) => setModal({ type: 'edit', nodeId })} results={results} shortcuts={searchShortcutsReady ? searchShortcuts : null} sourceMode={sourceMode} workspaceRef={workspaceRef} />
        : visible.length ? <VirtualBookmarkList cutNodeId={cutNodeId} onOpen={handleOpenBookmark} ordering={{ container: workspaceRef, enabled: orderingEnabled, entries: sortableNodes, folders, onActiveChange: handleDragActive, onMove: (id, parentId) => { void moveDraggedBookmark(id, parentId); }, onDrop: (id, targetId, placement) => { void reorderNode(id, targetId, placement); } }} expanded={expanded} folderBookmarkCounts={bookmarkStats.folderBookmarkCounts} loadFavicons={sidebarOpen} onDelete={(nodeId) => setModal({ type: 'delete', nodeId })} onEdit={(nodeId) => setModal({ type: 'edit', nodeId })} onMove={(nodeId) => setModal({ type: 'move', nodeId })} onSelect={setSelectedNodeId} onToggle={handleFolderToggle} selectedNodeId={selectedNodeId} visible={visible} workspaceRef={workspaceRef} />
        : <Empty onCreate={() => setModal({ type: 'create', kind: 'bookmark' })} sourceMode={sourceMode} />}
      {error && tree && <p className="inline-error">{error}</p>}
    </section>
    </FaviconProvider>
    <footer className="app-footer">
      <div className="library-meta"><span>{bookmarkStats.bookmarkCount} 个书签</span><span className="meta-separator">·</span><span>{bookmarkStats.folderCount} 个文件夹</span><span role="status" className={`sync-time ${isShowingCachedLibrary ? 'is-cached' : ''} ${orderFeedback ? 'has-order-feedback' : ''} ${orderFeedback?.failed ? 'order-save-error' : ''}`} title={orderFeedback?.failed ? error ?? orderFeedback.message : orderFeedback?.message ?? (isBrowserSource ? '当前读取浏览器原生书签' : isShowingCachedLibrary ? '当前显示上次保存的云端书签；刷新成功后可编辑' : '侧边栏每 10 秒自动同步一次，重新聚焦时会立即同步')}>{orderFeedback?.message ?? (isBrowserSource ? '浏览器书签' : isShowingCachedLibrary ? `本地缓存 · ${formatSyncTime(lastSyncedAt)}` : formatSyncTime(lastSyncedAt))}</span><span className="meta-spacer" /><button className="refresh-button" disabled={needsServerConnection || loading || busy} onClick={() => { setOrderFeedback(null); void refresh(); }} type="button"><RefreshCw className={loading ? 'spin' : ''} size={13} />刷新</button></div>
      <BackToTopButton workspaceRef={workspaceRef} />
    </footer>
    {contextMenu && contextNode && <BookmarkContextMenu canPaste={Boolean(cutNodeId && planClipboardMove(nodes, cutNodeId, contextNode.id))} disabled={!contextActionsEnabled} node={contextNode} onAction={handleContextAction} onClose={closeContextMenu} target={contextMenu} />}
    {isThemeSettingsOpen && <ThemeSettingsPanel onChange={updateThemePreferences} onClose={() => setIsThemeSettingsOpen(false)} preferences={themePreferences} />}
    {isShortcutSettingsOpen && <SearchShortcutSettings onClose={closeShortcutSettings} onSave={async (preferences) => {
      await saveSearchShortcuts(preferences);
      setSearchShortcuts(preferences);
      closeShortcutSettings();
    }} preferences={searchShortcuts} />}
    {modal?.type === 'connect' && <ConnectionModal busy={busy} connection={connection} isShowingCachedLibrary={isShowingCachedLibrary} onClose={() => setModal(null)} onConnect={(serverUrl, code) => { setBusy(true); setError(null); void connectToBackend(serverUrl, code).then(async (next) => { setConnection(next); setModal(null); let nextMode = sourceMode; try { const preferences = await refreshSidebarPreferences(next); setLocale(preferences.language); const override = await loadSidebarSourceModeOverride(); nextMode = override ?? preferences.sourceMode; setSourceMode(nextMode); } catch { /* 使用当前缓存模式，连接仍可继续 */ } const cachedLibraryRestored = nextMode === 'server' ? await restoreCachedServerLibrary(next) : false; await refresh(next, { silent: cachedLibraryRestored }, nextMode); }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : '连接失败')).finally(() => setBusy(false)); }} onDisconnect={() => { setBusy(true); void clearBackendConnection().then(() => { setConnection(null); setTree(null); setIsShowingCachedLibrary(false); setIsCachedLibraryReadOnly(false); setLastSyncedAt(null); setModal(null); }).finally(() => setBusy(false)); }} />}
    {modal?.type === 'create' && <EditorModal busy={busy} error={modalError} status={modalStatus} initial={{ kind: modal.kind, parentId: modal.parentId ?? '' }} nodes={nodes} onClose={() => setModal(null)} onSubmit={submitEditor} sourceMode={sourceMode} />}
    {modal?.type === 'edit' && <EditorModal busy={busy} error={modalError} status={modalStatus} node={findNode(nodes, modal.nodeId)} nodes={nodes} onClose={() => setModal(null)} onSubmit={submitEditor} sourceMode={sourceMode} />}
    {modal?.type === 'rename' && <EditorModal busy={busy} error={modalError} status={modalStatus} node={findNode(nodes, modal.nodeId)} nodes={nodes} onClose={() => setModal(null)} onSubmit={(value) => perform((active) => updateLibraryNode(active, modal.nodeId, { title: value.title.trim() }), () => updateBrowserNode(modal.nodeId, { title: value.title.trim() }), { type: 'rename', id: modal.nodeId, title: value.title.trim() })} renameOnly sourceMode={sourceMode} />}
    {modal?.type === 'move' && <MoveModal busy={busy} error={modalError} status={modalStatus} node={findNode(nodes, modal.nodeId)} nodes={nodes} onClose={() => setModal(null)} onSubmit={(parentId) => perform((active) => moveLibraryNode(active, modal.nodeId, parentId || null), () => moveBrowserNode(modal.nodeId, parentId || null))} sourceMode={sourceMode} />}
    {modal?.type === 'delete' && <DeleteModal busy={busy} error={modalError} status={modalStatus} node={findNode(nodes, modal.nodeId)} onClose={() => setModal(null)} onConfirm={() => perform((active) => deleteLibraryNode(active, modal.nodeId), () => deleteBrowserNode(modal.nodeId), { type: 'delete', id: modal.nodeId })} sourceMode={sourceMode} />}
  </main></SidebarUiLocalization>;
}

function VirtualBookmarkList({ cutNodeId, ordering, visible, expanded, folderBookmarkCounts, selectedNodeId, loadFavicons, onToggle, onSelect, onEdit, onMove, onDelete, onOpen, workspaceRef }: { cutNodeId: string | null; ordering: Parameters<typeof useBookmarkDrag>[0]; visible: FlatBookmarkNode[]; expanded: Set<string>; folderBookmarkCounts: ReadonlyMap<string, number>; selectedNodeId: string | null; loadFavicons: boolean; onToggle: (nodeId: string) => void; onSelect: (nodeId: string) => void; onOpen: (url: string) => void; onEdit: (nodeId: string) => void; onMove: (nodeId: string) => void; onDelete: (nodeId: string) => void; workspaceRef: React.RefObject<HTMLElement | null> }) {
  const { listRef, scrollTop, viewportHeight } = useWorkspaceVirtualScroll(workspaceRef);
  const drag = useBookmarkDrag(ordering);
  const draggedNode = drag ? ordering.entries.get(drag.id) : undefined;
  const preview = useMemo(() => drag ? previewNodeOrder(visible, drag.id, drag.previewDrop) : { rows: visible, gapIndex: -1, depth: 0 }, [visible, drag?.id, drag?.previewDrop?.targetId, drag?.previewDrop?.placement]);
  const gapExtra = drag ? BOOKMARK_TREE_ROW_HEIGHT / 2 : 0;
  const win = getVirtualWindow(preview.rows.length, Math.max(0, scrollTop - gapExtra), viewportHeight + gapExtra, BOOKMARK_TREE_ROW_HEIGHT, 8);
  const slice = preview.rows.slice(win.start, win.end);
  const originalIndices = useMemo(() => new Map(visible.map((node, index) => [node.id, index])), [visible]);
  const rendered = slice.flatMap((node, index) => node ? [{ node, dragSource: false, offset: (win.start + index) * BOOKMARK_TREE_ROW_HEIGHT + (preview.gapIndex >= 0 && win.start + index > preview.gapIndex ? gapExtra : 0) }] : []);
  const sourceIndex = drag ? originalIndices.get(drag.id) : undefined;
  if (sourceIndex !== undefined) {
    // Touch events keep their original target for the whole gesture. Preserve
    // that keyed DOM node, including when the virtual window scrolls past it.
    const index = rendered.findIndex(({ node }) => originalIndices.get(node.id)! > sourceIndex);
    rendered.splice(index < 0 ? rendered.length : index, 0, { node: visible[sourceIndex]!, dragSource: true, offset: sourceIndex * BOOKMARK_TREE_ROW_HEIGHT });
  }

  return (
    <>
    <div className={`bookmark-list ${drag?.previewDrop ? 'is-previewing-order' : ''}`} ref={listRef} style={{ height: `${win.totalSize + gapExtra}px` }}>
      {rendered.map(({ node, dragSource, offset }) => (
        <NodeRow
          cut={cutNodeId === node.id}
          bookmarkCount={folderBookmarkCounts.get(node.id) ?? 0}
          expanded={expanded.has(node.id)}
          key={node.id}
          loadFavicons={loadFavicons}
          node={node}
          canReorder={ordering.enabled && ordering.entries.has(node.id)}
          dragSource={dragSource}
          rowOffset={offset}
          dropPlacement={drag?.drop?.targetId === node.id && drag.drop.placement === 'inside' ? 'inside' : undefined}
          previousId={ordering.enabled ? ordering.entries.get(node.id)?.previousId : undefined}
          nextId={ordering.enabled ? ordering.entries.get(node.id)?.nextId : undefined}
          onReorder={ordering.enabled ? ordering.onDrop : undefined}
          onSelect={onSelect}
          selected={selectedNodeId === node.id}
          onDelete={onDelete}
          onEdit={onEdit}
          onMove={onMove}
          onOpen={onOpen}
          onToggle={onToggle}
        />
      ))}
      {drag && preview.gapIndex >= 0 && <div aria-hidden="true" className="bookmark-drop-gap" style={{ '--depth': preview.depth, transform: `translate3d(0, ${preview.gapIndex * BOOKMARK_TREE_ROW_HEIGHT}px, 0)` } as React.CSSProperties} />}
    </div>
    <span className="visually-hidden" id="bookmark-order-hint">按住右侧拖动柄调整顺序，书签拖到文件夹中央可移入</span>
    <span className="visually-hidden" role="status">{drag ? (drag.drop?.placement === 'inside' ? '松手移入目录，按 Escape 取消' : drag.drop ? '松手保存顺序，按 Escape 取消' : draggedNode?.url ? '拖到书签前后排序，或拖到目录移动' : '拖到同级条目前后调整文件夹顺序') : ''}</span>
    {drag && draggedNode && createPortal(<div aria-hidden="true" data-i18n-skip className={`bookmark-row ${draggedNode.url ? 'bookmark-item-row' : 'bookmark-folder-row'} bookmark-drag-preview`} style={{
      '--depth': drag.depth,
      width: drag.width,
      height: drag.height,
      transform: `translate3d(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px, 0)`,
    } as React.CSSProperties}>
      <div className="bookmark-row-main">
        <span className="folder-toggle-spacer" />
        <span className={`node-icon ${draggedNode.url ? '' : 'folder-color'}`}>{draggedNode.url ? <Favicon enabled={false} url={draggedNode.url} /> : <span className="folder-icon-card">{expanded.has(drag.id) ? <FolderOpen size={15} /> : <Folder size={15} />}</span>}</span>
        <span className="bookmark-title">{draggedNode.title}</span>
        {!draggedNode.url && <span className="folder-count-badge">{folderBookmarkCounts.get(drag.id) ?? 0}</span>}
        <span className="bookmark-actions"><span className="row-more-button"><MoreHorizontal size={16} /></span></span>
      </div>
    </div>, ordering.container.current?.closest('.app-shell') ?? document.body)}
    </>
  );
}

function VirtualSearchList({ cutNodeId, results, loadFavicons, onEdit, onMove, onDelete, onOpen, sourceMode, shortcuts, workspaceRef }: { cutNodeId: string | null; results: ReturnType<typeof searchBookmarks>; loadFavicons: boolean; onOpen: (url: string) => void; onEdit: (id: string) => void; onMove: (id: string) => void; onDelete: (id: string) => void; sourceMode: SidebarSourceMode; shortcuts: SearchShortcuts | null; workspaceRef: React.RefObject<HTMLElement | null> }) {
  const { listRef, scrollTop, viewportHeight } = useWorkspaceVirtualScroll(workspaceRef, results.length > 0);
  if (!results.length) {
    return <div className="no-results"><strong>没有匹配的{sourceMode === 'browser' ? '浏览器' : '服务器'}书签</strong><span>换一个关键词试试。</span></div>;
  }
  const win = getVirtualWindow(results.length, scrollTop, viewportHeight, SEARCH_ROW_HEIGHT, 8);
  const slice = results.slice(win.start, win.end);
  const bottomPadding = Math.max(0, win.totalSize - win.offset - (slice.length * SEARCH_ROW_HEIGHT));

  return (
    <div className="search-results" ref={listRef} style={{ paddingTop: `${win.offset}px`, paddingBottom: `${bottomPadding}px` }}>
      {slice.map(({ node, breadcrumb }, sliceIndex) => {
        const number = win.start + sliceIndex + 1;
        return <SearchResultRow breadcrumb={breadcrumb} cut={cutNodeId === node.id} key={node.id} loadFavicons={loadFavicons} node={node} number={number} onDelete={onDelete} onEdit={onEdit} onMove={onMove} onOpen={onOpen} shortcuts={shortcuts} />;
      })}
    </div>
  );
}

const SearchResultRow = memo(function SearchResultRow({ breadcrumb, cut, loadFavicons, node, number, onDelete, onEdit, onMove, onOpen, shortcuts }: { breadcrumb: string[]; cut: boolean; loadFavicons: boolean; node: ReturnType<typeof searchBookmarks>[number]['node']; number: number; onOpen: (url: string) => void; onEdit: (id: string) => void; onMove: (id: string) => void; onDelete: (id: string) => void; shortcuts: SearchShortcuts | null }) {
  return (
    <div className={`search-result ${cut ? 'is-cut' : ''}`} data-node-id={node.id}>
      <button aria-keyshortcuts={[number === 1 ? 'Enter' : '', shortcuts && number <= 9 ? searchShortcutAriaLabel(shortcuts, number) : ''].filter(Boolean).join(' ') || undefined} className="result-main" onClick={() => node.url && onOpen(node.url)} type="button">
        {shortcuts && (number <= 9
          ? <kbd aria-hidden="true" className="search-result-number" data-i18n-skip title={formatSearchShortcut(shortcuts, String(number))}>{number}</kbd>
          : <span aria-hidden="true" className="search-result-number-placeholder" />)}
        <Favicon enabled={loadFavicons} url={node.url!} />
        <span className="result-copy">
          <strong>{node.title}</strong>
          <span>{hostname(node.url!)}</span>
          <em>{breadcrumb.join(' / ') || '收藏夹栏'}</em>
        </span>
      </button>
      <BookmarkActionsMenu onEdit={() => onEdit(node.id)} onMove={() => onMove(node.id)} onDelete={() => onDelete(node.id)} />
    </div>
  );
});

const NodeRow = memo(function NodeRow({ cut, canReorder, dragSource, rowOffset, dropPlacement, previousId, nextId, onReorder, node, bookmarkCount, expanded, selected, loadFavicons, onSelect, onToggle, onOpen, onEdit, onMove, onDelete }: { cut: boolean; canReorder: boolean; dragSource: boolean; rowOffset: number; dropPlacement?: 'inside'; previousId?: string; nextId?: string; onReorder?: (nodeId: string, targetId: string, placement: 'before' | 'after') => void; node: FlatBookmarkNode; bookmarkCount: number; expanded: boolean; selected: boolean; loadFavicons: boolean; onSelect: (nodeId: string) => void; onToggle: (nodeId: string) => void; onOpen: (url: string) => void; onEdit: (nodeId: string) => void; onMove: (nodeId: string) => void; onDelete: (nodeId: string) => void }) {
  const folder = isFolder(node);
  const depth = node.depth;
  const tooltip = folder ? (node.title || '未命名') : `${node.title || '未命名'}\n${node.url || ''}`;
  const activateRow = () => {
    onSelect(node.id);
    if (folder) onToggle(node.id);
    else if (node.url) onOpen(node.url);
  };
  const handleRowMainClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('button, .bookmark-actions, .drag-handle')) return;
    activateRow();
  };

  return (
    <div
      className={`bookmark-row ${folder ? 'bookmark-folder-row' : 'bookmark-item-row'} ${selected ? 'is-selected' : ''} ${cut ? 'is-cut' : ''} ${dragSource ? 'is-drag-origin' : ''}`}
      data-node-id={dragSource ? undefined : node.id}
      data-sortable={canReorder && !dragSource}
      data-drop-placement={dropPlacement}
      data-depth={depth}
      style={{ '--depth': depth, transform: `translate3d(0, ${rowOffset}px, 0)` } as React.CSSProperties}
    >
      <div className="bookmark-row-main" onClick={handleRowMainClick} title={tooltip}>
        {folder ? (
          <button aria-expanded={expanded} aria-label={`${expanded ? '收起' : '展开'}文件夹 ${node.title}`} className="folder-toggle" onClick={() => { onSelect(node.id); onToggle(node.id); }} type="button">
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="folder-toggle-spacer" />
        )}
        <span className={`node-icon ${folder ? 'folder-color' : ''}`}>
          {folder ? (
            <span className="folder-icon-card">
              {expanded ? <FolderOpen size={15} /> : <Folder size={15} />}
            </span>
          ) : (
            <Favicon enabled={loadFavicons} url={node.url!} />
          )}
        </span>
        <button
          aria-describedby={canReorder ? 'bookmark-order-hint' : undefined}
          className="bookmark-title"
          onClick={activateRow}
          type="button"
        >
          {node.title || '未命名'}
        </button>
        {folder && (
          <span aria-label={`${bookmarkCount} 个书签`} className="folder-count-badge">
            {bookmarkCount}
          </span>
        )}
        {canReorder && <span aria-hidden="true" className="drag-handle" title="拖动排序"><GripVertical size={14} /></span>}
        {!node.systemRoot && <BookmarkActionsMenu onEdit={() => onEdit(node.id)} onMove={() => onMove(node.id)} onDelete={() => onDelete(node.id)} order={onReorder ? {
          onUp: previousId ? () => onReorder(node.id, previousId, 'before') : undefined,
          onDown: nextId ? () => onReorder(node.id, nextId, 'after') : undefined,
        } : undefined} />}
      </div>
    </div>
  );
});
function Loading({ sourceMode }: { sourceMode: SidebarSourceMode }) { return <div className="loading-state"><LoaderCircle className="spin" size={24} /><span>正在读取{sourceMode === 'browser' ? '浏览器书签' : '服务器书签库'}…</span></div>; }
function Disconnected({ onConnect }: { onConnect: () => void }) { return <div className="empty-state"><div className="empty-orbit"><Server size={23} /></div><strong>连接你的服务器书签库</strong><span>连接后，这里只显示服务器中的书签，不会访问浏览器原生书签。</span><button onClick={onConnect} type="button"><LogIn size={14} /> 连接服务器</button></div>; }
function Failure({ message, onRetry }: { message: string; onRetry: () => void }) { return <div className="error-state"><strong>书签库暂时不可用</strong><span>{message}</span><button onClick={onRetry} type="button">重新连接</button></div>; }
function Empty({ onCreate, sourceMode }: { onCreate: () => void; sourceMode: SidebarSourceMode }) { return <div className="empty-state"><div className="empty-orbit"><Bookmark size={23} /></div><strong>书签库还是空的</strong><span>在当前页点击“收藏”，或手动添加第一条{sourceMode === 'browser' ? '浏览器' : '服务器'}书签。</span><button onClick={onCreate} type="button"><Plus size={14} /> 新增书签</button></div>; }
function Frame({ title, children, onClose, className = '', busy = false, error, status }: { title: string; children: React.ReactNode; onClose: () => void; className?: string; busy?: boolean; error?: string | null; status?: string | null }) {
  const titleId = useId();
  return <div className="modal-backdrop"><section aria-busy={busy} aria-labelledby={titleId} aria-modal="true" className={`modal-card ${className}`} onKeyDown={(event) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || (event.target instanceof Element && event.target.closest('.folder-picker.is-open'))) return;
    event.preventDefault();
    event.stopPropagation();
    if (!busy) onClose();
  }} role="dialog"><header className="modal-header"><div><p className="section-kicker">SERVER LIBRARY</p><h2 id={titleId}>{title}</h2></div><button aria-label="关闭" className="modal-close" disabled={busy} onClick={onClose} type="button"><X size={16} /></button></header>{error && <p className="modal-message modal-error" role="alert">{error}</p>}{status && <p className="modal-message" role="status">{status}</p>}{children}</section></div>;
}
function connectedLibraryUrl(serverUrl: string): string | null {
  try {
    const url = new URL(serverUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/library`;
    return url.toString();
  } catch {
    return null;
  }
}

function ConnectionModal({ busy, connection, isShowingCachedLibrary, onClose, onConnect, onDisconnect }: { busy: boolean; connection: BackendConnection | null; isShowingCachedLibrary: boolean; onClose: () => void; onConnect: (serverUrl: string, code: string) => void; onDisconnect: () => void }) {
  const [serverUrl, setServerUrl] = useState('');
  const [code, setCode] = useState('');
  const [openError, setOpenError] = useState('');
  const libraryUrl = connection ? connectedLibraryUrl(connection.serverUrl) : null;

  return <Frame className="connection-modal" onClose={onClose} title={connection ? '服务器已连接' : '连接服务器'}>{connection ? <>
    <div className="connection-content">
      <div className="connection-status-card"><Server size={20} /><strong>服务器书签库已启用</strong></div>
      <dl className="connection-details"><div><dt>服务器地址</dt><dd>{libraryUrl ? connection.serverUrl : '连接地址无效'}</dd></div><div><dt>账号</dt><dd>{connection.loginIdentifier}</dd></div></dl>
      {isShowingCachedLibrary && <p className="connection-cache-note">当前显示本地缓存；云端刷新成功后才能确认服务器中的书签。</p>}
      <p className="connection-help">侧边栏收藏会直接保存到这台服务器。请在对应后台登录同一账号管理书签。</p>
      <button className="primary-button connection-library-button" disabled={!libraryUrl || busy} onClick={() => { if (libraryUrl) void openBookmark(libraryUrl).catch(() => setOpenError('无法打开管理后台，请检查浏览器权限')); }} type="button"><ExternalLink size={13} />打开对应后台的书签库</button>
      {openError && <p className="connection-error">{openError}</p>}
    </div>
    <div className="modal-actions connection-modal-actions"><button className="secondary-button" onClick={onClose} type="button">关闭</button><button className="danger-button" disabled={busy} onClick={onDisconnect} type="button">断开连接</button></div>
  </> : <>
    <form className="editor-form" id="sidebar-connection-form" onSubmit={(event) => { event.preventDefault(); onConnect(serverUrl, code); }}>
      <p className="connection-help">用管理后台生成的一次性设备码连接；无需 WebDAV 密码。</p>
      <label className="field-label">API 地址<input autoFocus={!isMobilePage && !isAndroid} onChange={(event) => setServerUrl(event.target.value)} placeholder="https://bookmark.example.com" required type="url" value={serverUrl} /></label>
      <label className="field-label">一次性设备码<input onChange={(event) => setCode(event.target.value)} placeholder="bv_..." required value={code} /></label>
    </form>
    <div className="modal-actions connection-modal-actions"><button className="secondary-button" onClick={onClose} type="button">取消</button><button className="primary-button" disabled={busy} form="sidebar-connection-form" type="submit">{busy ? '连接中…' : '连接服务器'}</button></div>
  </>}</Frame>;
}
function EditorModal({ busy, error, status, node, initial, nodes, onClose, onSubmit, sourceMode, renameOnly = false }: { busy: boolean; error: string | null; status: string | null; node?: BookmarkNode; initial?: Partial<Editor>; nodes: BookmarkNode[]; onClose: () => void; onSubmit: (value: Editor) => void; sourceMode: SidebarSourceMode; renameOnly?: boolean }) {
  const formId = useId();
  const [value, setValue] = useState<Editor>({
    kind: node ? (node.url ? 'bookmark' : 'folder') : initial?.kind ?? 'bookmark',
    title: node?.title ?? '',
    url: node?.url ?? '',
    parentId: node?.parentId ?? initial?.parentId ?? nodes[0]?.id ?? '',
  });
  const choices = getFolderOptions(nodes, node && isFolder(node) ? node.id : undefined);
  return (
    <Frame busy={busy} error={error} onClose={onClose} status={status} title={renameOnly ? '重命名文件夹' : node ? `编辑${sourceMode === 'browser' ? '浏览器' : '服务器'}书签` : value.kind === 'folder' ? '新建文件夹' : `新建${sourceMode === 'browser' ? '浏览器' : '服务器'}书签`}>
      <form className="editor-form" id={formId} onSubmit={(event) => { event.preventDefault(); if (!busy) onSubmit(value); }}>
        <label className="field-label">
          名称
          <input autoFocus disabled={busy} onChange={(event) => setValue({ ...value, title: event.target.value })} required value={value.title} />
        </label>
        {value.kind === 'bookmark' && (
          <label className="field-label">
            网址
            <input disabled={busy} onChange={(event) => setValue({ ...value, url: event.target.value })} placeholder="https://example.com" required type="url" value={value.url} />
          </label>
        )}
        {!renameOnly && <label className="field-label">
          保存到
          <FolderPickerDropdown
            disabled={busy}
            onChange={(parentId) => setValue({ ...value, parentId })}
            options={choices}
            value={value.parentId}
          />
        </label>}
      </form>
      <div className="modal-actions modal-footer">
        <button className="secondary-button" disabled={busy} onClick={onClose} type="button">取消</button>
        <button aria-busy={busy} className="primary-button" disabled={busy || !value.title.trim() || (value.kind === 'bookmark' && !value.url.trim())} form={formId} type="submit">{busy ? '保存中…' : renameOnly ? '保存' : `保存到${sourceMode === 'browser' ? '浏览器' : '服务器'}`}</button>
      </div>
    </Frame>
  );
}

function MoveModal({ busy, error, status, node, nodes, onClose, onSubmit, sourceMode }: { busy: boolean; error: string | null; status: string | null; node?: BookmarkNode; nodes: BookmarkNode[]; onClose: () => void; onSubmit: (parent: string) => void; sourceMode: SidebarSourceMode }) {
  if (!node) return null;
  const choices = getFolderOptions(nodes, isFolder(node) ? node.id : undefined);
  const [parent, setParent] = useState(node.parentId ?? nodes[0]?.id ?? '');
  return (
    <Frame busy={busy} error={error} onClose={onClose} status={status} title={`移动${sourceMode === 'browser' ? '浏览器' : '服务器'}书签`}>
      <form className="editor-form" onSubmit={(event) => { event.preventDefault(); onSubmit(parent); }}>
        <label className="field-label">
          目标文件夹
          <FolderPickerDropdown
            disabled={busy}
            onChange={setParent}
            options={choices}
            value={parent}
          />
        </label>
        <div className="modal-actions">
          <button className="secondary-button" disabled={busy} onClick={onClose} type="button">取消</button>
          <button className="primary-button" disabled={busy} type="submit">{busy ? '移动中…' : '移动'}</button>
        </div>
      </form>
    </Frame>
  );
}
function DeleteModal({ busy, error, status, node, onClose, onConfirm, sourceMode }: { busy: boolean; error: string | null; status: string | null; node?: BookmarkNode; onClose: () => void; onConfirm: () => void; sourceMode: SidebarSourceMode }) {
  if (!node) return null;
  return <Frame busy={busy} error={error} onClose={onClose} status={status} title={node.url ? '删除书签？' : '删除文件夹？'}>
    <div className="delete-content"><Trash2 size={20} /><p>{sourceMode === 'browser' ? <>将 <strong>{node.title}</strong> 从浏览器书签中删除。{node.url ? '' : '文件夹中的内容也会一并删除。'}</> : <>将 <strong>{node.title}</strong> 移入服务器书签库回收站。{node.url ? '' : '文件夹中的内容也会一并移入。'}</>}</p></div>
    <div className="modal-actions modal-footer"><button className="secondary-button" disabled={busy} onClick={onClose} type="button">取消</button><button aria-busy={busy} className="danger-button" disabled={busy} onClick={onConfirm} type="button">{busy ? '删除中…' : sourceMode === 'browser' ? '删除' : '移入回收站'}</button></div>
  </Frame>;
}
export default App;
