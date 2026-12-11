import { ArchiveRestore, Folder, Link2, LoaderCircle, RefreshCw, Trash2 } from './icons'
import { useEffect, useRef, useState } from 'react'
import * as api from './api'
import { AdminToast, confirmAdminAction, showAdminToast } from './admin-prompts'
import { notifyLibraryUpdated } from './library-events'
import { loadPreferences } from './preferences'

export function LibraryTrashPage({ token, navigate }: { token: string; navigate: (section: string) => void }) {
  const [items, setItems] = useState<api.LibraryTrashItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const requestRef = useRef(0)
  const actionRef = useRef(false)
  const lifecycleRef = useRef(0)
  const en = loadPreferences().language === 'en'

  async function load() {
    const request = ++requestRef.current
    setLoading(true)
    setError('')
    try {
      const next = await api.getLibraryTrash(token)
      if (request === requestRef.current) setItems(next)
    } catch (requestError) {
      if (request === requestRef.current) setError(requestError instanceof Error ? requestError.message : en ? 'Unable to load trash.' : '回收站读取失败。')
    } finally { if (request === requestRef.current) setLoading(false) }
  }
  useEffect(() => {
    lifecycleRef.current++
    void load()
    return () => { requestRef.current++; lifecycleRef.current++ }
  }, [token])

  async function perform(kind: 'restore' | 'delete' | 'empty', item?: api.LibraryTrashItem) {
    if (actionRef.current) return
    const lifecycle = lifecycleRef.current
    const isCurrent = () => lifecycle === lifecycleRef.current
    actionRef.current = true
    setBusy(true)
    try {
      const message = kind === 'restore'
        ? (en ? 'Restore this item and its contents to your bookmark library?' : '将这个项目及其内容恢复到书签库？')
        : kind === 'empty'
          ? (en ? 'Permanently delete everything in trash? This cannot be undone.' : '永久删除回收站中的所有内容？此操作无法撤回。')
          : (en ? 'Permanently delete this item and its contents? This cannot be undone.' : '永久删除这个项目及其内容？此操作无法撤回。')
      if (!await confirmAdminAction(message, { danger: kind !== 'restore', confirmLabel: kind === 'restore' ? (en ? 'Restore' : '恢复') : (en ? 'Permanently delete' : '永久删除') }) || !isCurrent()) return
      setError('')
      if (kind === 'restore' && item) { await api.restoreLibraryNode(token, item.id); notifyLibraryUpdated() }
      else if (kind === 'delete' && item) await api.permanentlyDeleteLibraryTrashNode(token, item.id)
      else if (kind === 'empty') await api.emptyLibraryTrash(token)
      else return
      if (!isCurrent()) return
      showAdminToast(kind === 'restore' ? (en ? 'Item restored to your bookmarks.' : '项目已恢复到书签管理。') : (en ? 'Trash updated.' : '回收站已更新。'))
      await load()
    } catch (requestError) {
      if (isCurrent()) setError(requestError instanceof Error ? requestError.message : en ? 'The operation failed. Please try again.' : '操作失败，请重试。')
    } finally { actionRef.current = false; if (isCurrent()) setBusy(false) }
  }

  return <div className={`feature-page library-trash-page${items.length === 0 ? ' full-page-state' : ''}`}>
    {error && <AdminToast key={error} tone="error">{error}</AdminToast>}
    <section className={`panel${items.length === 0 ? ' feature-empty' : ''}`}>
      <div className="panel-heading">
        <div><h3>{en ? 'Deleted items' : '已删除的项目'}</h3><p>{en ? 'Bookmarks and folders removed from your server library.' : '服务器书签库中删除的书签与文件夹。'}</p></div>
        <div className="inline-actions">
          <button className="toolbar-button compact" disabled={loading || busy} onClick={() => void load()} type="button"><RefreshCw size={14} />{en ? 'Refresh' : '刷新'}</button>
          {items.length > 0 && <button className="danger-button compact" disabled={busy} onClick={() => void perform('empty')} type="button"><Trash2 size={14} />{en ? 'Empty trash' : '清空回收站'}</button>}
        </div>
      </div>
      {loading && items.length === 0 ? <div className="feature-loading compact-loading" role="status"><LoaderCircle className="spin" size={26} /><span>{en ? 'Loading trash…' : '正在读取回收站…'}</span></div>
        : items.length === 0 ? <div className="library-trash-empty"><ArchiveRestore size={28} /><h3>{en ? (error ? 'Trash is unavailable' : 'Trash is empty') : (error ? '暂时无法读取回收站' : '回收站是空的')}</h3><p>{en ? 'Restore deleted items here or return to your bookmarks.' : '删除的项目可在这里恢复，或返回书签继续整理。'}</p><button className="toolbar-button" onClick={() => navigate('categories')} type="button">{en ? 'Back to bookmarks' : '返回书签管理'}</button></div>
          : <div className="trash-list">{items.map(item => <article className="trash-item" key={item.id}>
            <div className="trash-item-main"><span className="trash-item-icon">{item.nodeType === 'folder' ? <Folder size={17} /> : <Link2 size={17} />}</span><div>
              <strong data-i18n-skip>{item.title || (en ? 'Untitled' : '未命名项目')}</strong>
              <span className="trash-meta">{item.nodeType === 'folder' ? (en ? 'Folder' : '文件夹') : (en ? 'Bookmark' : '书签')} · {new Date(item.deletedAt).toLocaleString(en ? 'en' : 'zh-CN')}</span>
            </div></div>
            <div className="trash-actions"><button aria-label={`${en ? 'Restore' : '恢复'} ${item.title}`} className="ghost-button compact" disabled={busy} onClick={() => void perform('restore', item)} type="button"><ArchiveRestore size={14} />{en ? 'Restore' : '恢复'}</button><button aria-label={`${en ? 'Permanently delete' : '永久删除'} ${item.title}`} className="danger-button compact" disabled={busy} onClick={() => void perform('delete', item)} type="button"><Trash2 size={14} /></button></div>
          </article>)}</div>}
    </section>
  </div>
}
