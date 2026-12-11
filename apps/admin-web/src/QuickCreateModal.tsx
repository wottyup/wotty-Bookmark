import { BookmarkIcon as Bookmark } from './BookmarkIcon'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FolderPlus, LoaderCircle, Plus, X } from './icons'
import * as api from './api'
import { flattenLibraryFolders, type FlatFolderOption } from './command-palette'
import { showAdminToast } from './admin-prompts'
import { notifyLibraryUpdated } from './library-events'
import { normalizeBookmarkUrl } from './library-interactions'
import { useModalDialog } from './use-modal-dialog'
import type { Locale } from './i18n'

type QuickCreateModalProps = {
  open: boolean
  token: string
  language: Locale
  defaultKind?: 'bookmark' | 'folder'
  defaultParentId?: string | null
  onClose: () => void
  onCreated?: (kind: 'bookmark' | 'folder') => void
}

export function QuickCreateModal({ open, token, language, defaultKind = 'bookmark', defaultParentId = null, onClose, onCreated }: QuickCreateModalProps) {
  const [kind, setKind] = useState(defaultKind)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [parentId, setParentId] = useState('')
  const [folders, setFolders] = useState<FlatFolderOption[]>([])
  const [loadingFolders, setLoadingFolders] = useState(true)
  const [folderError, setFolderError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const active = useRef(false)
  const close = () => { if (!inFlight.current) onClose() }
  const dialogRef = useModalDialog(open, close)
  const en = language === 'en'

  useEffect(() => {
    if (!open) return
    active.current = true
    setKind(defaultKind); setTitle(''); setUrl(''); setError(''); setParentId(defaultParentId ?? '')
    return () => { active.current = false }
  }, [open, token, defaultKind, defaultParentId])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoadingFolders(true); setFolderError(false); setFolders([])
    void api.getLibrary(token).then((tree) => {
      if (cancelled) return
      const flat = flattenLibraryFolders(tree.folders)
      setFolders(flat)
      const defaultId = tree.folders.find((folder) => folder.systemRoot === 'bookmark_bar')?.id ?? flat[0]?.id ?? ''
      setParentId((current) => flat.some((folder) => folder.id === current) ? current : defaultId)
    }).catch(() => { if (!cancelled) setFolderError(true) }).finally(() => { if (!cancelled) setLoadingFolders(false) })
    return () => { cancelled = true }
  }, [open, token, retry])

  if (!open) return null
  const canSubmit = !submitting && !loadingFolders && !folderError && Boolean(title.trim()) && (kind === 'folder' || Boolean(url.trim()))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!canSubmit || inFlight.current) return
    const normalizedUrl = kind === 'bookmark' ? normalizeBookmarkUrl(url) : ''
    if (kind === 'bookmark' && !normalizedUrl) {
      setError(en ? 'Enter a valid http:// or https:// address.' : '请输入有效的 http:// 或 https:// 网页地址。')
      return
    }
    inFlight.current = true
    setSubmitting(true); setError('')
    try {
      if (kind === 'folder') await api.createLibraryFolder(token, { title: title.trim(), parentId: parentId || null })
      else await api.createLibraryBookmark(token, { title: title.trim(), url: normalizedUrl!, parentId: parentId || null })
      if (!active.current) return
      notifyLibraryUpdated()
      showAdminToast(kind === 'folder' ? (en ? 'Folder saved to your library' : '文件夹已保存到书签库') : (en ? 'Bookmark saved to your library' : '书签已保存到书签库'), { tone: 'success' })
      onCreated?.(kind)
      onClose()
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : (en ? 'Save failed. Please try again.' : '保存失败，请重试。'))
    } finally { inFlight.current = false; if (active.current) setSubmitting(false) }
  }

  return createPortal(<div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }} role="presentation">
    <section aria-labelledby="quick-create-title" aria-modal="true" aria-busy={submitting} className="admin-modal quick-create-modal" ref={dialogRef} role="dialog" tabIndex={-1}>
      <div className="modal-heading"><div><h2 id="quick-create-title">{kind === 'folder' ? (en ? 'New folder' : '新建文件夹') : (en ? 'New bookmark' : '新建书签')}</h2><p className="modal-description">{en ? 'Keep it in your own server library.' : '把值得留下的内容，保存在自己的书签库。'}</p></div><button aria-label={en ? 'Close' : '关闭'} className="icon-button" disabled={submitting} onClick={close} type="button"><X size={18} /></button></div>
      <div aria-label={en ? 'Create type' : '新建类型'} className="library-kind-switch quick-create-tabs" role="group">
        <button aria-pressed={kind === 'bookmark'} className={kind === 'bookmark' ? 'active' : ''} disabled={submitting} onClick={() => { setKind('bookmark'); setError('') }} type="button"><Bookmark size={15} />{en ? 'Bookmark' : '书签'}</button>
        <button aria-pressed={kind === 'folder'} className={kind === 'folder' ? 'active' : ''} disabled={submitting} onClick={() => { setKind('folder'); setError('') }} type="button"><FolderPlus size={15} />{en ? 'Folder' : '文件夹'}</button>
      </div>
      <form className="quick-create-form" onSubmit={(event) => void submit(event)}>
        <label><span>{en ? 'Name' : '名称'}</span><input data-autofocus disabled={submitting} maxLength={500} onChange={(event) => setTitle(event.target.value)} placeholder={kind === 'folder' ? (en ? 'e.g. Reading list' : '例如：稍后阅读') : (en ? 'Give this bookmark a name' : '给这条书签起个名字')} required value={title} /></label>
        {kind === 'bookmark' && <label><span>{en ? 'URL' : '网址'}</span><input autoCapitalize="none" autoComplete="url" disabled={submitting} inputMode="url" onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com" required spellCheck={false} value={url} /></label>}
        <label><span>{en ? 'Save to' : '保存位置'}</span><select aria-label={en ? 'Save to' : '保存位置'} disabled={loadingFolders || folderError || submitting} onChange={(event) => setParentId(event.target.value)} value={parentId}>{folders.length ? folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.folderPath}</option>) : <option value="">{loadingFolders ? (en ? 'Loading folders…' : '正在读取文件夹…') : (en ? 'Bookmarks bar' : '收藏夹栏')}</option>}</select></label>
        {folderError && <div className="form-error" role="alert">{en ? 'Could not load save locations.' : '无法读取保存位置。'} <button className="text-action" onClick={() => setRetry((value) => value + 1)} type="button">{en ? 'Retry' : '重试'}</button></div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions"><button className="ghost-button" disabled={submitting} onClick={close} type="button">{en ? 'Cancel' : '取消'}</button><button className="primary-button" disabled={!canSubmit} type="submit">{submitting ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}{submitting ? (en ? 'Saving…' : '保存中…') : (en ? 'Save' : '保存')}</button></div>
      </form>
    </section>
  </div>, document.body)
}
