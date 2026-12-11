import { BookmarkIcon as Bookmark } from './BookmarkIcon'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Cloud, Copy, Folder, FolderPlus, FolderTree, Globe2, Link2, Plus, RefreshCw, Search, Upload } from './icons'
import * as api from './api'
import type { Locale } from './i18n'
import { flattenLibraryFolders } from './command-palette'
import { LIBRARY_UPDATED_EVENT } from './library-events'
import { LibrarySiteIcon } from './LibrarySiteIcon'
import { copyText } from './clipboard'
import { showAdminToast } from './admin-prompts'

export function WorkspaceOverview({ token, language, navigate, onCreate, onSearch }: {
  token: string
  language: Locale
  navigate: (section: string, options?: { folderId?: string | null }) => void
  onCreate: (kind: 'bookmark' | 'folder') => void
  onSearch: () => void
}) {
  const en = language === 'en'
  const [library, setLibrary] = useState<api.LibraryTree | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestRef = useRef(0)
  const load = useCallback(async () => {
    const requestId = ++requestRef.current
    setLoading(true)
    const [libraryResult] = await Promise.allSettled([api.getLibrary(token)])
    if (requestId !== requestRef.current) return
    if (libraryResult.status === 'fulfilled') { setLibrary(libraryResult.value); setError('') }
    else setError(libraryResult.reason instanceof Error ? libraryResult.reason.message : 'Unable to load library')
    setLoading(false)
  }, [token])
  useEffect(() => {
    void load()
    const refresh = () => { void load() }
    window.addEventListener(LIBRARY_UPDATED_EVENT, refresh)
    return () => { requestRef.current += 1; window.removeEventListener(LIBRARY_UPDATED_EVENT, refresh) }
  }, [load])
  const folders = useMemo(() => flattenLibraryFolders(library?.folders ?? []), [library])
  const summary = useMemo(() => {
    const sites = new Set<string>()
    const counts = new Map<string | null, number>()
    for (const bookmark of library?.bookmarks ?? []) {
      try { sites.add(new URL(bookmark.url).hostname) } catch { /* Legacy invalid links have no host. */ }
      counts.set(bookmark.parentId, (counts.get(bookmark.parentId) ?? 0) + 1)
    }
    return { sites: sites.size, folders: folders.map((folder) => ({ ...folder, count: counts.get(folder.id) ?? 0 })).sort((a, b) => b.count - a.count).slice(0, 5) }
  }, [library, folders])
  const stats = [
    { icon: Bookmark, label: en ? 'Saved bookmarks' : '已收藏书签', value: library?.bookmarks.length, description: en ? 'Browse your library' : '浏览全部收藏', section: 'categories' },
    { icon: Folder, label: en ? 'Folders' : '书签文件夹', value: library ? folders.length : undefined, description: en ? 'Keep things in order' : '整理收藏层级', section: 'categories' },
    { icon: Globe2, label: en ? 'Websites' : '收藏的网站', value: library ? summary.sites : undefined, description: en ? 'Discover saved resources' : '找回有用的资源', section: 'categories' },
  ]
  async function copyUrl(url: string) {
    const copied = await copyText(url)
    showAdminToast(copied ? (en ? 'URL copied' : '已复制书签网址') : (en ? 'Could not copy URL' : '复制网址失败'), { tone: copied ? 'success' : 'error' })
  }

  return <div className="overview-page workspace-overview">
    <section className="workspace-welcome">
      <div><p className="workspace-date">{new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())}</p></div>
      <button className="toolbar-button" onClick={() => navigate('import-export')} type="button"><Upload size={16} />{en ? 'Import bookmarks' : '导入已有书签'}</button>
    </section>
    {error && <div className="workspace-load-error" role="alert"><span>{en ? 'Library could not be refreshed. ' : '书签库暂时无法刷新。'}{error}</span><button className="toolbar-button compact" disabled={loading} onClick={() => void load()} type="button"><RefreshCw size={14} />{en ? 'Retry' : '重试'}</button></div>}
    <div className="workspace-stat-strip" aria-busy={loading}>
      {stats.map(({ icon: Icon, label, value, description, section }) => <button className="workspace-stat" key={label} onClick={() => navigate(section)} type="button"><div><span className="workspace-stat-icon"><Icon size={16} /></span><span>{label}</span></div><strong>{value === undefined ? '—' : value.toLocaleString(language)}</strong><small>{description}<ArrowUpRight size={14} /></small></button>)}
    </div>
    <div className="workspace-overview-columns">
      <div className="workspace-overview-main">
        <section className="panel overview-library-preview">
          <div className="panel-heading"><div><h3>{en ? 'From your library' : '书签速览'}</h3><p>{en ? 'A few of your bookmarks, in library order.' : '按书签库顺序，快速回到你的收藏。'}</p></div><button className="text-action" onClick={() => navigate('categories')} type="button">{en ? 'View all' : '查看全部'}<ArrowRight size={14} /></button></div>
          {loading && !library ? <div className="overview-skeleton" role="status" aria-label={en ? 'Loading bookmarks' : '正在加载书签'}>{[0, 1, 2, 3].map((i) => <div key={i}><span /><i /><b /></div>)}</div> : library?.bookmarks.length ? <div className="overview-bookmark-list">{library.bookmarks.slice(0, 6).map((bookmark) => <div className="overview-bookmark" key={bookmark.id}><LibrarySiteIcon title={bookmark.title} url={bookmark.url} /><a data-i18n-skip href={bookmark.url} rel="noopener noreferrer" target="_blank"><strong>{bookmark.title || bookmark.url}</strong><small>{bookmark.folderPath}</small></a><button aria-label={`${en ? 'Copy URL for' : '复制网址'} ${bookmark.title}`} className="icon-button" onClick={() => void copyUrl(bookmark.url)} title={en ? 'Copy URL' : '复制网址'} type="button"><Copy size={14} /></button><a aria-label={`${en ? 'Open' : '打开'} ${bookmark.title}`} className="icon-button" href={bookmark.url} rel="noopener noreferrer" target="_blank"><ArrowUpRight size={17} /></a></div>)}</div> : <div className="workspace-empty"><Bookmark size={28} /><h3>{error ? (en ? 'Your library is unavailable' : '暂时无法读取收藏') : (en ? 'Start with a good find' : '从第一条好书签开始')}</h3><p>{en ? 'Save a link or import bookmarks from your browser.' : '保存一个网址，或导入浏览器里已有的收藏。'}</p><button className="primary-button" onClick={() => onCreate('bookmark')} type="button"><Plus size={16} />{en ? 'New bookmark' : '新建书签'}</button></div>}
          <div className="overview-preview-footer"><span><Search size={14} />{en ? 'Looking for something specific?' : '想找某一条收藏？'}</span><button className="text-action" onClick={onSearch} type="button">{en ? 'Search everywhere' : '全局搜索'}<kbd>⌘ / Ctrl K</kbd></button></div>
        </section>
        <section className="overview-quick-links" aria-label={en ? 'Quick actions' : '快捷入口'}>
          {[
            { icon: FolderTree, title: en ? 'Organize' : '整理分类', description: en ? 'Move, group and reorder' : '归类、移动与排序', action: () => navigate('categories') },
            { icon: Link2, title: en ? 'Connect browser' : '连接浏览器', description: en ? 'Take your bookmarks with you' : '随时访问你的书签', action: () => navigate('app-passwords') },
            { icon: Cloud, title: en ? 'Backups' : '备份管理', description: en ? 'Keep a copy of your library' : '为收藏留一份副本', action: () => navigate('backup') },
          ].map(({ icon: Icon, title, description, action }) => <button key={title} onClick={action} type="button"><span className="overview-quick-icon"><Icon size={17} /></span><strong>{title}</strong><small>{description}</small><ArrowUpRight className="overview-quick-arrow" size={15} /></button>)}
        </section>
      </div>
      <aside className="workspace-overview-aside">
        <section className="panel overview-folders"><div className="panel-heading"><div><h3>{en ? 'Your folders' : '收藏分布'}</h3><p>{en ? 'By bookmarks saved directly inside' : '按文件夹内直属书签统计'}</p></div><button aria-label={en ? 'New folder' : '新建文件夹'} className="icon-button" onClick={() => onCreate('folder')} type="button"><FolderPlus size={17} /></button></div>
          {summary.folders.map((folder) => <button className="overview-folder" key={folder.id} onClick={() => navigate('categories', { folderId: folder.id })} type="button"><span><Folder size={15} /><strong data-i18n-skip title={folder.folderPath}>{folder.title}</strong><small>{folder.count}</small></span><span className="overview-folder-meter" aria-hidden="true"><i style={{ width: `${Math.round(folder.count / Math.max(summary.folders[0]?.count ?? 0, 1) * 100)}%` }} /></span></button>)}
          {!summary.folders.length && <p className="form-hint left">{loading ? (en ? 'Loading folders…' : '正在读取文件夹…') : (en ? 'Create folders to group your bookmarks.' : '新建文件夹，把同一主题的收藏放在一起。')}</p>}
        </section>
      </aside>
    </div>
  </div>
}
