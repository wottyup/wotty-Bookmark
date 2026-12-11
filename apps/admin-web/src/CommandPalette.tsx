import { BookmarkIcon as Bookmark } from './BookmarkIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useModalDialog } from './use-modal-dialog'
import {
  ArrowRight,
  Compass,
  Copy,
  ExternalLink,
  Folder,
  FolderPlus,
  Languages,
  Palette,
  Plus,
  Search,
  X,
} from './icons'
import * as api from './api'
import { copyText } from './clipboard'
import { buildCommandItems, flattenLibraryFolders, type CommandItem, type CommandPageEntry } from './command-palette'
import { showAdminToast } from './admin-prompts'
import type { Locale } from './i18n'
import { LibrarySiteIcon } from './LibrarySiteIcon'

type CommandPaletteProps = {
  open: boolean
  token: string
  language: Locale
  pages: CommandPageEntry[]
  onClose: () => void
  onNavigate: (section: string, options?: { folderId?: string | null }) => void
  onOpenQuickCreate: (kind: 'bookmark' | 'folder') => void
  onCycleTheme: () => void
  onToggleLanguage: () => void
}

export function CommandPalette({
  open,
  token,
  language,
  pages,
  onClose,
  onNavigate,
  onOpenQuickCreate,
  onCycleTheme,
  onToggleLanguage,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [library, setLibrary] = useState<api.LibraryTree | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const dialogRef = useModalDialog(open, onClose)
  const [activeIndex, setActiveIndex] = useState(0)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const isEn = language === 'en'

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    setCopiedId(null)
    setLibrary(null)
    setLoadError(false)
    let cancelled = false
    setLoading(true)
    void api.getLibrary(token)
      .then((next) => {
        if (!cancelled) setLibrary(next)
      })
      .catch(() => { if (!cancelled) setLoadError(true) })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [open, token, retry])

  const flatFolders = useMemo(() => flattenLibraryFolders(library?.folders ?? []), [library])

  const actionItems = useMemo(() => [
    {
      actionId: 'create-bookmark' as const,
      title: isEn ? 'New Bookmark' : '新建书签',
      subtitle: isEn ? 'Add a link directly to your server library' : '直接保存到服务器书签库',
      keywords: 'new bookmark add create 新建 书签 添加 收藏',
    },
    {
      actionId: 'create-folder' as const,
      title: isEn ? 'New Folder' : '新建文件夹',
      subtitle: isEn ? 'Create a new folder in server library' : '在服务器书签库中创建目录',
      keywords: 'new folder add create 新建 文件夹 目录',
    },
    {
      actionId: 'cycle-theme' as const,
      title: isEn ? 'Switch Theme' : '切换界面主题',
      subtitle: isEn ? 'Cycle Light, Dark, and Warm themes' : '在浅色、深色与暖色主题间切换',
      keywords: 'theme dark light warm 主题 浅色 深色 暖色 夜间',
    },
    {
      actionId: 'toggle-language' as const,
      title: isEn ? 'Switch to 简体中文' : '切换为 English',
      subtitle: isEn ? 'Change admin display language immediately' : '立即切换管理后台界面语言',
      keywords: 'language english chinese 语言 英文 中文',
    },
  ], [isEn])

  const items = useMemo(
    () => buildCommandItems({
      query,
      pages,
      folders: flatFolders,
      bookmarks: library?.bookmarks ?? [],
      actionItems,
    }),
    [query, pages, flatFolders, library, actionItems],
  )

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open, items.length])

  if (!open) return null

  function executeItem(item: CommandItem) {
    if (item.group === 'actions') {
      onClose()
      if (item.actionId === 'create-bookmark') onOpenQuickCreate('bookmark')
      else if (item.actionId === 'create-folder') onOpenQuickCreate('folder')
      else if (item.actionId === 'cycle-theme') onCycleTheme()
      else if (item.actionId === 'toggle-language') onToggleLanguage()
      return
    }
    if (item.group === 'pages') {
      onClose()
      onNavigate(item.sectionId)
      return
    }
    if (item.group === 'folders') {
      onClose()
      onNavigate('categories', { folderId: item.folderId })
      return
    }
    if (item.group === 'bookmarks') {
      window.open(item.bookmark.url, '_blank', 'noopener,noreferrer')
      onClose()
    }
  }

  async function copyBookmarkUrl(bookmark: api.LibraryBookmark) {
    const copied = await copyText(bookmark.url)
    if (copied) {
      setCopiedId(bookmark.id)
      showAdminToast(isEn ? 'Bookmark URL copied' : '已复制书签网址', { tone: 'success' })
    } else {
      showAdminToast(isEn ? 'Failed to copy URL' : '复制网址失败', { tone: 'error' })
    }
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (items.length > 0) setActiveIndex((current) => (current + 1) % items.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (items.length > 0) setActiveIndex((current) => (current - 1 + items.length) % items.length)
      return
    }
    if (event.key === 'Enter' && items[activeIndex]) {
      event.preventDefault()
      executeItem(items[activeIndex])
    }
  }

  const groupLabels: Record<CommandItem['group'], string> = {
    actions: isEn ? 'Quick Actions' : '快捷操作',
    pages: isEn ? 'Pages' : '页面导航',
    folders: isEn ? 'Folders' : '书签文件夹',
    bookmarks: isEn ? 'Bookmarks' : '书签',
  }

  function renderIcon(item: CommandItem) {
    if (item.group === 'actions') {
      if (item.actionId === 'create-bookmark') return <Plus size={15} />
      if (item.actionId === 'create-folder') return <FolderPlus size={15} />
      if (item.actionId === 'cycle-theme') return <Palette size={15} />
      return <Languages size={15} />
    }
    if (item.group === 'pages') return <Compass size={15} />
    if (item.group === 'folders') return <Folder size={15} />
    return <LibrarySiteIcon title={item.title} url={item.bookmark.url} />
  }

  let lastGroup: CommandItem['group'] | null = null

  return createPortal(
    <div
      className="command-palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="presentation"
    >
      <section
        aria-label={isEn ? 'Command Palette' : '全局命令面板'}
        aria-modal="true"
        className="command-palette-dialog"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="command-palette-input-row">
          <Search className="command-palette-search-icon" size={17} />
          <input
            aria-label={isEn ? 'Search bookmarks, folders, pages or actions' : '搜索书签、文件夹、页面或操作'}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="command-results"
            aria-activedescendant={items[activeIndex] ? `command-result-${activeIndex}` : undefined}
            data-autofocus
            onKeyDown={handleKeyDown}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={isEn ? 'Search bookmarks, folders, pages or actions…' : '搜索书签、文件夹、后台页面或快捷操作…'}
            ref={inputRef}
            type="search"
            value={query}
          />
          {query && (
            <button
              aria-label={isEn ? 'Clear search' : '清空搜索'}
              className="command-palette-clear"
              onClick={() => setQuery('')}
              type="button"
            >
              <X size={14} />
            </button>
          )}
          <button aria-label={isEn ? 'Close search' : '关闭搜索'} className="command-palette-esc" onClick={onClose} type="button"><kbd>Esc</kbd></button>
        </div>

        {loadError && <div className="command-palette-status" role="status"><span>{isEn ? 'Bookmarks unavailable. Pages and actions are still available.' : '书签暂时无法读取，页面与快捷操作仍可使用。'}</span><button className="text-action" onClick={() => setRetry((value) => value + 1)} type="button">{isEn ? 'Retry' : '重试'}</button></div>}
        <div aria-label={isEn ? 'Search results' : '搜索结果'} id="command-results" className="command-palette-results" ref={listRef} role="listbox">
          {loading && !library && (
            <div className="command-palette-status">
              {isEn ? 'Loading server bookmarks…' : '正在加载书签索引…'}
            </div>
          )}

          {items.length === 0 ? (
            <div className="command-palette-empty">
              <Bookmark size={22} />
              <strong>{isEn ? 'No matching results' : '没有匹配的结果'}</strong>
              <p>{isEn ? 'Try another keyword or clear the search.' : '试试输入书签标题、域名、文件夹或页面名称。'}</p>
            </div>
          ) : (
            items.map((item, index) => {
              const showGroup = item.group !== lastGroup
              lastGroup = item.group
              const isActive = index === activeIndex
              return (
                <div key={item.key}>
                  {showGroup && <div className="command-palette-group-label">{groupLabels[item.group]}</div>}
                  <div
                    id={`command-result-${index}`}
                    aria-selected={isActive}
                    className={`command-palette-item ${isActive ? 'is-active' : ''}`}
                    data-active={isActive ? 'true' : undefined}
                    onClick={() => executeItem(item)}
                    onMouseEnter={() => setActiveIndex(index)}
                    role="option"
                  >
                    <span className={`command-palette-item-icon is-${item.group}`}>
                      {renderIcon(item)}
                    </span>
                    <div className="command-palette-item-copy" data-i18n-skip>
                      <strong>{item.title}</strong>
                      {item.subtitle && <small>{item.subtitle}</small>}
                    </div>
                    <div className="command-palette-item-meta">
                      {item.group === 'folders' && (
                        <span className="command-palette-count">{item.bookmarkCount}</span>
                      )}
                      {item.group === 'bookmarks' && (
                        <>
                          <ExternalLink className="command-palette-action-arrow" size={14} />
                        </>
                      )}
                      {item.group !== 'bookmarks' && (
                        <ArrowRight className="command-palette-action-arrow" size={14} />
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        <footer className="command-palette-footer">
          {items[activeIndex]?.group === 'bookmarks' && <button className="text-action" onClick={() => { const item = items[activeIndex]; if (item?.group === 'bookmarks') void copyBookmarkUrl(item.bookmark) }} type="button"><Copy size={13} />{copiedId === (items[activeIndex] as { bookmark?: api.LibraryBookmark }).bookmark?.id ? (isEn ? 'Copied' : '已复制') : (isEn ? 'Copy URL' : '复制网址')}</button>}
          <span><kbd>↑</kbd><kbd>↓</kbd> {isEn ? 'Navigate' : '选择'}</span>
          <span><kbd>↵</kbd> {isEn ? 'Open / Run' : '打开 / 执行'}</span>
          <span><kbd>ESC</kbd> {isEn ? 'Close' : '关闭'}</span>
        </footer>
      </section>
    </div>, document.body
  )
}
