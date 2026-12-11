import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clipboard, Edit3, ExternalLink, Folder, FolderOpen, FolderPlus, Folders, GripVertical, Home, ImageDown, LayoutGrid, Link2, List, LoaderCircle, RefreshCw, Scissors, Search, Trash2, X } from './icons'
import type { ReactElement, DragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as api from './api'
import { createCategoryOrderSaveQueue } from './category-order-save-queue'
import { calculateExplorerSelection, getExplorerBookmarkList, getExplorerFolderList, getExplorerNavigationState } from './category-explorer'
import { getChangedNodeOrderGroups, getExplorerNodeList, moveSelectedNodesOneStep, placeExplorerNodeAtTarget, replaceExplorerNodeOrder } from './category-order'
import { calculateBookmarkSelection, canMoveBookmarksToFolder, descendantFolderIds, findFolderParentId, flattenFolders as flattenBookmarkFolders, getBookmarkDragPayload, groupBookmarksByFolder, resolveDraggedBookmarkIds, ROOT_BOOKMARK_GROUP_ID, visibleBookmarkGroups, type BookmarkSelectionModifiers, type FlatBookmarkFolder } from './bookmark-tree'
import { reuseUnchangedCategoryTree, toCategoryTree } from './category-library'
import { LibrarySiteIcon } from './LibrarySiteIcon'
import { ExplorerBookmarkItem, type ExplorerBookmarkHandlers } from './ExplorerBookmarkItem'
import { createExplorerSelectionStore } from './explorer-selection-store'
import { AdminToast, confirmAdminAction, dismissAdminToast, notifyAdminError, showAdminToast } from './admin-prompts'
import { getVariableVirtualWindow } from './virtual-list'
import { LIBRARY_UPDATED_EVENT } from './library-events'
import { useModalDialog } from './use-modal-dialog'
import { useExplorerMarquee } from './use-explorer-marquee'
import { getLibraryFaviconOrigin } from './library-favicon'
import type { IconRefreshProgress } from './refresh-library-icons'
import { LibraryIconDialog, type IconFetchScope } from './LibraryIconDialog'
import type { Locale } from './i18n'

type Props = {
  token: string
  language?: Locale
  requestedFolderId?: string | null
  onFolderChange?: (folderId: string | null) => void
}

type DragState = {
  kind: 'bookmarks'
  ids: string[]
  sourceFolderIds: Set<string>
} | {
  kind: 'folder'
  folderId: string
  title: string
  sourceParentId: string | null
  invalidTargetIds: Set<string>
} | null

type ContextMenuState = {
  x: number
  y: number
  folder: api.BookmarkFolder | null
  bookmark?: api.BookmarkItem
} | null

type CutFolderState = {
  folderId: string
  title: string
  sourceParentId: string | null
} | null

type FolderModalState = {
  type: 'rename' | 'create'
  folderId?: string
  title: string
  parentId?: string | null
} | null

type BookmarkDropTarget = { id: string; placement: 'before' | 'after' } | null
type FolderSortTarget = { sourceId: string; targetId: string; placement: 'before' | 'after'; parentId: string | null } | null
type SortDirection = 'up' | 'down'
type FolderSelectionSource = 'left' | 'right'
type SortHoldSession = {
  tree: api.BookmarkTree
  selectedIds: Set<string>
  pointerId: number
  delayTimer: number | null
  repeatTimer: number | null
  removeListeners: () => void
}

type FolderSortHoldSession = SortHoldSession

const EMPTY_FOLDERS: api.BookmarkFolder[] = []
const EMPTY_BOOKMARK_IDS: string[] = []
const EMPTY_FOLDER_IDS = new Set<string>()
const ROOT_FOLDER_DROP_ID = '__tree_root__'

function findFolderPath(folders: api.BookmarkFolder[], targetId: string, currentPath: api.BookmarkFolder[] = []): api.BookmarkFolder[] | null {
  for (const folder of folders) {
    const path = [...currentPath, folder]
    if (folder.id === targetId) return path
    const match = findFolderPath(folder.children, targetId, path)
    if (match) return match
  }
  return null
}

export function CategoryManagementPage({ token, language = 'zh-CN', requestedFolderId = null, onFolderChange }: Props) {
  const explorerInitializedRef = useRef(requestedFolderId !== null)
  const lastRequestedFolderRef = useRef(requestedFolderId)
  const [tree, setTree] = useState<api.BookmarkTree | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [iconProgress, setIconProgress] = useState<IconRefreshProgress | null>(null)
  const [iconDialogOpen, setIconDialogOpen] = useState(false)
  const [iconDialog, setIconDialog] = useState<{ key: number; initialScope: string; single?: api.BookmarkItem[]; autoStart?: boolean } | null>(null)
  const iconDialogSequence = useRef(0)
  const [moving, setMoving] = useState(false)
  const [orderEditing, setOrderEditing] = useState(false)
  const [sortHolding, setSortHolding] = useState<SortDirection | null>(null)
  const [folderSortHolding, setFolderSortHolding] = useState<SortDirection | null>(null)
  const [query, setQuery] = useState('')
  const [selectedFolderId, setSelectedFolderId] = useState(requestedFolderId ?? 'all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectedFolderIds, setSelectedFolderIds] = useState<Set<string>>(new Set())
  const [folderSelectionParentId, setFolderSelectionParentId] = useState<string | null>(null)
  const [folderSelectionSource, setFolderSelectionSource] = useState<FolderSelectionSource | null>(null)
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState<DragState>(null)
  const [dropFolderId, setDropFolderId] = useState<string | null>(null)
  const [folderSortTarget, setFolderSortTarget] = useState<FolderSortTarget>(null)
  const [bookmarkDropTarget, setBookmarkDropTarget] = useState<BookmarkDropTarget>(null)
  const [explorerBookmarkDropTarget, setExplorerBookmarkDropTarget] = useState<BookmarkDropTarget>(null)
  const [currentExplorerFolderId, setCurrentExplorerFolderId] = useState<string | null>(requestedFolderId)
  const [folderLayoutMode, setFolderLayoutMode] = useState<'grid' | 'list'>(() => { try { return localStorage.getItem('bookmark-vault.category-view.v1') === 'list' ? 'list' : 'grid' } catch { return 'grid' } })
  const [mobilePanel, setMobilePanel] = useState<'bookmarks' | 'folders'>(requestedFolderId ? 'folders' : 'bookmarks')
  useEffect(() => { try { localStorage.setItem('bookmark-vault.category-view.v1', folderLayoutMode) } catch { /* Optional preference. */ } }, [folderLayoutMode])
  const [folderFilterQuery, setFolderFilterQuery] = useState('')
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null)
  const [cutFolder, setCutFolder] = useState<CutFolderState>(null)
  const [cutBookmark, setCutBookmark] = useState<api.BookmarkItem | null>(null)
  const cutTitle = cutBookmark?.title || cutBookmark?.url || cutFolder?.title
  const [folderModal, setFolderModal] = useState<FolderModalState>(null)
  const [modalInputTitle, setModalInputTitle] = useState('')
  const folderDialogRef = useModalDialog<HTMLDivElement>(folderModal !== null, () => { if (!moving) setFolderModal(null) })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null)
  const [explorerSelectionAnchorId, setExplorerSelectionAnchorId] = useState<string | null>(null)
  const mutationInFlightRef = useRef(false)
  const folderSortInFlightRef = useRef(false)
  const dragInProgressRef = useRef(false)
  const marqueeInProgressRef = useRef(false)
  const loadRequestRef = useRef(0)
  const sortHoldRef = useRef<SortHoldSession | null>(null)
  const folderSortHoldRef = useRef<FolderSortHoldSession | null>(null)
  const explorerContentRef = useRef<HTMLDivElement>(null)
  const explorerBreadcrumbsRef = useRef<HTMLDivElement>(null)
  const explorerScrollPositions = useRef(new Map<string, number>())
  const explorerScrollKey = JSON.stringify([currentExplorerFolderId, folderLayoutMode, folderFilterQuery])
  useLayoutEffect(() => {
    const container = explorerContentRef.current
    if (container) container.scrollTop = explorerScrollPositions.current.get(explorerScrollKey) ?? 0
  }, [explorerScrollKey, loading])
  useLayoutEffect(() => {
    const breadcrumbs = explorerBreadcrumbsRef.current
    if (breadcrumbs) breadcrumbs.scrollLeft = breadcrumbs.scrollWidth
  }, [currentExplorerFolderId, loading])
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const contextMenuTriggerRef = useRef<HTMLElement | null>(null)
  const aliveRef = useRef(true)
  const pendingSortSaveRef = useRef(false)
  const actionInFlightRef = useRef(false)

  const load = useCallback(async (showRefreshing = false) => {
    const requestId = ++loadRequestRef.current
    if (showRefreshing) setRefreshing(true)
    setError('')
    try {
      const library = await api.getLibrary(token)
      if (requestId !== loadRequestRef.current) return
      if (dragInProgressRef.current || marqueeInProgressRef.current || pendingSortSaveRef.current) return
      const nextTree = toCategoryTree(library)
      setTree(current => reuseUnchangedCategoryTree(current, nextTree))
      if (!explorerInitializedRef.current) {
        const bar = nextTree.folders.find((folder) => folder.systemRoot === 'bookmark_bar')
        if (bar) { setCurrentExplorerFolderId(bar.id); explorerInitializedRef.current = true }
      }
      setSelectedIds((current) => new Set([...current].filter((id) => nextTree.bookmarks.some((bookmark) => bookmark.id === id))))
      const liveFolderIds = new Set(flattenBookmarkFolders(nextTree.folders).map((folder) => folder.id))
      setCutBookmark((current) => current && nextTree.bookmarks.some((bookmark) => bookmark.id === current.id) ? current : null)
      setCutFolder((current) => current && liveFolderIds.has(current.folderId) ? current : null)
      setSelectedFolderIds((current) => new Set([...current].filter((id) => liveFolderIds.has(id))))
      setSelectionAnchorId((current) => current && nextTree.bookmarks.some((bookmark) => bookmark.id === current) ? current : null)
    } catch (requestError) {
      if (requestId === loadRequestRef.current) setError(readableError(requestError, '服务器书签库读取失败'))
    } finally {
      if (requestId === loadRequestRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [token])

  const orderQueue = useMemo(() => createCategoryOrderSaveQueue({
    save: (groups) => api.setLibraryNodeOrder(token, groups),
    onPending: (pending) => {
      pendingSortSaveRef.current = pending
      mutationInFlightRef.current = pending
      if (pending) { loadRequestRef.current++; dismissAdminToast() }
      if (aliveRef.current) { setMoving(pending); setOrderEditing(pending) }
    },
    onSaved: (groups) => {
      if (aliveRef.current) showAdminToast('已保存选中项目的顺序', {
        tone: 'success', title: '已完成', onUndo: () => undoNodeOrder(groups, '项目'),
      })
    },
    onError: (requestError) => {
      cancelOrderHolds()
      mutationInFlightRef.current = true
      setMoving(true)
      void load().then(() => {
        if (aliveRef.current) setError(readableError(requestError, '排序保存失败，请刷新后重试'))
      }).finally(() => {
        mutationInFlightRef.current = false
        if (aliveRef.current) setMoving(false)
      })
    },
  }), [token, load])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (lastRequestedFolderRef.current === requestedFolderId) return
    lastRequestedFolderRef.current = requestedFolderId
    // Internal navigation already updated the explorer before updating the URL.
    if (requestedFolderId === currentExplorerFolderId) return
    explorerInitializedRef.current = true
    setCurrentExplorerFolderId(requestedFolderId)
    setSelectedFolderId(requestedFolderId ?? 'all')
    setQuery('')
    setFolderFilterQuery('')
    setFolderSortTarget(null)
    setSelectedIds(new Set())
    setSelectedFolderIds(new Set())
    setExplorerSelectionAnchorId(null)
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    if (requestedFolderId) setMobilePanel('folders')
  }, [requestedFolderId, currentExplorerFolderId])

  useEffect(() => {
    if (tree && currentExplorerFolderId && !findFolder(tree.folders, currentExplorerFolderId)) navigateTo(null)
  }, [tree, currentExplorerFolderId])

  useEffect(() => {
    aliveRef.current = true
    orderQueue.activate()
    const flush = () => { cancelOrderHolds(); void orderQueue.flush() }
    window.addEventListener('pagehide', flush)
    return () => {
      aliveRef.current = false
      window.removeEventListener('pagehide', flush)
      cancelOrderHolds()
      void orderQueue.dispose()
    }
  }, [orderQueue])

  useEffect(() => {
    const refreshSilently = () => {
      if (document.visibilityState === 'visible' && !dragInProgressRef.current && !marqueeInProgressRef.current && !mutationInFlightRef.current && !folderSortInFlightRef.current && !pendingSortSaveRef.current) void load()
    }
    window.addEventListener('focus', refreshSilently)
    window.addEventListener(LIBRARY_UPDATED_EVENT, refreshSilently)
    document.addEventListener('visibilitychange', refreshSilently)
    const interval = window.setInterval(refreshSilently, 10_000)
    return () => {
      window.removeEventListener('focus', refreshSilently)
      window.removeEventListener(LIBRARY_UPDATED_EVENT, refreshSilently)
      document.removeEventListener('visibilitychange', refreshSilently)
      window.clearInterval(interval)
    }
  }, [load])

  useLayoutEffect(() => {
    const menu = contextMenuRef.current
    if (!contextMenu || !menu) return
    menu.style.left = `${Math.max(8, Math.min(contextMenu.x, window.innerWidth - menu.offsetWidth - 8))}px`
    menu.style.top = `${Math.max(8, Math.min(contextMenu.y, window.innerHeight - menu.offsetHeight - 8))}px`
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [contextMenu])

  useEffect(() => {
    if (!contextMenu) return
    // A scroll event queued before the right-click must not close the new menu.
    const scrollPositions = new Map<Element, { top: number; left: number }>()
    for (let element = contextMenuTriggerRef.current; element; element = element.parentElement) {
      scrollPositions.set(element, { top: element.scrollTop, left: element.scrollLeft })
    }
    const windowPosition = { x: window.scrollX, y: window.scrollY }
    const handleOutsideClick = (e: Event) => {
      const target = e.target as HTMLElement | null
      if (target && target.closest?.('.explorer-context-menu')) return
      setContextMenu(null)
    }
    const handleScroll = (event: Event) => {
      if (event.target === document) {
        if (window.scrollX !== windowPosition.x || window.scrollY !== windowPosition.y) setContextMenu(null)
        return
      }
      if (!(event.target instanceof Element)) return
      const previous = scrollPositions.get(event.target)
      if (previous && (previous.top !== event.target.scrollTop || previous.left !== event.target.scrollLeft)) setContextMenu(null)
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null)
        const trigger = contextMenuTriggerRef.current
        const focusTarget = trigger?.matches('button, input, a, [tabindex]') ? trigger : trigger?.querySelector<HTMLElement>('input, button, a')
        focusTarget?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [contextMenu])

  const selectedFolder = useMemo(() => {
    if (!tree || selectedFolderId === 'all') return null
    return findFolder(tree.folders, selectedFolderId)
  }, [tree, selectedFolderId])
  const folderIds = useMemo(() => selectedFolder ? new Set(descendantFolderIds(selectedFolder)) : null, [selectedFolder])
  const normalizedQuery = useMemo(() => query.trim().toLowerCase(), [query])
  const visibleBookmarks = useMemo(() => (tree?.bookmarks ?? []).filter((bookmark) => {
    const inFolder = !folderIds || (bookmark.parentId ? folderIds.has(bookmark.parentId) : false)
    const searchable = `${bookmark.title} ${bookmark.url} ${bookmark.folderPath}`.toLowerCase()
    return inFolder && (!normalizedQuery || searchable.includes(normalizedQuery))
  }), [folderIds, normalizedQuery, tree])
  const canRefreshIcons = (tree?.bookmarks ?? []).some(bookmark => getLibraryFaviconOrigin(bookmark.url) !== null)
  const iconDialogScopes = useMemo<IconFetchScope[]>(() => [
    ...(iconDialog?.single ? [{ id: 'single', label: '当前书签', bookmarks: iconDialog.single }] : []),
    { id: 'selected', label: '选中书签', bookmarks: (tree?.bookmarks ?? []).filter(bookmark => selectedIds.has(bookmark.id)) },
    { id: 'current', label: '当前列表', bookmarks: visibleBookmarks },
    { id: 'all', label: '全部书签', bookmarks: tree?.bookmarks ?? [] },
  ], [iconDialog?.single, selectedIds, tree, visibleBookmarks])
  function openIconDialog(bookmark?: api.BookmarkItem) {
    setContextMenu(null)
    if (!iconProgress) setIconDialog({ key: ++iconDialogSequence.current, initialScope: bookmark ? 'single' : selectedIds.size ? 'selected' : visibleBookmarks.length ? 'current' : 'all', ...(bookmark ? { single: [bookmark], autoStart: true } : {}) })
    setIconDialogOpen(true)
  }

  const allFolders = tree?.folders ?? EMPTY_FOLDERS
  const bookmarkBarId = allFolders.find((folder) => folder.systemRoot === 'bookmark_bar')?.id ?? null
  const flatFolders = useMemo(() => flattenBookmarkFolders(allFolders), [allFolders])
  const bookmarkGroups = useMemo(() => groupBookmarksByFolder(visibleBookmarks, allFolders, !normalizedQuery, folderIds), [allFolders, visibleBookmarks, normalizedQuery, folderIds])
  const displayedBookmarkGroups = useMemo(() => normalizedQuery ? bookmarkGroups : visibleBookmarkGroups(bookmarkGroups, allFolders, collapsedGroupIds), [allFolders, bookmarkGroups, collapsedGroupIds, normalizedQuery])
  const draggedIds = drag?.kind === 'bookmarks' ? drag.ids : EMPTY_BOOKMARK_IDS
  const ready = Boolean(tree)
  const visibleFolderIds = useMemo(() => new Set(displayedBookmarkGroups.map((group) => group.id)), [displayedBookmarkGroups])
  const selectedVisibleFolderIds = useMemo(() => new Set([...selectedFolderIds].filter((id) => visibleFolderIds.has(id))), [selectedFolderIds, visibleFolderIds])
  const sortableSelectedIds = useMemo(() => {
    const visibleIds = new Set(visibleBookmarks.map((bookmark) => bookmark.id))
    const activeSelection = sortHoldRef.current?.selectedIds ?? selectedIds
    return new Set([...activeSelection].filter((id) => visibleIds.has(id)))
  }, [visibleBookmarks, selectedIds, tree])
  const displayedSelectedIds = sortHoldRef.current?.selectedIds ?? selectedIds
  const folderSortParentId = folderSelectionParentId
  const folderSortBlocked = folderSelectionSource === 'right' ? Boolean(folderFilterQuery.trim()) : Boolean(normalizedQuery)
  const sortableOrderIds = useMemo(() => {
    if (folderSelectionSource === 'right' && tree) {
      return new Set(getExplorerNodeList(tree, currentExplorerFolderId)
        .filter((node) => 'url' in node ? selectedIds.has(node.id) : !node.systemRoot && selectedFolderIds.has(node.id))
        .map((node) => node.id))
    }
    return new Set([...selectedFolderIds].filter((id) =>
      findFolderParentId(allFolders, id) === folderSortParentId && visibleFolderIds.has(id),
    ))
  }, [allFolders, currentExplorerFolderId, folderSelectionSource, folderSortParentId, selectedFolderIds, selectedIds, tree, visibleFolderIds])
  const canMoveFolderUp = !folderSortBlocked && sortableOrderIds.size > 0 && Boolean(tree && moveSelectedNodesOneStep(tree, sortableOrderIds, 'up').changedParentIds.size)
  const canMoveFolderDown = !folderSortBlocked && sortableOrderIds.size > 0 && Boolean(tree && moveSelectedNodesOneStep(tree, sortableOrderIds, 'down').changedParentIds.size)
  const canMoveUp = !normalizedQuery && sortableSelectedIds.size > 0 && Boolean(tree && moveSelectedNodesOneStep(tree, sortableSelectedIds, 'up').changedParentIds.size)
  const canMoveDown = !normalizedQuery && sortableSelectedIds.size > 0 && Boolean(tree && moveSelectedNodesOneStep(tree, sortableSelectedIds, 'down').changedParentIds.size)
  const sortingBlocked = moving && !orderEditing
  const canStartSortUp = !sortingBlocked && canMoveUp
  const canStartSortDown = !sortingBlocked && canMoveDown

  const explorerPath = useMemo<api.BookmarkFolder[]>(() => {
    if (!currentExplorerFolderId) return []
    return findFolderPath(allFolders, currentExplorerFolderId) ?? []
  }, [allFolders, currentExplorerFolderId])

  const currentExplorerFolder = useMemo<api.BookmarkFolder | null>(() => {
    if (!currentExplorerFolderId) return null
    return findFolder(allFolders, currentExplorerFolderId)
  }, [allFolders, currentExplorerFolderId])

  const currentSubfolders = useMemo(() => {
    const list = getExplorerFolderList(allFolders, currentExplorerFolderId)
    const q = folderFilterQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter((folder) => folder.title.toLowerCase().includes(q))
  }, [allFolders, currentExplorerFolderId, folderFilterQuery])

  const currentBookmarks = useMemo(() => {
    const list = getExplorerBookmarkList(tree?.bookmarks ?? [], currentExplorerFolderId)
    const q = folderFilterQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter((bookmark) => `${bookmark.title} ${bookmark.url}`.toLowerCase().includes(q))
  }, [tree, currentExplorerFolderId, folderFilterQuery])

  const currentExplorerNodes = useMemo(() => {
    if (!tree) return []
    const q = folderFilterQuery.trim().toLowerCase()
    return getExplorerNodeList(tree, currentExplorerFolderId).filter((node) => !q || `${node.title} ${'url' in node ? node.url : ''}`.toLowerCase().includes(q))
  }, [tree, currentExplorerFolderId, folderFilterQuery])

  const displayedExplorerNodes = useMemo(() => {
    if (!folderSortTarget || folderSortTarget.parentId !== currentExplorerFolderId || folderFilterQuery.trim()) return currentExplorerNodes
    return placeExplorerNodeAtTarget(currentExplorerNodes, folderSortTarget.sourceId, folderSortTarget.targetId, folderSortTarget.placement)
  }, [currentExplorerFolderId, currentExplorerNodes, folderFilterQuery, folderSortTarget])

  const selectedExplorerIds = useMemo(() => folderSelectionSource === 'right'
    ? new Set(currentExplorerNodes.filter((node) => 'url' in node ? selectedIds.has(node.id) : selectedFolderIds.has(node.id)).map((node) => node.id))
    : EMPTY_FOLDER_IDS, [currentExplorerNodes, folderSelectionSource, selectedFolderIds, selectedIds])

  useEffect(() => {
    if (folderSelectionSource !== 'right' || moving) return
    const available = new Set(currentExplorerNodes.map((node) => node.id))
    const prune = (current: Set<string>) => [...current].every((id) => available.has(id))
      ? current : new Set([...current].filter((id) => available.has(id)))
    setSelectedIds(prune)
    setSelectedFolderIds(prune)
    setExplorerSelectionAnchorId((anchor) => anchor && available.has(anchor) ? anchor : null)
  }, [currentExplorerNodes, folderSelectionSource, moving])

  useEffect(() => {
    if (folderSelectionSource !== 'right' || !folderSortHolding || selectedExplorerIds.size === 0) return
    const container = explorerContentRef.current
    if (!container) return
    const selectedCards = container.querySelectorAll<HTMLElement>('[data-explorer-id].selected')
    const target = folderSortHolding === 'up' ? selectedCards[0] : selectedCards[selectedCards.length - 1]
    if (!target) return
    const contentBounds = container.getBoundingClientRect()
    const targetBounds = target.getBoundingClientRect()
    if (targetBounds.top < contentBounds.top) container.scrollTop += targetBounds.top - contentBounds.top
    else if (targetBounds.bottom > contentBounds.bottom) container.scrollTop += targetBounds.bottom - contentBounds.bottom
  }, [displayedExplorerNodes, folderSelectionSource, folderSortHolding, selectedExplorerIds])

  const toggleSelected = useCallback((id: string) => {
    setSelectedFolderIds(new Set())
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setSelectionAnchorId(id)
  }, [])

  const selectBookmarkRowOnClick = useCallback((event: ReactMouseEvent<HTMLDivElement>, id: string, orderedIds: string[]) => {
    const target = event.target as HTMLElement
    if (event.button !== 0 || target.closest('a, button, input, label, select, textarea')) return
    setSelectedFolderIds(new Set())
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    const next = calculateBookmarkSelection(orderedIds, selectedIds, selectionAnchorId, id, event)
    setSelectedIds(next.ids)
    setSelectionAnchorId(next.anchorId)
  }, [selectedIds, selectionAnchorId])

  function toggleAll() {
    setSelectedFolderIds(new Set())
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    setSelectedIds((current) => {
      const next = new Set(current)
      const allSelected = visibleBookmarks.length > 0 && visibleBookmarks.every((bookmark) => next.has(bookmark.id))
      visibleBookmarks.forEach((bookmark) => allSelected ? next.delete(bookmark.id) : next.add(bookmark.id))
      return next
    })
  }

  const toggleGroup = useCallback((groupId: string) => {
    setCollapsedGroupIds((current) => toggleSet(current, groupId))
  }, [])

  const toggleGroupSelection = useCallback((bookmarks: api.BookmarkItem[]) => {
    setSelectedFolderIds(new Set())
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    setSelectedIds((current) => {
      const next = new Set(current)
      const allSelected = bookmarks.length > 0 && bookmarks.every((bookmark) => next.has(bookmark.id))
      bookmarks.forEach((bookmark) => allSelected ? next.delete(bookmark.id) : next.add(bookmark.id))
      return next
    })
  }, [])

  const toggleFolderSelection = useCallback((folderId: string, source: FolderSelectionSource) => {
    if (findFolder(allFolders, folderId)?.systemRoot) return
    const parentId = findFolderParentId(allFolders, folderId)
    if (parentId === undefined) return
    setFolderSelectionParentId(parentId)
    setFolderSelectionSource(source)
    setSelectedFolderIds((current) => {
      const next = new Set(source === folderSelectionSource
        ? [...current].filter((id) => findFolderParentId(allFolders, id) === parentId)
        : [])
      if (next.has(folderId)) next.delete(folderId)
      else next.add(folderId)
      return next
    })
    setSelectedIds(new Set())
  }, [allFolders, folderSelectionSource])

  function expandBookmarkGroups() {
    setCollapsedGroupIds(new Set())
  }

  function collapseBookmarkGroups() {
    setCollapsedGroupIds(new Set([...flatFolders.map((folder) => folder.id), ...bookmarkGroups.map((group) => group.id)]))
  }

  const applyExplorerSelection = useCallback((ids: Set<string>, anchorId: string | null) => {
    const bookmarkIds = new Set(currentBookmarks.map((bookmark) => bookmark.id))
    setSelectedIds(new Set([...ids].filter((selectedId) => bookmarkIds.has(selectedId))))
    setSelectedFolderIds(new Set([...ids].filter((selectedId) => !bookmarkIds.has(selectedId))))
    setFolderSelectionParentId(currentExplorerFolderId)
    setFolderSelectionSource(ids.size ? 'right' : null)
    setExplorerSelectionAnchorId(anchorId)
  }, [currentBookmarks, currentExplorerFolderId])

  const selectExplorerItem = useCallback((id: string, modifiers: BookmarkSelectionModifiers = {}) => {
    if (moving) return
    const current = folderSelectionSource === 'right' ? new Set([...selectedFolderIds, ...selectedIds]) : new Set<string>()
    const next = calculateExplorerSelection(displayedExplorerNodes, current, folderSelectionSource === 'right' ? explorerSelectionAnchorId : null, id, modifiers)
    applyExplorerSelection(next.ids, next.anchorId)
  }, [applyExplorerSelection, displayedExplorerNodes, explorerSelectionAnchorId, folderSelectionSource, moving, selectedFolderIds, selectedIds])

  const toggleExplorerItem = useCallback((id: string, modifiers: BookmarkSelectionModifiers) => {
    selectExplorerItem(id, { ctrlKey: true, shiftKey: modifiers.shiftKey })
  }, [selectExplorerItem])

  const marqueeSelectableIds = useMemo(() => new Set(displayedExplorerNodes.filter((node) => 'url' in node || !node.systemRoot).map((node) => node.id)), [displayedExplorerNodes])
  const { rectangle: marqueeRectangle, onPointerDown: startMarqueeSelection, onClickCapture: captureMarqueeClick } = useExplorerMarquee({
    containerRef: explorerContentRef,
    enabled: ready && !moving && !drag,
    scope: JSON.stringify([currentExplorerFolderId, folderLayoutMode, folderFilterQuery]),
    selectableIds: marqueeSelectableIds,
    selectedIds: selectedExplorerIds,
    anchorId: explorerSelectionAnchorId,
    onSelect: applyExplorerSelection,
    onActiveChange: (active) => {
      marqueeInProgressRef.current = active
      if (active) { loadRequestRef.current++; setRefreshing(false) }
    },
  })

  function selectExplorerItemOnClick(event: ReactMouseEvent<HTMLDivElement>, id: string, folder = false) {
    const target = event.target as Element
    if (event.button !== 0 || event.detail > 1 || target.closest('button, input, label, select, textarea, .explorer-bookmark-actions')) return
    const modified = event.ctrlKey || event.metaKey || event.shiftKey
    if (target.closest('a') && !modified) return
    if (modified) event.preventDefault()
    selectExplorerItem(id, event)
    if (folder && !modified && !moving) {
      setSelectedFolderId(id)
      setCollapsedGroupIds((current) => current.has(id) ? new Set([...current].filter((groupId) => groupId !== id)) : current)
    }
  }

  function clearExplorerSelection() {
    if (moving || folderSelectionSource !== 'right') return
    setSelectedIds(new Set())
    setSelectedFolderIds(new Set())
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    setExplorerSelectionAnchorId(null)
  }

  function renderExplorerCheckbox(id: string, title: string, folder: boolean, disabled = false) {
    return <label className="checkbox-wrap explorer-folder-checkbox" onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} title="勾选以多选并整组排序">
      <input aria-label={`${folder ? '选择文件夹' : '选择书签'} ${title}`} checked={selectedExplorerIds.has(id)} disabled={moving || disabled} onChange={(event) => toggleExplorerItem(id, event.nativeEvent as MouseEvent)} type="checkbox" />
      <span />
    </label>
  }

  async function moveBookmarks(bookmarkIds: string[], parentId: string | null): Promise<boolean> {
    parentId ??= bookmarkBarId
    if (!parentId || !tree || !ready || moving || mutationInFlightRef.current || actionInFlightRef.current) return false
    const firstId = bookmarkIds[0] ?? ''
    const ids = resolveDraggedBookmarkIds(tree.bookmarks, firstId, new Set(bookmarkIds))
    if (!ids.length || ids.length !== new Set(bookmarkIds).size) {
      setError('拖动的书签数据已失效，请刷新后重试')
      return false
    }
    if (!canMoveBookmarksToFolder(tree.bookmarks, ids, parentId)) {
      setNotice('这些书签已经在目标文件夹中')
      return true
    }
    dragInProgressRef.current = false
    mutationInFlightRef.current = true
    loadRequestRef.current += 1
    setMoving(true)
    setError('')
    setNotice('')
    try {
      const results = await Promise.allSettled(ids.map((id) => api.moveLibraryNode(token, id, parentId)))
      const failed = results.find((result) => result.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason
      const nextTree = toCategoryTree(await api.getLibrary(token))
      const movedIds = new Set(ids)
      if (nextTree.bookmarks.some((bookmark) => movedIds.has(bookmark.id) && bookmark.parentId !== parentId) ||
        ids.some((id) => !nextTree.bookmarks.some((bookmark) => bookmark.id === id && bookmark.parentId === parentId))) {
        throw new Error('服务器未确认书签已移入目标文件夹，请刷新后重试')
      }
      setTree(nextTree)
      // The left pane keeps its current scope; expand the destination branch so the moved rows are visible.
      const targetPathIds = new Set((findFolderPath(nextTree.folders, parentId) ?? []).map((folder) => folder.id))
      setCollapsedGroupIds((current) => {
        if (![...targetPathIds].some((id) => current.has(id))) return current
        return new Set([...current].filter((id) => !targetPathIds.has(id)))
      })
      setNotice(`已将 ${ids.length} 个书签归入目标文件夹`)
      setSelectedIds(new Set())
      return true
    } catch (requestError) {
      setNotice('')
      await load()
      setError(readableError(requestError, '书签归类失败，请刷新后重试'))
      return false
    } finally {
      mutationInFlightRef.current = false
      setMoving(false)
      setDrag(null)
      setDropFolderId(null)
    }
  }

  async function deleteBookmarks(bookmarkIds: Iterable<string>) {
    if (!tree || !ready || moving || actionInFlightRef.current || mutationInFlightRef.current) return
    const ids = [...new Set(bookmarkIds)].filter((id) => tree.bookmarks.some((bookmark) => bookmark.id === id))
    if (!ids.length) return
    actionInFlightRef.current = true
    setContextMenu(null)
    try {
      const title = tree.bookmarks.find((bookmark) => bookmark.id === ids[0])?.title || '未命名书签'
      const confirmed = await confirmAdminAction(ids.length === 1
        ? `确定将书签「${title}」移入服务器书签库回收站吗？`
        : `确定将选中的 ${ids.length} 个书签移入服务器书签库回收站吗？`)
      if (!confirmed || mutationInFlightRef.current) return
      setMoving(true)
      mutationInFlightRef.current = true
      loadRequestRef.current++
      setError('')
      setNotice('')
      const results = await Promise.allSettled(ids.map((id) => api.deleteLibraryNode(token, id)))
      const deletedIds = ids.filter((_, index) => results[index].status === 'fulfilled')
      const failedCount = ids.length - deletedIds.length
      const deletedIdSet = new Set(deletedIds)
      setSelectedIds((current) => new Set([...current].filter((id) => !deletedIdSet.has(id))))
      await load()
      if (deletedIds.length > 0) {
        showAdminToast(failedCount > 0
          ? `已将 ${deletedIds.length} 个书签移入回收站，${failedCount} 个删除失败；可撤回已删除项`
          : `已将 ${deletedIds.length} 个书签移入服务器书签库回收站`, {
          tone: failedCount > 0 ? 'warning' : 'success', title: failedCount > 0 ? '部分完成' : '已完成',
          onUndo: () => undoDeletedNodes(deletedIds),
        })
      }
      if (deletedIds.length === 0) {
        const failed = results.find((result) => result.status === 'rejected')
        notifyAdminError(failed?.status === 'rejected' ? failed.reason : null, '删除书签失败，请刷新后重试')
      }
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '删除书签失败，请刷新后重试'))
    } finally {
      mutationInFlightRef.current = false
      actionInFlightRef.current = false
      setMoving(false)
    }
  }

  async function undoDeletedNodes(ids: string[]) {
    if (actionInFlightRef.current) return
    actionInFlightRef.current = true
    setMoving(true)
    setNotice('')
    setError('')
    mutationInFlightRef.current = true
    try {
      const results = await Promise.allSettled(ids.map((id) => api.restoreLibraryNode(token, id)))
      const restoredCount = results.filter((result) => result.status === 'fulfilled').length
      const failed = results.find((result) => result.status === 'rejected')
      await load()
      if (restoredCount > 0) showAdminToast(ids.length === restoredCount
        ? `已恢复 ${restoredCount} 项内容`
        : `已恢复 ${restoredCount} 项内容，${ids.length - restoredCount} 项恢复失败；请到回收站处理`, { tone: ids.length === restoredCount ? 'success' : 'warning', title: ids.length === restoredCount ? '已完成' : '部分完成' })
      else if (failed?.status === 'rejected') notifyAdminError(failed.reason, '撤回失败，请在服务器书签库回收站恢复')
    } catch (requestError) {
      await load()
      notifyAdminError(requestError, '撤回失败，请在服务器书签库回收站恢复')
    } finally {
      mutationInFlightRef.current = false
      actionInFlightRef.current = false
      setMoving(false)
    }
  }

  async function undoNodeOrder(groups: api.LibraryNodeOrderGroup[], kind = '书签') {
    if (actionInFlightRef.current || mutationInFlightRef.current || pendingSortSaveRef.current) return
    actionInFlightRef.current = true
    mutationInFlightRef.current = true
    setMoving(true)
    setError('')
    setNotice('')
    try {
      await api.setLibraryNodeOrder(token, groups.map((group) => ({
        parentId: group.parentId,
        nodeIds: group.originalNodeIds,
        originalNodeIds: group.nodeIds,
      })))
      await load()
      showAdminToast(`已撤回${kind}排序`, { tone: 'success', title: '已完成' })
    } catch (requestError) {
      await load()
      notifyAdminError(requestError, '撤回排序失败，请刷新后重试')
    } finally {
      mutationInFlightRef.current = false
      actionInFlightRef.current = false
      setMoving(false)
    }
  }

  async function moveFolder(folderId: string, parentId: string | null): Promise<boolean> {
    parentId ??= bookmarkBarId
    if (!parentId || findFolder(allFolders, folderId)?.systemRoot) return false
    if (!tree || !ready || moving || mutationInFlightRef.current || actionInFlightRef.current) return false
    dragInProgressRef.current = false
    mutationInFlightRef.current = true
    loadRequestRef.current++
    setFolderSortTarget(null)
    setMoving(true)
    setError('')
    setNotice('')
    try {
      await api.moveLibraryNode(token, folderId, parentId)
      setNotice('文件夹及其全部内容已移动')
      await load()
      return true
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '文件夹移动失败，请刷新后重试'))
      return false
    } finally {
      mutationInFlightRef.current = false
      setMoving(false)
      setDrag(null)
      setDropFolderId(null)
    }
  }

  async function saveFolderOrder(target: NonNullable<FolderSortTarget>) {
    if (!tree || moving || folderSortInFlightRef.current) return
    const original = getExplorerNodeList(tree, target.parentId)
    const ordered = placeExplorerNodeAtTarget(original, target.sourceId, target.targetId, target.placement)
    setFolderSortTarget(null)
    if (ordered === original) {
      dragInProgressRef.current = false
      return
    }
    folderSortInFlightRef.current = true
    dragInProgressRef.current = false
    mutationInFlightRef.current = true
    loadRequestRef.current += 1
    setMoving(true)
    setError('')
    setNotice('')
    const nextTree = replaceExplorerNodeOrder(tree, target.parentId, ordered)
    const groups = getChangedNodeOrderGroups(tree, nextTree, [target.parentId])
    setTree(nextTree)
    try {
      await api.setLibraryNodeOrder(token, groups)
      await load()
      showAdminToast('文件夹顺序已保存', {
        tone: 'success', title: '已完成',
        onUndo: () => undoNodeOrder(groups, '文件夹'),
      })
    } catch (requestError) {
      await load()
      setError(requestError instanceof api.ApiRequestError && requestError.status === 404
        ? '当前运行的 API 版本不支持文件夹排序，请重启此项目的 API 服务后重试。'
        : readableError(requestError, '文件夹排序失败，请刷新后重试'))
    } finally {
      folderSortInFlightRef.current = false
      mutationInFlightRef.current = false
      setMoving(false)
      setDrag(null)
      setDropFolderId(null)
    }
  }

  function folderDropPlacement(event: DragEvent<HTMLElement>, folderId: string): 'before' | 'after' | null {
    if (!drag || moving || folderFilterQuery.trim()) return null
    const sourceId = drag.kind === 'folder' ? drag.folderId : drag.ids.length === 1 ? drag.ids[0] : null
    const sourceParentId = drag.kind === 'folder' ? drag.sourceParentId : tree?.bookmarks.find((bookmark) => bookmark.id === sourceId)?.parentId
    if (!sourceId || sourceId === folderId || sourceParentId !== currentExplorerFolderId) return null
    if (!getExplorerFolderList(allFolders, currentExplorerFolderId).some((folder) => folder.id === folderId && !folder.systemRoot)) return null
    const bounds = event.currentTarget.getBoundingClientRect()
    if (folderLayoutMode === 'grid') {
      const ratio = (event.clientX - bounds.left) / bounds.width
      return ratio <= 0.3 ? 'before' : ratio >= 0.7 ? 'after' : null
    }
    const ratio = (event.clientY - bounds.top) / bounds.height
    return ratio <= 0.3 ? 'before' : ratio >= 0.7 ? 'after' : null
  }

  function updateFolderSortTarget(sourceId: string, targetId: string, placement: 'before' | 'after') {
    if (!tree) return
    const original = getExplorerNodeList(tree, currentExplorerFolderId)
    const next = placeExplorerNodeAtTarget(original, sourceId, targetId, placement)
    if (next === original) {
      setFolderSortTarget(null)
      return
    }
    setFolderSortTarget((current) => current?.sourceId === sourceId && current.targetId === targetId && current.placement === placement
      ? current
      : { sourceId, targetId, placement, parentId: currentExplorerFolderId })
  }

  function allowFolderCardDrop(event: DragEvent<HTMLElement>, folderId: string) {
    if (drag?.kind === 'folder' && drag.folderId === folderId && folderSortTarget && folderSortTarget.parentId === currentExplorerFolderId) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      return
    }
    const placement = folderDropPlacement(event, folderId)
    if (placement && drag) {
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'
      setDropFolderId(null)
      if (drag.kind === 'folder') updateFolderSortTarget(drag.folderId, folderId, placement)
      else setExplorerBookmarkDropTarget({ id: folderId, placement })
      return
    }
    setFolderSortTarget(null)
    setExplorerBookmarkDropTarget(null)
    allowDrop(event, folderId)
  }

  function dropOnFolderCard(event: DragEvent<HTMLElement>, folderId: string) {
    if (drag?.kind === 'folder' && folderId === drag.folderId && folderSortTarget?.sourceId === drag.folderId && folderSortTarget.parentId === currentExplorerFolderId) {
      event.preventDefault()
      event.stopPropagation()
      void saveFolderOrder(folderSortTarget)
      return
    }
    const placement = folderDropPlacement(event, folderId)
    if (placement && drag) {
      event.preventDefault()
      event.stopPropagation()
      if (drag.kind === 'folder') void saveFolderOrder({ sourceId: drag.folderId, targetId: folderId, placement, parentId: currentExplorerFolderId })
      else void reorderBookmark(drag.ids[0], folderId, placement)
      return
    }
    event.stopPropagation()
    dropOnFolder(event, folderId)
  }

  function allowFolderSortGap(event: DragEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || drag?.kind !== 'folder' || !folderSortTarget || folderSortTarget.parentId !== currentExplorerFolderId || moving) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  function dropOnFolderSortGap(event: DragEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || drag?.kind !== 'folder' || !folderSortTarget || folderSortTarget.parentId !== currentExplorerFolderId || moving) return
    event.preventDefault()
    void saveFolderOrder(folderSortTarget)
  }

  async function reorderBookmark(id: string, targetId: string, placement: 'before' | 'after') {
    if (!tree || moving || id === targetId) return
    const source = tree.bookmarks.find((bookmark) => bookmark.id === id)
    const target = tree.bookmarks.find((bookmark) => bookmark.id === targetId)
    if (!source) return
    const siblings = getExplorerNodeList(tree, source.parentId)
    if (!target && !siblings.some((node) => node.id === targetId)) return
    dragInProgressRef.current = false
    if (target && source.parentId !== target.parentId) {
      loadRequestRef.current += 1
      setMoving(true)
      mutationInFlightRef.current = true
      setError('')
      try {
        await api.reorderLibraryBookmark(token, id, targetId, placement)
        await load()
        showAdminToast('书签已移到目标位置', { tone: 'success', title: '已完成' })
      } catch (requestError) {
        await load()
        setError(readableError(requestError, '书签移动失败，请重试'))
      } finally {
        mutationInFlightRef.current = false
        setMoving(false)
        setDrag(null)
        setBookmarkDropTarget(null)
        setExplorerBookmarkDropTarget(null)
      }
      return
    }
    const ordered = placeExplorerNodeAtTarget(siblings, id, targetId, placement)
    if (ordered === siblings) {
      setDrag(null)
      setBookmarkDropTarget(null)
      setExplorerBookmarkDropTarget(null)
      return
    }
    loadRequestRef.current += 1
    setMoving(true)
    mutationInFlightRef.current = true
    setError('')
    setNotice('')
    const nextTree = replaceExplorerNodeOrder(tree, source.parentId, ordered)
    const groups = getChangedNodeOrderGroups(tree, nextTree, [source.parentId])
    setTree(nextTree)
    try {
      await api.setLibraryNodeOrder(token, groups)
      await load()
      showAdminToast('书签顺序已保存', {
        tone: 'success', title: '已完成',
        onUndo: () => undoNodeOrder(groups),
      })
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '书签排序失败，请重试'))
    } finally {
      mutationInFlightRef.current = false
      setMoving(false)
      setDrag(null)
      setBookmarkDropTarget(null)
      setExplorerBookmarkDropTarget(null)
    }
  }

  function explorerBookmarkDropPlacement(event: DragEvent<HTMLElement>): 'before' | 'after' {
    const bounds = event.currentTarget.getBoundingClientRect()
    return folderLayoutMode === 'grid'
      ? (event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after')
      : (event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after')
  }

  function canReorderExplorerBookmark(targetId: string): boolean {
    if (moving || folderFilterQuery.trim() || !drag) return false
    const target = tree?.bookmarks.find((bookmark) => bookmark.id === targetId)
    if (!target || target.parentId !== currentExplorerFolderId) return false
    if (drag.kind === 'folder') return drag.sourceParentId === currentExplorerFolderId
    if (drag.ids.length !== 1 || drag.ids[0] === targetId) return false
    const source = tree?.bookmarks.find((bookmark) => bookmark.id === drag.ids[0])
    return Boolean(source && target && target.parentId === currentExplorerFolderId)
  }

  function allowExplorerBookmarkDrop(event: DragEvent<HTMLElement>, targetId: string) {
    if (!canReorderExplorerBookmark(targetId)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropFolderId(null)
    const placement = explorerBookmarkDropPlacement(event)
    if (drag?.kind === 'folder') updateFolderSortTarget(drag.folderId, targetId, placement)
    setExplorerBookmarkDropTarget((current) => current?.id === targetId && current.placement === placement ? current : { id: targetId, placement })
  }

  function dropOnExplorerBookmark(event: DragEvent<HTMLElement>, targetId: string) {
    event.stopPropagation()
    if (!canReorderExplorerBookmark(targetId) || !drag) return
    event.preventDefault()
    const placement = explorerBookmarkDropPlacement(event)
    if (drag.kind === 'folder') void saveFolderOrder({ sourceId: drag.folderId, targetId, placement, parentId: currentExplorerFolderId })
    else void reorderBookmark(drag.ids[0], targetId, placement)
  }

  function leaveExplorerBookmarkDrop(event: DragEvent<HTMLElement>, targetId: string) {
    const relatedTarget = event.relatedTarget
    if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return
    setExplorerBookmarkDropTarget((current) => current?.id === targetId ? null : current)
  }

  function applyOrderEdit(before: api.BookmarkTree, after: api.BookmarkTree, changedParents: Set<string | null>) {
    if (changedParents.size === 0) return false
    loadRequestRef.current++
    setLoading(false)
    setRefreshing(false)
    setError('')
    setNotice('')
    setTree(after)
    orderQueue.update(before, after, changedParents)
    return true
  }

  function stepSortHold(session: SortHoldSession, direction: SortDirection): boolean {
    const before = session.tree
    const next = moveSelectedNodesOneStep(before, session.selectedIds, direction)
    if (!applyOrderEdit(before, next.tree, next.changedParentIds)) return false
    session.tree = next.tree
    return true
  }

  function clearOrderHold(session: SortHoldSession) {
    if (session.delayTimer !== null) window.clearTimeout(session.delayTimer)
    if (session.repeatTimer !== null) window.clearInterval(session.repeatTimer)
    session.removeListeners()
  }

  function cancelOrderHolds() {
    if (sortHoldRef.current) clearOrderHold(sortHoldRef.current)
    if (folderSortHoldRef.current) clearOrderHold(folderSortHoldRef.current)
    sortHoldRef.current = folderSortHoldRef.current = null
    if (aliveRef.current) { setSortHolding(null); setFolderSortHolding(null) }
  }

  function startOrderHold(event: ReactPointerEvent<HTMLButtonElement>, direction: SortDirection, folder: boolean) {
    const ids = folder ? sortableOrderIds : sortableSelectedIds
    const blocked = folder ? folderSortBlocked : Boolean(normalizedQuery)
    if (!tree || sortingBlocked || blocked || sortHoldRef.current || folderSortHoldRef.current || ids.size === 0 || event.button !== 0) return
    if (!moveSelectedNodesOneStep(tree, ids, direction).changedParentIds.size) return
    event.preventDefault()
    orderQueue.pause()
    const session: SortHoldSession = {
      tree, selectedIds: new Set(ids),
      pointerId: event.pointerId, delayTimer: null, repeatTimer: null, removeListeners: () => {},
    }
    const activeRef = folder ? folderSortHoldRef : sortHoldRef
    activeRef.current = session
    if (folder) setFolderSortHolding(direction)
    else setSortHolding(direction)
    const stop = () => {
      if (activeRef.current !== session) return
      activeRef.current = null
      clearOrderHold(session)
      if (folder) setFolderSortHolding(null)
      else setSortHolding(null)
      orderQueue.resume()
    }
    const onPointerEnd = (endEvent: PointerEvent) => { if (endEvent.pointerId === session.pointerId) stop() }
    const onVisibilityChange = () => { if (document.visibilityState !== 'visible') stop() }
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', onVisibilityChange)
    session.removeListeners = () => {
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
    if (!stepSortHold(session, direction)) { stop(); return }
    session.delayTimer = window.setTimeout(() => {
      if (activeRef.current !== session) return
      session.repeatTimer = window.setInterval(() => {
        if (!stepSortHold(session, direction) && session.repeatTimer !== null) {
          window.clearInterval(session.repeatTimer)
          session.repeatTimer = null
        }
      }, 85)
    }, 360)
  }

  function startSortHold(event: ReactPointerEvent<HTMLButtonElement>, direction: SortDirection) {
    startOrderHold(event, direction, false)
  }

  function startFolderSortHold(event: ReactPointerEvent<HTMLButtonElement>, direction: SortDirection) {
    startOrderHold(event, direction, true)
  }

  function stepOrder(ids: Set<string>, direction: SortDirection, blocked: boolean) {
    if (!tree || sortingBlocked || blocked || sortHoldRef.current || folderSortHoldRef.current) return
    const next = moveSelectedNodesOneStep(tree, ids, direction)
    applyOrderEdit(tree, next.tree, next.changedParentIds)
  }

  function handleSortKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, direction: SortDirection) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    stepOrder(sortableSelectedIds, direction, Boolean(normalizedQuery))
  }

  function handleFolderSortKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, direction: SortDirection) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    stepOrder(sortableOrderIds, direction, folderSortBlocked)
  }

  const beginDrag = useCallback((event: DragEvent<HTMLElement>, bookmarkId: string, selection = selectedIds) => {
    if (!ready || moving) { event.preventDefault(); return }
    const payload = getBookmarkDragPayload(tree?.bookmarks ?? [], bookmarkId, selection)
    if (!payload) return
    const sourceFolderIds = new Set(payload.ids
      .map((id) => tree?.bookmarks.find((bookmark) => bookmark.id === id)?.parentId)
      .filter((id): id is string => Boolean(id)))
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', payload.textPlain)
    dragInProgressRef.current = true
    loadRequestRef.current += 1
    setBookmarkDropTarget(null)
    setExplorerBookmarkDropTarget(null)
    setDrag({ kind: 'bookmarks', ids: payload.ids, sourceFolderIds })
  }, [moving, ready, selectedIds, tree])

  const beginFolderDrag = useCallback((event: DragEvent<HTMLElement>, folder: api.BookmarkFolder) => {
    if (!ready || moving || folder.systemRoot) { event.preventDefault(); return }
    const sourceParentId = findFolderParentId(allFolders, folder.id)
    if (sourceParentId === undefined) return
    const invalidTargetIds = new Set(descendantFolderIds(folder))
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-bookmark-folder', folder.id)
    event.dataTransfer.setData('text/plain', folder.id)
    dragInProgressRef.current = true
    setFolderSortTarget(null)
    setDrag({ kind: 'folder', folderId: folder.id, title: folder.title, sourceParentId, invalidTargetIds })
  }, [allFolders, moving, ready])

  function allowDrop(event: DragEvent<HTMLElement>, folderId: string | null) {
    if (!folderId || !drag || moving) return
    if (drag.kind === 'bookmarks' && !canMoveBookmarksToFolder(tree?.bookmarks ?? [], drag.ids, folderId)) return
    if (drag.kind === 'folder') {
      if (folderId !== null && drag.invalidTargetIds.has(folderId)) return
      if (folderId === drag.sourceParentId) return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropFolderId(folderId ?? ROOT_FOLDER_DROP_ID)
  }

  function dropOnFolder(event: DragEvent<HTMLElement>, folderId: string | null) {
    if (!folderId || !drag || moving) return
    event.preventDefault()
    event.stopPropagation()
    if (drag.kind === 'folder') {
      if ((folderId !== null && drag.invalidTargetIds.has(folderId)) || folderId === drag.sourceParentId) return
      void moveFolder(drag.folderId, folderId)
    } else if (canMoveBookmarksToFolder(tree?.bookmarks ?? [], drag.ids, folderId)) {
      void moveBookmarks(drag.ids, folderId)
    }
  }

  function leaveDropTarget(event: DragEvent<HTMLElement>, folderId: string | null) {
    const relatedTarget = event.relatedTarget
    if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return
    const targetId = folderId ?? ROOT_FOLDER_DROP_ID
    setDropFolderId((current) => current === targetId ? null : current)
    if (folderId === null) setFolderSortTarget(null)
  }

  const endDrag = useCallback(() => {
    dragInProgressRef.current = false
    setDrag(null)
    setDropFolderId(null)
    setFolderSortTarget(null)
    setBookmarkDropTarget(null)
    setExplorerBookmarkDropTarget(null)
  }, [])

  function enterFolder(id: string) {
    navigateTo(id)
  }

  function navigateUp() {
    const parentId = explorerPath.length <= 1 ? null : explorerPath[explorerPath.length - 2].id
    navigateTo(parentId)
  }

  function navigateTo(id: string | null) {
    setContextMenu(null)
    explorerInitializedRef.current = true
    const next = getExplorerNavigationState(id)
    setFolderSortTarget(null)
    if (folderSelectionSource === 'right') setSelectedIds(new Set())
    setSelectedFolderIds(new Set())
    setExplorerSelectionAnchorId(null)
    setFolderSelectionParentId(null)
    setFolderSelectionSource(null)
    setCurrentExplorerFolderId(next.currentExplorerFolderId)
    setSelectedFolderId(next.selectedFolderId)
    setFolderFilterQuery(next.folderFilterQuery)
    onFolderChange?.(id)
  }

  function handleFolderContextMenu(event: ReactMouseEvent, folder: api.BookmarkFolder) {
    event.preventDefault()
    event.stopPropagation()
    contextMenuTriggerRef.current = event.currentTarget as HTMLElement
    const { x, y } = contextMenuPosition(event)
    setContextMenu({ x, y, folder })
  }

  function handleBookmarkContextMenu(event: ReactMouseEvent, bookmark: api.BookmarkItem) {
    event.preventDefault()
    event.stopPropagation()
    contextMenuTriggerRef.current = event.currentTarget as HTMLElement
    setContextMenu({ ...contextMenuPosition(event), folder: null, bookmark })
  }

  function contextMenuPosition(event: ReactMouseEvent) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX || bounds.left + 16, y: event.clientY || bounds.top + 16 }
  }

  function handleEmptyContextMenu(event: ReactMouseEvent) {
    event.preventDefault()
    event.stopPropagation()
    contextMenuTriggerRef.current = event.currentTarget as HTMLElement
    setContextMenu({ ...contextMenuPosition(event), folder: null })
  }

  function openRenameModal(folder: api.BookmarkFolder) {
    if (folder.systemRoot) return
    setModalInputTitle(folder.title)
    setFolderModal({ type: 'rename', folderId: folder.id, title: folder.title })
    setContextMenu(null)
  }

  function openCreateModal(parentId: string | null = currentExplorerFolderId) {
    setModalInputTitle('')
    setFolderModal({ type: 'create', title: '', parentId })
    setContextMenu(null)
  }

  async function handleRenameFolder(folderId: string, newTitle: string) {
    const trimmed = newTitle.trim()
    if (!trimmed || moving) return
    setMoving(true)
    setError('')
    setNotice('')
    try {
      await api.updateLibraryNode(token, folderId, { title: trimmed })
      setNotice(`文件夹已重命名为「${trimmed}」`)
      await load()
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '重命名文件夹失败，请刷新后重试'))
    } finally {
      setMoving(false)
      setFolderModal(null)
    }
  }

  async function handleCreateFolder(title: string, parentId: string | null) {
    const trimmed = title.trim()
    if (!trimmed || moving) return
    setMoving(true)
    setError('')
    setNotice('')
    try {
      await api.createLibraryFolder(token, { title: trimmed, parentId })
      setNotice(`文件夹「${trimmed}」已创建`)
      await load()
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '新建文件夹失败，请刷新后重试'))
    } finally {
      setMoving(false)
      setFolderModal(null)
    }
  }

  async function handleDissolveFolder(folder: api.BookmarkFolder) {
    if (folder.systemRoot) return
    if (moving || actionInFlightRef.current) return
    setContextMenu(null)
    const confirmed = await confirmAdminAction(
      '确定解散文件夹「' + folder.title + '」吗？其中的书签和子文件夹会移到收藏夹栏，子文件夹内的内容保留；原文件夹会进入回收站。',
    )
    if (!confirmed || moving || actionInFlightRef.current) return
    actionInFlightRef.current = true
    mutationInFlightRef.current = true
    setMoving(true)
    setError('')
    setNotice('')
    try {
      await api.dissolveLibraryFolder(token, folder.id)
      if (currentExplorerFolderId === folder.id) navigateTo(null)
      else if (selectedFolderId === folder.id) setSelectedFolderId('all')
      setSelectedFolderIds(new Set())
      setFolderSelectionParentId(null)
      setFolderSelectionSource(null)
      setCollapsedGroupIds((current) => new Set([...current].filter((id) => id !== folder.id)))
      setCutFolder(null)
      await load()
      showAdminToast('已解散文件夹「' + folder.title + '」，内容已移到收藏夹栏', { tone: 'success', title: '已完成' })
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '解散文件夹失败，请刷新后重试'))
    } finally {
      mutationInFlightRef.current = false
      actionInFlightRef.current = false
      setMoving(false)
    }
  }

  async function handleDeleteFolder(folder: api.BookmarkFolder) {
    if (folder.systemRoot) return
    if (moving || actionInFlightRef.current) return
    setContextMenu(null)
    const confirmed = await confirmAdminAction(
      `确定将文件夹「${folder.title}」及其包含的全部书签和子文件夹移入服务器书签库回收站吗？`,
    )
    if (!confirmed || moving || actionInFlightRef.current) return
    actionInFlightRef.current = true
    setMoving(true)
    mutationInFlightRef.current = true
    setError('')
    setNotice('')
    try {
      await api.deleteLibraryNode(token, folder.id)
      if (currentExplorerFolderId === folder.id || descendantFolderIds(folder).includes(currentExplorerFolderId ?? '')) {
        navigateTo(findFolderParentId(allFolders, folder.id) ?? null)
        setSelectedFolderId('all')
      }
      await load()
      showAdminToast(`已将文件夹「${folder.title}」移入回收站`, {
        tone: 'success', title: '已完成',
        onUndo: () => undoDeletedNodes([folder.id]),
      })
    } catch (requestError) {
      await load()
      setError(readableError(requestError, '删除文件夹失败，请刷新后重试'))
    } finally {
      mutationInFlightRef.current = false
      actionInFlightRef.current = false
      setMoving(false)
      setContextMenu(null)
    }
  }

  function handleCutFolder(folder: api.BookmarkFolder) {
    if (folder.systemRoot || moving) return
    const sourceParentId = findFolderParentId(allFolders, folder.id) ?? null
    setCutBookmark(null)
    setCutFolder({ folderId: folder.id, title: folder.title, sourceParentId })
    setNotice(`已剪切文件夹「${folder.title}」，可在目标位置右键或点击“粘贴”`)
    setContextMenu(null)
  }

  function handleCutBookmark(bookmark: api.BookmarkItem) {
    if (moving) return
    setCutFolder(null)
    setCutBookmark(bookmark)
    setContextMenu(null)
    setNotice(`已剪切书签「${bookmark.title || bookmark.url}」，可在目标文件夹粘贴`)
  }

  async function handlePaste(targetParentId: string | null) {
    setContextMenu(null)
    targetParentId ??= bookmarkBarId
    if (cutBookmark) {
      if (await moveBookmarks([cutBookmark.id], targetParentId)) setCutBookmark(null)
      return
    }
    if (!cutFolder || moving) return
    const cutFolderNode = findFolder(allFolders, cutFolder.folderId)
    if (cutFolderNode) {
      const invalidIds = new Set([cutFolder.folderId, ...descendantFolderIds(cutFolderNode)])
      if (targetParentId && invalidIds.has(targetParentId)) {
        setError('无法将文件夹移动到自身或其子目录中')
        setContextMenu(null)
        return
      }
    }
    if (targetParentId === cutFolder.sourceParentId) {
      setNotice('文件夹已在目标目录下')
      setCutFolder(null)
      setContextMenu(null)
      return
    }
    if (await moveFolder(cutFolder.folderId, targetParentId)) setCutFolder(null)
  }

  function renderFolderOrderBar() {
    const hasSelection = sortableOrderIds.size > 0
    return <div className="category-bulk-bar category-folder-order-bar">
      <strong className="category-selection-summary" aria-live="polite">{`已选择 ${sortableOrderIds.size} 个同级文件夹`}</strong>
      <div className="category-order-actions" aria-label="调整选中文件夹顺序">
        <button aria-disabled={sortingBlocked || !hasSelection || !canMoveFolderUp} aria-label="上移选中文件夹" className={`toolbar-button category-order-button ${folderSortHolding === 'up' ? 'is-holding' : ''}`} onKeyDown={(event) => { if (hasSelection) handleFolderSortKeyDown(event, 'up') }} onPointerDown={(event) => { if (hasSelection) startFolderSortHold(event, 'up') }} title={folderSortBlocked ? '清除当前区域的搜索后可排序' : '合并选中项目并上移；按住连续上移'} type="button"><ArrowUp size={14} />上移</button>
        <button aria-disabled={sortingBlocked || !hasSelection || !canMoveFolderDown} aria-label="下移选中文件夹" className={`toolbar-button category-order-button ${folderSortHolding === 'down' ? 'is-holding' : ''}`} onKeyDown={(event) => { if (hasSelection) handleFolderSortKeyDown(event, 'down') }} onPointerDown={(event) => { if (hasSelection) startFolderSortHold(event, 'down') }} title={folderSortBlocked ? '清除当前区域的搜索后可排序' : '合并选中项目并下移；按住连续下移'} type="button"><ArrowDown size={14} />下移</button>
      </div>
      <button className="toolbar-button" disabled={moving || !hasSelection} onClick={() => { setSelectedFolderIds(new Set()); setFolderSelectionParentId(null); setFolderSelectionSource(null) }} type="button">取消选择</button>
    </div>
  }

  const bookmarkSelection = useMemo(() => createExplorerSelectionStore(), [])
  useLayoutEffect(() => { bookmarkSelection.update(selectedExplorerIds) }, [bookmarkSelection, selectedExplorerIds])
  const bookmarkHandlers: ExplorerBookmarkHandlers = {
    select: selectExplorerItemOnClick,
    toggle: toggleExplorerItem,
    dragStart: (event, id) => beginDrag(event, id, selectedExplorerIds),
    dragEnd: endDrag,
    dragOver: allowExplorerBookmarkDrop,
    dragLeave: leaveExplorerBookmarkDrop,
    drop: dropOnExplorerBookmark,
    step: (id, direction) => stepOrder(new Set([id]), direction, Boolean(folderFilterQuery.trim())),
    contextMenu: handleBookmarkContextMenu,
    remove: (id) => { void deleteBookmarks([id]) },
  }
  const bookmarkHandlersRef = useRef(bookmarkHandlers)
  // Event dispatch stays fresh without invalidating every memoized bookmark.
  useLayoutEffect(() => { bookmarkHandlersRef.current = bookmarkHandlers })

  const explorerBookmarkElements = useMemo(() => {
    const elements = new Map<string, ReactElement>()
    currentExplorerNodes.forEach((bookmark, index) => {
      if (!('url' in bookmark)) return
      elements.set(bookmark.id, <ExplorerBookmarkItem
        key={bookmark.id}
        bookmark={bookmark}
        layout={folderLayoutMode}
        selection={bookmarkSelection}
        dragging={drag?.kind === 'bookmarks' && drag.ids.includes(bookmark.id)}
        dropPlacement={explorerBookmarkDropTarget?.id === bookmark.id ? explorerBookmarkDropTarget.placement : null}
        moving={moving}
        sortDisabled={sortingBlocked || Boolean(folderFilterQuery.trim())}
        filtering={Boolean(folderFilterQuery.trim())}
        first={index === 0}
        last={index === currentExplorerNodes.length - 1}
        handlers={bookmarkHandlersRef}
        cut={cutBookmark?.id === bookmark.id}
      />)
    })
    return elements
  }, [currentExplorerNodes, folderLayoutMode, bookmarkSelection, drag, explorerBookmarkDropTarget, moving, sortingBlocked, folderFilterQuery, cutBookmark?.id])

  const organizationPanel = useMemo(() => (
    <aside aria-label="服务器目录管理" className="panel category-tree-panel category-layout-tree explorer-folder-panel">
      <div className="explorer-navigation-row">
        <div className="explorer-path-bar">
          <button
            aria-label="返回上一级"
            className="explorer-nav-back-btn"
            disabled={!currentExplorerFolderId}
            onClick={navigateUp}
            title={currentExplorerFolderId ? '返回上一级目录' : '已在收藏夹列表'}
            type="button"
          >
            <ArrowLeft size={16} />
          </button>

          <div className="explorer-breadcrumbs" ref={explorerBreadcrumbsRef}>
            <button
              className={`explorer-breadcrumb-btn ${!currentExplorerFolderId ? 'current' : ''}`}
              onClick={() => navigateTo(null)}
              title="查看全部收藏夹"
              type="button"
            >
              <Home size={14} />
              <span>全部收藏夹</span>
            </button>

            {explorerPath.map((seg, index) => {
              const isLast = index === explorerPath.length - 1
              const isDrop = dropFolderId === seg.id
              return (
                <span className="explorer-breadcrumb-segment" key={seg.id}>
                  <ChevronRight className="explorer-breadcrumb-sep" size={13} />
                  <button
                    className={`explorer-breadcrumb-btn ${isLast ? 'current' : ''} ${isDrop ? 'folder-drop-target' : ''}`}
                    onClick={() => navigateTo(seg.id)}
                    onDragLeave={(event) => leaveDropTarget(event, seg.id)}
                    onDragOver={(event) => allowDrop(event, seg.id)}
                    onDrop={(event) => dropOnFolder(event, seg.id)}
                    title={`点击进入 ${seg.title}，也可拖拽到此处`}
                    type="button"
                  >
                    <Folder size={14} />
                    <span>{seg.title}</span>
                  </button>
                </span>
              )
            })}
          </div>
        </div>

        <div className="explorer-header-actions">
          <button aria-label="新建文件夹" className="icon-button" disabled={moving} onClick={() => openCreateModal(currentExplorerFolderId)} title="在此目录下新建文件夹" type="button"><FolderPlus size={16} /></button>
          <button aria-label="刷新文件夹" className="icon-button" disabled={refreshing || moving} onClick={() => void load(true)} title="刷新文件夹" type="button"><RefreshCw className={refreshing ? 'spin' : ''} size={16} /></button>
        </div>
      </div>

      <div className="explorer-toolbar">
        <label className="explorer-filter-input">
          <Search size={14} />
          <input onChange={(event) => setFolderFilterQuery(event.target.value)} aria-label="搜索当前目录" placeholder="搜索当前目录" type="search" value={folderFilterQuery} />
          {folderFilterQuery && <button aria-label="清除目录搜索" className="library-search-clear" onClick={() => setFolderFilterQuery('')} type="button"><X size={14} /></button>}
        </label>
        <div className="explorer-view-toggle">
          <button aria-label="网格视图" aria-pressed={folderLayoutMode === 'grid'} className={`explorer-toggle-btn ${folderLayoutMode === 'grid' ? 'active' : ''}`} onClick={() => setFolderLayoutMode('grid')} title="网格视图" type="button"><LayoutGrid size={15} /></button>
          <button aria-label="列表视图" aria-pressed={folderLayoutMode === 'list'} className={`explorer-toggle-btn ${folderLayoutMode === 'list' ? 'active' : ''}`} onClick={() => setFolderLayoutMode('list')} title="列表视图" type="button"><List size={15} /></button>
        </div>
        <div className="explorer-selection-actions" role="group" aria-label="选中项目操作">
          <button aria-disabled={sortingBlocked || !selectedExplorerIds.size || !canMoveFolderUp} aria-label="上移选中项目" className={`icon-button category-order-button ${folderSortHolding === 'up' ? 'is-holding' : ''}`} onKeyDown={(event) => { if (selectedExplorerIds.size) handleFolderSortKeyDown(event, 'up') }} onPointerDown={(event) => { if (selectedExplorerIds.size) startFolderSortHold(event, 'up') }} title="合并选中项目并上移；按住连续上移" type="button"><ArrowUp size={15} /></button>
          <button aria-disabled={sortingBlocked || !selectedExplorerIds.size || !canMoveFolderDown} aria-label="下移选中项目" className={`icon-button category-order-button ${folderSortHolding === 'down' ? 'is-holding' : ''}`} onKeyDown={(event) => { if (selectedExplorerIds.size) handleFolderSortKeyDown(event, 'down') }} onPointerDown={(event) => { if (selectedExplorerIds.size) startFolderSortHold(event, 'down') }} title="合并选中项目并下移；按住连续下移" type="button"><ArrowDown size={15} /></button>
          <button aria-label="删除选中书签" className="icon-button explorer-bookmark-delete" disabled={moving || !selectedExplorerIds.size || selectedIds.size === 0 || selectedFolderIds.size > 0} onClick={() => void deleteBookmarks(selectedIds)} title="删除选中书签" type="button"><Trash2 size={15} /></button>
          <button aria-label="取消选择" className="icon-button" disabled={moving || !selectedExplorerIds.size} onClick={clearExplorerSelection} title="取消选择" type="button"><X size={15} /></button>
        </div>
      </div>

      <div
        className={`explorer-content-container${marqueeRectangle ? ' is-marquee-selecting' : ''}`}
        ref={explorerContentRef}
        onScroll={(event) => explorerScrollPositions.current.set(explorerScrollKey, event.currentTarget.scrollTop)}
        onPointerDownCapture={startMarqueeSelection}
        onClickCapture={captureMarqueeClick}
        onContextMenu={handleEmptyContextMenu}
        onClick={(event) => {
          if (!(event.ctrlKey || event.metaKey || event.shiftKey) && !(event.target as Element).closest('[data-explorer-id], button, a, input, label')) clearExplorerSelection()
        }}
      >
        {currentSubfolders.length === 0 && currentBookmarks.length === 0 ? (
          <div
            className="explorer-empty-folder"
            onContextMenu={handleEmptyContextMenu}
          >
            <div className="explorer-empty-icon">
              <FolderOpen size={42} />
            </div>
            <h4>{folderFilterQuery ? '没有找到匹配的内容' : '此目录下暂无文件夹或书签'}</h4>
            <p>
              {folderFilterQuery
                ? '试试其他名称或网址，或清除搜索查看当前目录的全部内容。'
                : '右键空白处或点击上方按钮可新建文件夹；点击顶栏“新建”可添加书签。'}
            </p>
            <div className="explorer-empty-actions">
              {currentExplorerFolder && (
                <button className="secondary-button explorer-empty-back-btn" onClick={navigateUp} type="button">
                  <ArrowLeft size={14} /> 返回上一级
                </button>
              )}
              <button
                className="primary-button"
                onClick={() => openCreateModal(currentExplorerFolderId)}
                type="button"
              >
                <FolderPlus size={14} /> 新建文件夹
              </button>
            </div>
          </div>
        ) : folderLayoutMode === 'grid' ? (
          <div className="explorer-folder-grid" onDragOver={allowFolderSortGap} onDrop={dropOnFolderSortGap}>
            {displayedExplorerNodes.map((node) => {
              if ('url' in node) return explorerBookmarkElements.get(node.id)
              const folder = node
              const isBookmarkSource = drag?.kind === 'bookmarks' && drag.sourceFolderIds.has(folder.id)
              const isFolderSource = drag?.kind === 'folder' && drag.folderId === folder.id
              const isSortPreview = isFolderSource && folderSortTarget !== null
              const isFolderDropDisabled = drag?.kind === 'folder' && (drag.invalidTargetIds.has(folder.id) || drag.sourceParentId === folder.id)
              const isDropTarget = dropFolderId === folder.id && !isFolderDropDisabled
              const isOrderSelected = folderSelectionSource === 'right' && selectedFolderIds.has(folder.id)
              const isSelected = isOrderSelected
              const isCut = cutFolder?.folderId === folder.id
              const dropPlacement = explorerBookmarkDropTarget?.id === folder.id ? explorerBookmarkDropTarget.placement : null

              return (
                <div
                  className={`explorer-card explorer-folder-card ${isSelected ? 'selected' : ''} ${isOrderSelected ? 'folder-order-selected' : ''} ${isCut ? 'folder-is-cut' : ''} ${isDropTarget ? 'folder-drop-target' : ''} ${isBookmarkSource ? 'source-folder' : ''} ${isFolderSource ? 'folder-drag-source' : ''} ${isSortPreview ? 'folder-sort-preview' : ''} ${isFolderDropDisabled ? 'folder-drop-disabled' : ''} ${dropPlacement ? `bookmark-drop-${dropPlacement}` : ''}`}
                  data-explorer-id={folder.id}
                  draggable={!moving && !folder.systemRoot}
                  key={folder.id}
                  onClick={(event) => selectExplorerItemOnClick(event, folder.id, true)}
                  onContextMenu={(event) => handleFolderContextMenu(event, folder)}
                  onDoubleClick={(event) => { if (!(event.ctrlKey || event.metaKey || event.shiftKey)) enterFolder(folder.id) }}
                  onDragEnd={endDrag}
                  onDragLeave={(event) => { leaveDropTarget(event, folder.id); leaveExplorerBookmarkDrop(event, folder.id) }}
                  onDragOver={(event) => allowFolderCardDrop(event, folder.id)}
                  onDragStart={(event) => {
                    if ((event.target as HTMLElement).closest('.explorer-folder-checkbox')) { event.preventDefault(); return }
                    beginFolderDrag(event, folder)
                  }}
                  onDrop={(event) => dropOnFolderCard(event, folder.id)}
                  title="单击选中并筛选书签；Ctrl / ⌘ 多选，Shift 连选，双击进入"
                >
                  <div className="explorer-card-header">
                    <div className="explorer-card-leading">
                      {renderExplorerCheckbox(folder.id, folder.title, true, Boolean(folder.systemRoot))}
                      <span className="explorer-folder-kind">文件夹</span>
                    </div>
                    <button
                      aria-label={`进入 ${folder.title}`}
                      className="explorer-card-enter-btn"
                      onClick={(event) => {
                        event.stopPropagation()
                        enterFolder(folder.id)
                      }}
                      title="进入此文件夹"
                      type="button"
                    >
                      <ArrowRight size={14} />
                    </button>
                  </div>

                  <div className="explorer-card-body explorer-folder-body">
                    <span className="explorer-card-icon-wrap" aria-hidden="true">
                      {isSelected ? <FolderOpen className="explorer-card-icon" size={34} /> : <Folder className="explorer-card-icon" size={34} />}
                    </span>
                    <div className="explorer-folder-copy">
                      <strong className="explorer-card-title" title={folder.title}>
                        {folder.title}
                      </strong>
                      <div className="explorer-card-meta">
                        <span>{folder.bookmarkCount} 书签</span>
                        {folder.children.length > 0 && <span> · {folder.children.length} 子目录</span>}
                      </div>
                    </div>
                  </div>

                  {isDropTarget && drag && (
                    <div className="explorer-card-drop-badge">
                      {drag.kind === 'folder' ? '移入此目录' : '放入此目录'}
                    </div>
                  )}
                  {isSortPreview && <div className="explorer-card-drop-badge">松开以放在这里</div>}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="explorer-folder-list">
            <div className="explorer-list-head">
              <span>名称 / 网址</span>
              <span>类型 / 书签数</span>
              <span>子文件夹</span>
              <span style={{ textAlign: 'right' }}>操作</span>
            </div>
            <div className="explorer-list-body" onDragOver={allowFolderSortGap} onDrop={dropOnFolderSortGap}>
              {displayedExplorerNodes.map((node) => {
                if ('url' in node) return explorerBookmarkElements.get(node.id)
                const folder = node
                const isBookmarkSource = drag?.kind === 'bookmarks' && drag.sourceFolderIds.has(folder.id)
                const isFolderSource = drag?.kind === 'folder' && drag.folderId === folder.id
                const isSortPreview = isFolderSource && folderSortTarget !== null
                const isFolderDropDisabled = drag?.kind === 'folder' && (drag.invalidTargetIds.has(folder.id) || drag.sourceParentId === folder.id)
                const isDropTarget = dropFolderId === folder.id && !isFolderDropDisabled
                const isOrderSelected = folderSelectionSource === 'right' && selectedFolderIds.has(folder.id)
                const isSelected = isOrderSelected
                const isCut = cutFolder?.folderId === folder.id
                const dropPlacement = explorerBookmarkDropTarget?.id === folder.id ? explorerBookmarkDropTarget.placement : null

                return (
                  <div
                    className={`explorer-list-row explorer-folder-row ${isSelected ? 'selected' : ''} ${isOrderSelected ? 'folder-order-selected' : ''} ${isCut ? 'folder-is-cut' : ''} ${isDropTarget ? 'folder-drop-target' : ''} ${isBookmarkSource ? 'source-folder' : ''} ${isSortPreview ? 'folder-sort-preview' : ''} ${isFolderDropDisabled ? 'folder-drop-disabled' : ''} ${dropPlacement ? `bookmark-drop-${dropPlacement}` : ''}`}
                    data-explorer-id={folder.id}
                    draggable={!moving && !folder.systemRoot}
                    key={folder.id}
                    onClick={(event) => selectExplorerItemOnClick(event, folder.id, true)}
                    onContextMenu={(event) => handleFolderContextMenu(event, folder)}
                    onDoubleClick={(event) => { if (!(event.ctrlKey || event.metaKey || event.shiftKey)) enterFolder(folder.id) }}
                    onDragEnd={endDrag}
                    onDragLeave={(event) => { leaveDropTarget(event, folder.id); leaveExplorerBookmarkDrop(event, folder.id) }}
                    onDragOver={(event) => allowFolderCardDrop(event, folder.id)}
                    onDragStart={(event) => {
                      if ((event.target as HTMLElement).closest('.explorer-folder-checkbox')) { event.preventDefault(); return }
                      beginFolderDrag(event, folder)
                    }}
                    onDrop={(event) => dropOnFolderCard(event, folder.id)}
                  >
                    <div className="explorer-list-col-name">
                      {renderExplorerCheckbox(folder.id, folder.title, true, Boolean(folder.systemRoot))}
                      {isSelected ? <FolderOpen className="explorer-row-icon" size={23} aria-hidden="true" /> : <Folder className="explorer-row-icon" size={23} aria-hidden="true" />}
                      <span className="explorer-folder-copy">
                        <strong title={folder.title}>{folder.title}</strong>
                        <small className="explorer-folder-kind">文件夹</small>
                      </span>
                    </div>
                    <div className="explorer-list-col-count">
                      <span className="explorer-count-badge">{folder.bookmarkCount}</span>
                    </div>
                    <div className="explorer-list-col-sub">
                      {folder.children.length > 0 ? `${folder.children.length} 个` : '—'}
                    </div>
                    <div className="explorer-list-col-actions">
                      {isSortPreview && <span className="explorer-list-sort-hint">松开放这里</span>}
                      {!isSortPreview && <button
                        className="explorer-row-enter-btn"
                        onClick={(event) => {
                          event.stopPropagation()
                          enterFolder(folder.id)
                        }}
                        title="进入文件夹"
                        type="button"
                      >
                        <span>进入</span>
                        <ArrowRight size={13} />
                      </button>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        {marqueeRectangle && <div aria-hidden="true" className="explorer-marquee" style={marqueeRectangle} />}
      </div>

      <div className="explorer-status-bar">
        {cutTitle ? <>
          <Scissors size={14} />
          <span className="explorer-clipboard-title" title={cutTitle}>已剪切：<strong data-i18n-skip>{cutTitle}</strong></span>
          <button aria-label="粘贴到当前目录" className="explorer-status-action" disabled={moving} onClick={() => void handlePaste(currentExplorerFolderId)} title="粘贴到当前目录" type="button"><Clipboard size={14} /><span>粘贴</span></button>
          <button aria-label="取消剪切" className="icon-button" disabled={moving} onClick={() => { setCutBookmark(null); setCutFolder(null) }} title="取消剪切" type="button"><X size={14} /></button>
        </> : <>
          <span className="explorer-count-summary">{`共 ${currentSubfolders.length} 个文件夹 · ${currentBookmarks.length} 个书签`}</span>
          <span className="category-selection-summary" aria-live="polite" title="空白处拖动框选，Ctrl / ⌘ 追加选择，Shift 点击连选">{selectedExplorerIds.size ? `已选择 ${selectedExplorerIds.size} 个项目` : 'Ctrl / ⌘ 多选'}</span>
        </>}
      </div>
    </aside>
  ), [
    explorerBookmarkElements,
    beginFolderDrag,
    explorerBookmarkDropTarget,
    currentExplorerFolder,
    currentExplorerFolderId,
    currentBookmarks,
    currentExplorerNodes,
    currentSubfolders,
    displayedExplorerNodes,
    cutFolder,
    cutBookmark,
    cutTitle,
    explorerScrollKey,
    drag,
    dropFolderId,
    folderSortTarget,
    endDrag,
    explorerPath,
    folderFilterQuery,
    folderLayoutMode,
    moving,
    refreshing,
    selectedFolderId,
    selectedFolderIds,
    selectedExplorerIds,
    selectExplorerItem,
    marqueeRectangle,
    startMarqueeSelection,
    captureMarqueeClick,
    folderSelectionSource,
    sortableOrderIds,
    canMoveFolderUp,
    canMoveFolderDown,
    folderSortHolding,
    folderSortBlocked,
    sortingBlocked,
    toggleFolderSelection,
    tree?.bookmarks.length,
  ])

  return <div className="category-management-page" data-mobile-panel={mobilePanel}>
    {iconDialog && <LibraryIconDialog autoStart={iconDialog.autoStart} initialScope={iconDialog.initialScope} key={iconDialog.key} language={language} onClose={() => setIconDialogOpen(false)} onProgress={setIconProgress} open={iconDialogOpen} scopes={iconDialogScopes} token={token} />}
    <div className="category-mobile-tabs" role="group" aria-label="分类工作区"><button aria-pressed={mobilePanel === 'bookmarks'} onClick={() => setMobilePanel('bookmarks')} type="button"><Link2 size={15} />书签列表{selectedIds.size > 0 && <span>{selectedIds.size}</span>}</button><button aria-pressed={mobilePanel === 'folders'} onClick={() => setMobilePanel('folders')} type="button"><Folder size={15} />文件夹浏览</button></div>
    {error && tree && <AdminToast key={error} title="操作失败" tone="error">{error}</AdminToast>}
    {notice && <AdminToast key={notice} title="已完成">{notice}</AdminToast>}
    {loading ? <section className="panel category-state"><LoaderCircle className="spin" size={30} /><strong>正在加载服务器书签库…</strong><p>正在读取服务器中的文件夹和书签。</p></section> : error && !tree ? <section className="panel category-state"><RefreshCw size={30} /><strong>服务器书签库暂时无法连接</strong><p>{error}</p><button className="primary-button" onClick={() => void load(true)} type="button"><RefreshCw size={15} /> 重新连接</button></section> : tree ? <div className="category-workspace">
      <section className="panel category-bookmarks-panel category-layout-bookmarks">
        <div className="category-bookmarks-heading">
          <h3 data-i18n-skip={selectedFolder ? true : undefined} title={selectedFolder ? selectedFolder.title : '全部书签'}>{selectedFolder ? selectedFolder.title : '全部书签'}</h3>
          <div className="category-heading-actions"><span className="category-result-count">{visibleBookmarks.length} 个结果 · {bookmarkGroups.filter((group) => group.id !== ROOT_BOOKMARK_GROUP_ID).length} 个文件夹</span><button aria-busy={!!iconProgress} aria-label={iconProgress ? '查看图标获取进度' : '获取网站图标'} className="toolbar-button category-refresh-icons" disabled={!iconProgress && !canRefreshIcons} onClick={() => openIconDialog()} title="获取选中、当前列表或全部书签的网站图标" type="button">{iconProgress ? <LoaderCircle className="spin" size={14} /> : <ImageDown size={14} />}<span>{iconProgress ? `获取中 ${iconProgress.completed}/${iconProgress.total}` : '获取图标'}</span></button></div>
        </div>
        <div className="category-bookmarks-toolbar">
          <label className="bookmark-search"><Search size={15} /><input aria-label="搜索分类书签" onChange={(event) => setQuery(event.target.value)} placeholder="搜索书签、网址或文件夹" type="search" value={query} />{query && <button aria-label="清除书签搜索" className="library-search-clear" onClick={() => setQuery('')} type="button"><X size={14} /></button>}</label>
          <div className="category-bookmarks-tools" role="group" aria-label="书签列表工具">
            <button aria-label={collapsedGroupIds.size > 0 ? '展开全部' : '收起全部文件夹'} className="icon-button" disabled={bookmarkGroups.length === 0} onClick={collapsedGroupIds.size > 0 ? expandBookmarkGroups : collapseBookmarkGroups} title={collapsedGroupIds.size > 0 ? '展开全部' : '收起全部文件夹'} type="button">{collapsedGroupIds.size > 0 ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />}</button>
            <button aria-label="刷新书签库" aria-busy={refreshing} className="icon-button" disabled={refreshing || moving} onClick={() => void load(true)} title="刷新书签库" type="button"><RefreshCw className={refreshing ? 'spin' : ''} size={15} /></button>
          </div>
        </div>
        <div className="category-bookmark-list category-layout-bookmark-list">
          <div className="category-list-header"><label className="checkbox-wrap" title="选择当前列表中的全部书签"><input aria-label="选择全部书签" checked={visibleBookmarks.length > 0 && visibleBookmarks.every((bookmark) => selectedIds.has(bookmark.id))} onChange={toggleAll} type="checkbox" /><span /></label><span className="category-list-title"><Folders size={14} />按文件夹分类</span><span>操作</span></div>
          {bookmarkGroups.length === 0 ? (
            <div className="category-empty"><Search size={25} /><strong>没有匹配的书签</strong><p>换个搜索关键词，或先选择其他文件夹。</p><button className="toolbar-button compact" onClick={() => { setQuery(''); setSelectedFolderId('all') }} type="button">显示全部书签</button></div>
          ) : (
            <CategoryVirtualList
              bookmarkGroups={displayedBookmarkGroups}
              sortHolding={sortHolding}
              folderSortHolding={folderSortHolding}
              sortableSelectedIds={sortableSelectedIds}
              selectedFolderIds={folderSelectionSource === 'left' ? selectedFolderIds : EMPTY_FOLDER_IDS}
              collapsedGroupIds={collapsedGroupIds}
              draggedIds={draggedIds}
              moving={moving}
              normalizedQuery={normalizedQuery}
              onDragEnd={endDrag}
              onDragStart={beginDrag}
              onBookmarkDragOver={(event, targetId) => {
                if (moving || normalizedQuery || drag?.kind !== 'bookmarks' || drag.ids.length !== 1 || drag.ids[0] === targetId) return
                const source = tree.bookmarks.find((bookmark) => bookmark.id === drag.ids[0])
                const target = tree.bookmarks.find((bookmark) => bookmark.id === targetId)
                if (!source || !target) { setBookmarkDropTarget(null); return }
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const placement = event.clientY < event.currentTarget.getBoundingClientRect().top + event.currentTarget.offsetHeight / 2 ? 'before' : 'after'
                setBookmarkDropTarget((current) => current?.id === targetId && current.placement === placement ? current : { id: targetId, placement })
              }}
              onBookmarkDrop={(event, targetId) => {
                if (moving || normalizedQuery || drag?.kind !== 'bookmarks' || drag.ids.length !== 1 || drag.ids[0] === targetId) return
                const source = tree.bookmarks.find((bookmark) => bookmark.id === drag.ids[0])
                const target = tree.bookmarks.find((bookmark) => bookmark.id === targetId)
                if (!source || !target) return
                event.preventDefault()
                const placement = event.clientY < event.currentTarget.getBoundingClientRect().top + event.currentTarget.offsetHeight / 2 ? 'before' : 'after'
                void reorderBookmark(drag.ids[0], targetId, placement)
              }}
              bookmarkDropTarget={bookmarkDropTarget}
              dropFolderId={dropFolderId}
              onFolderDragOver={allowDrop}
              onFolderDragLeave={leaveDropTarget}
              onFolderDrop={dropOnFolder}
              onSelectionClick={selectBookmarkRowOnClick}
              onBookmarkContextMenu={handleBookmarkContextMenu}
              onFolderContextMenu={(event, id) => { const folder = findFolder(allFolders, id); if (folder) handleFolderContextMenu(event, folder) }}
              cutBookmarkId={cutBookmark?.id ?? null}
              onToggleGroup={toggleGroup}
              onToggleGroupSelection={toggleGroupSelection}
              onToggleFolderSelection={(id) => toggleFolderSelection(id, 'left')}
              onToggleSelected={toggleSelected}
              selectedIds={displayedSelectedIds}
            />
          )}
        </div>
        <div className="category-selection-dock" aria-label="选中项目操作" role="group">
          {folderSelectionSource === 'left' && selectedVisibleFolderIds.size > 0 ? renderFolderOrderBar() : <div className="category-bulk-bar category-bookmark-bulk-bar">
            <strong className="category-selection-summary" aria-live="polite">{selectedIds.size > 0 ? `已选择 ${selectedIds.size} 个` : '未选择书签'}</strong>
            <div className="category-order-actions" aria-label="调整选中书签顺序">
              <button aria-disabled={!canStartSortUp} aria-label="上移选中书签" className={`toolbar-button category-order-button ${sortHolding === 'up' ? 'is-holding' : ''}`} onKeyDown={(event) => handleSortKeyDown(event, 'up')} onPointerDown={(event) => startSortHold(event, 'up')} title={normalizedQuery ? '清除搜索后可排序' : '分散的选中书签先合并为一组，再上移；按住连续上移'} type="button"><ArrowUp size={14} />上移</button>
              <button aria-disabled={!canStartSortDown} aria-label="下移选中书签" className={`toolbar-button category-order-button ${sortHolding === 'down' ? 'is-holding' : ''}`} onKeyDown={(event) => handleSortKeyDown(event, 'down')} onPointerDown={(event) => startSortHold(event, 'down')} title={normalizedQuery ? '清除搜索后可排序' : '分散的选中书签先合并为一组，再下移；按住连续下移'} type="button"><ArrowDown size={14} />下移</button>
            </div>
            <select aria-label="将选中的书签移动到文件夹" disabled={moving || selectedIds.size === 0} onChange={(event) => { if (event.target.value) void moveBookmarks([...selectedIds], event.target.value) }} value=""><option value="">移入文件夹…</option>{flatFolders.map((folder) => <option key={folder.id} value={folder.id}>{'　'.repeat(folder.depth)}{folder.title}</option>)}</select>
            <button className="danger-button category-delete-selected" disabled={moving || selectedIds.size === 0} onClick={() => void deleteBookmarks(selectedIds)} type="button"><Trash2 size={14} />{moving ? '处理中…' : '删除'}</button>
            <button className="toolbar-button category-clear-selection" disabled={moving || selectedIds.size === 0} onClick={() => setSelectedIds(new Set())} type="button">取消选择</button>
          </div>}
        </div>
        <p className="category-keyboard-hint">点击或勾选可多选，Shift 连选；拖到右侧文件夹归档。</p>
      </section>
      {organizationPanel}
    </div> : null}

    {contextMenu && (
      <div
        className="explorer-context-menu"
        ref={contextMenuRef}
        role="menu"
        aria-label="书签与文件夹操作"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
          buttons[next]?.focus({ preventScroll: true })
        }}
        style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
      >
        {contextMenu.bookmark ? <>
          <div className="explorer-menu-header"><Link2 size={14} /><span data-i18n-skip title={contextMenu.bookmark.title || contextMenu.bookmark.url}>{contextMenu.bookmark.title || contextMenu.bookmark.url}</span></div>
          <div className="explorer-menu-divider" />
          <button role="menuitem" className="explorer-menu-item" disabled={moving} onClick={() => handleCutBookmark(contextMenu.bookmark!)} type="button"><Scissors size={15} /><span>剪切</span></button>
          <button role="menuitem" className="explorer-menu-item" disabled={moving || !cutTitle} onClick={() => void handlePaste(contextMenu.bookmark!.parentId)} title="粘贴到此书签所在文件夹" type="button"><Clipboard size={15} /><span>粘贴</span></button>
          <button role="menuitem" className="explorer-menu-item" disabled={iconProgress !== null || !getLibraryFaviconOrigin(contextMenu.bookmark.url)} onClick={() => openIconDialog(contextMenu.bookmark!)} type="button"><ImageDown size={15} /><span>获取网站图标</span></button>
          <div className="explorer-menu-divider" />
          <button role="menuitem" className="explorer-menu-item danger" disabled={moving} onClick={() => void deleteBookmarks([contextMenu.bookmark!.id])} type="button"><Trash2 size={15} /><span>删除</span></button>
        </> : contextMenu.folder ? (
          <>
            <div className="explorer-menu-header">
              <Folder size={14} />
              <span data-i18n-skip title={contextMenu.folder.title}>{contextMenu.folder.title}</span>
            </div>
            <div className="explorer-menu-divider" />
            <button
              role="menuitem"
              className="explorer-menu-item"
              onClick={() => {
                const f = contextMenu.folder!
                setContextMenu(null)
                enterFolder(f.id)
              }}
              type="button"
            >
              <FolderOpen size={15} />
              <span>进入 / 打开</span>
            </button>
            <button
              role="menuitem"
              className="explorer-menu-item"
              disabled={Boolean(contextMenu.folder.systemRoot)}
              onClick={() => openRenameModal(contextMenu.folder!)}
              type="button"
            >
              <Edit3 size={15} />
              <span>重命名</span>
            </button>
            <button
              role="menuitem"
              className="explorer-menu-item"
              disabled={Boolean(contextMenu.folder.systemRoot)}
              onClick={() => handleCutFolder(contextMenu.folder!)}
              type="button"
            >
              <Scissors size={15} />
              <span>剪切</span>
            </button>
            {cutTitle && cutFolder?.folderId !== contextMenu.folder.id && (
              <button
                role="menuitem"
                className="explorer-menu-item"
                disabled={moving}
                onClick={() => void handlePaste(contextMenu.folder!.id)}
                type="button"
              >
                <Clipboard size={15} />
                <span>粘贴到此目录</span>
              </button>
            )}
            <button
              role="menuitem"
              className="explorer-menu-item"
              onClick={() => openCreateModal(contextMenu.folder!.id)}
              type="button"
            >
              <FolderPlus size={15} />
              <span>新建子文件夹</span>
            </button>
            <div className="explorer-menu-divider" />
            <button
              role="menuitem"
              className="explorer-menu-item"
              disabled={Boolean(contextMenu.folder.systemRoot)}
              onClick={() => void handleDissolveFolder(contextMenu.folder!)}
              type="button"
            >
              <Folders size={15} />
              <span>解散文件夹</span>
            </button>
            <button
              role="menuitem"
              className="explorer-menu-item danger"
              disabled={Boolean(contextMenu.folder.systemRoot)}
              onClick={() => void handleDeleteFolder(contextMenu.folder!)}
              type="button"
            >
              <Trash2 size={15} />
              <span>删除</span>
            </button>
          </>
        ) : (
          <>
            <div className="explorer-menu-header">
              <Home size={14} />
              <span>{currentExplorerFolder ? currentExplorerFolder.title : '全部收藏夹'}</span>
            </div>
            <div className="explorer-menu-divider" />
            <button
              role="menuitem"
              className="explorer-menu-item"
              onClick={() => openCreateModal(currentExplorerFolderId)}
              type="button"
            >
              <FolderPlus size={15} />
              <span>新建文件夹</span>
            </button>
            {cutTitle && (
              <button
                role="menuitem"
                className="explorer-menu-item"
                disabled={moving}
                onClick={() => void handlePaste(currentExplorerFolderId)}
                type="button"
              >
                <Clipboard size={15} />
                <span>粘贴到当前目录</span>
              </button>
            )}
            {currentExplorerFolderId && (
              <button
                role="menuitem"
                className="explorer-menu-item"
                onClick={() => {
                  setContextMenu(null)
                  navigateUp()
                }}
                type="button"
              >
                <ArrowLeft size={15} />
                <span>返回上一级</span>
              </button>
            )}
            <button
              role="menuitem"
              className="explorer-menu-item"
              onClick={() => {
                setContextMenu(null)
                void load(true)
              }}
              type="button"
            >
              <RefreshCw size={15} />
              <span>刷新</span>
            </button>
          </>
        )}
      </div>
    )}

    {folderModal && (
      <div className="explorer-modal-backdrop" onClick={() => { if (!moving) setFolderModal(null) }}>
        <div aria-labelledby="category-folder-modal-title" aria-modal="true" ref={folderDialogRef} role="dialog" tabIndex={-1} className="explorer-modal-card" onClick={(e) => e.stopPropagation()}>
          <div className="explorer-modal-head">
            <div className="explorer-modal-title">
              {folderModal.type === 'rename' ? <Edit3 size={18} /> : <FolderPlus size={18} />}
              <h4 id="category-folder-modal-title">{folderModal.type === 'rename' ? '重命名文件夹' : '新建文件夹'}</h4>
            </div>
            <button
              aria-label="关闭"
              className="explorer-modal-close"
              disabled={moving}
              onClick={() => setFolderModal(null)}
              type="button"
            >
              <X size={16} />
            </button>
          </div>
          <form
            className="explorer-modal-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (folderModal.type === 'rename' && folderModal.folderId) {
                void handleRenameFolder(folderModal.folderId, modalInputTitle)
              } else {
                void handleCreateFolder(modalInputTitle, folderModal.parentId ?? null)
              }
            }}
          >
            <label className="explorer-modal-label">
              <span>文件夹名称</span>
              <input
                data-autofocus
                disabled={moving}
                className="explorer-modal-input"
                maxLength={100}
                onChange={(e) => setModalInputTitle(e.target.value)}
                onFocus={(e) => e.target.select()}
                placeholder="请输入文件夹名称..."
                required
                type="text"
                value={modalInputTitle}
              />
            </label>
            <div className="explorer-modal-foot">
              <button
                className="secondary-button"
                disabled={moving}
              onClick={() => setFolderModal(null)}
                type="button"
              >
                取消
              </button>
              <button
                className="primary-button"
                disabled={!modalInputTitle.trim() || moving}
                type="submit"
              >
                {moving ? '处理中…' : folderModal.type === 'rename' ? '保存' : '创建'}
              </button>
            </div>
          </form>
        </div>
      </div>
    )}
  </div>
}

const GROUP_HEADER_HEIGHT = 48
const BOOKMARK_ROW_HEIGHT = 54

type VirtualRowItem =
  | { kind: 'group'; id: string; group: ReturnType<typeof groupBookmarksByFolder>[number]; collapsed: boolean }
  | { kind: 'bookmark'; id: string; bookmark: api.BookmarkItem; groupId: string }

const CategoryVirtualList = memo(function CategoryVirtualList({
  bookmarkGroups,
  sortHolding,
  folderSortHolding,
  sortableSelectedIds,
  selectedFolderIds,
  collapsedGroupIds,
  normalizedQuery,
  selectedIds,
  draggedIds,
  moving,
  onToggleGroup,
  onToggleGroupSelection,
  onToggleFolderSelection,
  onToggleSelected,
  onSelectionClick,
  onBookmarkContextMenu,
  onFolderContextMenu,
  cutBookmarkId,
  onDragStart,
  onDragEnd,
  onBookmarkDragOver,
  onBookmarkDrop,
  bookmarkDropTarget,
  dropFolderId,
  onFolderDragOver,
  onFolderDragLeave,
  onFolderDrop,
}: {
  bookmarkGroups: ReturnType<typeof groupBookmarksByFolder>
  sortHolding: SortDirection | null
  folderSortHolding: SortDirection | null
  sortableSelectedIds: Set<string>
  selectedFolderIds: Set<string>
  collapsedGroupIds: Set<string>
  normalizedQuery: string
  selectedIds: Set<string>
  draggedIds: string[]
  moving: boolean
  onToggleGroup: (id: string) => void
  onToggleGroupSelection: (bookmarks: api.BookmarkItem[]) => void
  onToggleFolderSelection: (id: string) => void
  onToggleSelected: (id: string) => void
  onSelectionClick: (event: ReactMouseEvent<HTMLDivElement>, id: string, orderedIds: string[]) => void
  onBookmarkContextMenu: (event: ReactMouseEvent, bookmark: api.BookmarkItem) => void
  onFolderContextMenu: (event: ReactMouseEvent, id: string) => void
  cutBookmarkId: string | null
  onDragStart: (event: DragEvent<HTMLElement>, id: string) => void
  onDragEnd: () => void
  onBookmarkDragOver: (event: DragEvent<HTMLDivElement>, id: string) => void
  onBookmarkDrop: (event: DragEvent<HTMLDivElement>, id: string) => void
  bookmarkDropTarget: BookmarkDropTarget
  dropFolderId: string | null
  onFolderDragOver: (event: DragEvent<HTMLElement>, id: string | null) => void
  onFolderDragLeave: (event: DragEvent<HTMLElement>, id: string | null) => void
  onFolderDrop: (event: DragEvent<HTMLElement>, id: string | null) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(600)

  const items = useMemo<VirtualRowItem[]>(() => {
    const list: VirtualRowItem[] = []
    for (const group of bookmarkGroups) {
      const collapsed = !normalizedQuery && collapsedGroupIds.has(group.id)
      list.push({ kind: 'group', id: `group-${group.id}`, group, collapsed })
      if (!collapsed) {
        for (const bookmark of group.bookmarks) {
          list.push({ kind: 'bookmark', id: `bookmark-${bookmark.id}`, bookmark, groupId: group.id })
        }
      }
    }
    return list
  }, [bookmarkGroups, collapsedGroupIds, normalizedQuery])

  useEffect(() => {
    if (!sortHolding || sortableSelectedIds.size === 0) return
    const selectedId = sortHolding === 'up'
      ? items.find((item) => item.kind === 'bookmark' && sortableSelectedIds.has(item.bookmark.id))?.id
      : [...items].reverse().find((item) => item.kind === 'bookmark' && sortableSelectedIds.has(item.bookmark.id))?.id
    const index = items.findIndex((item) => item.id === selectedId)
    if (index < 0) return
    const container = containerRef.current
    if (!container) return
    const itemTop = items.slice(0, index).reduce((height, item) => height + (item.kind === 'group' ? GROUP_HEADER_HEIGHT : BOOKMARK_ROW_HEIGHT), 0)
    const itemBottom = itemTop + BOOKMARK_ROW_HEIGHT
    if (itemTop < container.scrollTop) {
      container.scrollTop = itemTop
      setScrollTop(itemTop)
    } else if (itemBottom > container.scrollTop + container.clientHeight) {
      const nextScrollTop = itemBottom - container.clientHeight
      container.scrollTop = nextScrollTop
      setScrollTop(nextScrollTop)
    }
  }, [items, sortHolding, sortableSelectedIds])

  useEffect(() => {
    if (!folderSortHolding || selectedFolderIds.size === 0) return
    const selectedId = folderSortHolding === 'up'
      ? items.find((item) => item.kind === 'group' && selectedFolderIds.has(item.group.id))?.id
      : [...items].reverse().find((item) => item.kind === 'group' && selectedFolderIds.has(item.group.id))?.id
    const index = items.findIndex((item) => item.id === selectedId)
    if (index < 0) return
    const container = containerRef.current
    if (!container) return
    const itemTop = items.slice(0, index).reduce((height, item) => height + (item.kind === 'group' ? GROUP_HEADER_HEIGHT : BOOKMARK_ROW_HEIGHT), 0)
    const itemBottom = itemTop + GROUP_HEADER_HEIGHT
    if (itemTop < container.scrollTop) {
      container.scrollTop = itemTop
      setScrollTop(itemTop)
    } else if (itemBottom > container.scrollTop + container.clientHeight) {
      const nextScrollTop = itemBottom - container.clientHeight
      container.scrollTop = nextScrollTop
      setScrollTop(nextScrollTop)
    }
  }, [folderSortHolding, items, selectedFolderIds])

  const orderedBookmarkIds = useMemo(
    () => items.flatMap((item) => item.kind === 'bookmark' ? [item.bookmark.id] : []),
    [items],
  )

  const itemHeights = useMemo(() => {
    return items.map((item) => (item.kind === 'group' ? GROUP_HEADER_HEIGHT : BOOKMARK_ROW_HEIGHT))
  }, [items])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const handleScroll = () => {
      setScrollTop(container.scrollTop)
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height)
      }
    })

    container.addEventListener('scroll', handleScroll, { passive: true })
    observer.observe(container)
    setViewportHeight(container.clientHeight)
    setScrollTop(container.scrollTop)

    return () => {
      container.removeEventListener('scroll', handleScroll)
      observer.disconnect()
    }
  }, [])

  const win = useMemo(() => {
    return getVariableVirtualWindow(itemHeights, scrollTop, viewportHeight, 8)
  }, [itemHeights, scrollTop, viewportHeight])

  const visibleItems = useMemo(() => {
    return items.slice(win.start, win.end)
  }, [items, win.start, win.end])

  return (
    <div
      className="category-virtual-scroll-container"
      ref={containerRef}
      style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}
    >
      <div
        className="category-virtual-phantom"
        style={{ height: `${win.totalSize}px`, position: 'relative', width: '100%' }}
      >
        <div
          className="category-virtual-content"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            transform: `translateY(${win.offset}px)`,
          }}
        >
          {visibleItems.map((item) => {
            if (item.kind === 'group') {
              const group = item.group
              const groupSelectedCount = group.bookmarks.filter((bookmark) => selectedIds.has(bookmark.id)).length
              const groupAllSelected = group.bookmarks.length > 0 && groupSelectedCount === group.bookmarks.length
              const isRootGroup = group.id === ROOT_BOOKMARK_GROUP_ID
              const groupPartiallySelected = isRootGroup && groupSelectedCount > 0 && !groupAllSelected
              const isFolderSelected = selectedFolderIds.has(group.id)

              return (
                <div
                  className={`category-bookmark-group-header ${item.collapsed ? 'collapsed' : ''} ${isFolderSelected ? 'folder-selected' : ''} ${dropFolderId === (isRootGroup ? ROOT_FOLDER_DROP_ID : group.id) ? 'folder-drop-target' : ''}`}
                  data-folder-id={isRootGroup ? ROOT_FOLDER_DROP_ID : group.id}
                  onContextMenu={(event) => onFolderContextMenu(event, group.id)}
                  key={item.id}
                  onDragOver={(event) => onFolderDragOver(event, isRootGroup ? null : group.id)}
                  onDragLeave={(event) => onFolderDragLeave(event, isRootGroup ? null : group.id)}
                  onDrop={(event) => onFolderDrop(event, isRootGroup ? null : group.id)}
                  style={{
                    '--folder-depth': group.depth,
                    display: 'grid',
                    gridTemplateColumns: '24px 26px minmax(0, 1fr) auto',
                    alignItems: 'center',
                    paddingLeft: `${10 + Math.min(group.depth, 4) * 12}px`,
                    height: `${GROUP_HEADER_HEIGHT}px`,
                    boxSizing: 'border-box',
                  } as React.CSSProperties}
                >
                  <label className={`checkbox-wrap category-group-checkbox ${groupPartiallySelected ? 'partial' : ''}`} title={isRootGroup ? '选择根目录书签' : '选择这个文件夹以调整顺序'}>
                    <input
                      aria-label={isRootGroup ? `选择 ${group.path} 中的全部书签` : `选择文件夹 ${group.path}`}
                      disabled={Boolean(group.systemRoot)}
                      checked={isRootGroup ? groupAllSelected : isFolderSelected}
                      onChange={() => isRootGroup ? onToggleGroupSelection(group.bookmarks) : onToggleFolderSelection(group.id)}
                      ref={(node) => {
                        if (node) node.indeterminate = groupPartiallySelected
                      }}
                      type="checkbox"
                    />
                    <span />
                  </label>
                  <button
                    aria-expanded={!item.collapsed}
                    aria-label={`${item.collapsed ? '展开' : '收起'} ${group.path}`}
                    className="category-group-toggle"
                    onClick={() => onToggleGroup(group.id)}
                    type="button"
                  >
                    {item.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                  </button>
                  <button
                    className="category-group-summary"
                    onClick={() => onToggleGroup(group.id)}
                    title={group.path !== group.title ? group.path : undefined}
                    type="button"
                  >
                    <span className="category-group-icon">
                      {item.collapsed ? <Folder size={16} /> : <FolderOpen size={16} />}
                    </span>
                    <span><strong>{group.title}</strong></span>
                  </button>
                  {group.bookmarks.length > 0 && !isRootGroup && <button aria-label={`选择 ${group.path} 中的全部书签`} className="category-group-bookmark-select" onClick={() => onToggleGroupSelection(group.bookmarks)} title="选择本组书签" type="button">{groupAllSelected ? '已选书签' : `选书签 · ${group.bookmarks.length}`}</button>}
                  {(isRootGroup || group.bookmarks.length === 0) && <span className="folder-count-badge">{group.bookmarks.length}</span>}
                </div>
              )
            }

            const bookmark = item.bookmark
            const isSelected = selectedIds.has(bookmark.id)
            const isDragging = draggedIds.includes(bookmark.id)

            return (
              <div
                className={`category-bookmark-row ${isSelected ? 'selected' : ''} ${isDragging ? 'dragging' : ''} ${cutBookmarkId === bookmark.id ? 'bookmark-is-cut' : ''} ${bookmarkDropTarget?.id === bookmark.id ? `bookmark-drop-${bookmarkDropTarget.placement}` : ''}`}
                data-bookmark-id={bookmark.id}
                draggable={!moving}
                key={item.id}
                onDragEnd={onDragEnd}
                onDragOver={(event) => onBookmarkDragOver(event, bookmark.id)}
                onDragStart={(event) => onDragStart(event, bookmark.id)}
                onDrop={(event) => onBookmarkDrop(event, bookmark.id)}
                onClick={(event) => onSelectionClick(event, bookmark.id, orderedBookmarkIds)}
                onContextMenu={(event) => onBookmarkContextMenu(event, bookmark)}
                style={{ height: `${BOOKMARK_ROW_HEIGHT}px`, boxSizing: 'border-box' }}
              >
                <label className="checkbox-wrap" onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
                  <input
                    aria-label={`选择书签 ${bookmark.title || bookmark.url}`}
                    checked={isSelected}
                    onChange={() => onToggleSelected(bookmark.id)}
                    type="checkbox"
                  />
                  <span />
                </label>
                <button
                  aria-label={`拖动 ${bookmark.title || bookmark.url}`}
                  className="category-drag-handle"
                  title="拖到书签前后调整位置，或拖到文件夹中归档"
                  type="button"
                >
                  <GripVertical size={16} />
                </button>
                <div className="category-bookmark-info">
                  <LibrarySiteIcon title={bookmark.title} url={bookmark.url} />
                  <div>
                    <strong title={bookmark.title}>{bookmark.title || '未命名书签'}</strong>
                    <small>{getHost(bookmark.url)}</small>
                  </div>
                </div>
                <a
                  aria-label={`打开 ${bookmark.title || bookmark.url}`}
                  className="bookmark-open-link"
                  href={bookmark.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  <ExternalLinkIcon />
                </a>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
})

function toggleSet(current: Set<string>, id: string) { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next }
function allFolderIds(folders: api.BookmarkFolder[]): string[] { return folders.flatMap((folder) => [folder.id, ...allFolderIds(folder.children)]) }
function findFolder(folders: api.BookmarkFolder[], id: string): api.BookmarkFolder | null { for (const folder of folders) { if (folder.id === id) return folder; const match = findFolder(folder.children, id); if (match) return match } return null }
function flattenFolders(folders: api.BookmarkFolder[], depth = 0): FlatBookmarkFolder[] { return flattenBookmarkFolders(folders, depth) }
function getHost(value: string) { try { return new URL(value).hostname.replace(/^www\./, '') } catch { return value } }
function readableError(error: unknown, fallback: string) { if (error instanceof api.ApiRequestError) { if (error.status === 401) return '登录已过期，请重新登录。'; if (error.status === 409) return '数据已变化，请刷新后重试。'; if (error.status === 423) return '数据正在被其他操作使用，请稍后再试。'; return error.message } return error instanceof Error ? error.message : fallback }
function ExternalLinkIcon() { return <ExternalLink size={13} strokeWidth={1.8} /> }
