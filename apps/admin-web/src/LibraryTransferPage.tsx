import { CloudDownload, CloudUpload, LoaderCircle, RefreshCw, Upload } from './icons'
import { useEffect, useRef, useState } from 'react'
import * as api from './api'
import { AdminToast, showAdminToast } from './admin-prompts'
import { flattenLibraryFolders } from './command-palette'
import type { Locale } from './i18n'
import { notifyLibraryUpdated } from './library-events'
import { libraryToBrowserBookmarksHtml, MAX_BOOKMARK_IMPORT_BYTES, prepareLibraryImport } from './library-transfer'

export function LibraryTransferPage({ token, language, navigate }: { token: string; language: Locale; navigate: (section: string) => void }) {
  const en = language === 'en'
  const [library, setLibrary] = useState<api.LibraryTree | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'import' | 'export' | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const lifecycleRef = useRef(0)
  const requestRef = useRef(0)
  const actionRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function load() {
    const request = ++requestRef.current
    setLoading(true)
    setError('')
    try { const next = await api.getLibrary(token); if (request === requestRef.current) setLibrary(next) }
    catch (reason) { if (request === requestRef.current) setError(reason instanceof Error ? reason.message : en ? 'Could not load bookmarks.' : '书签库读取失败。') }
    finally { if (request === requestRef.current) setLoading(false) }
  }
  useEffect(() => {
    lifecycleRef.current++
    void load()
    return () => { lifecycleRef.current++; requestRef.current++ }
  }, [token])

  async function transfer(kind: 'import' | 'export') {
    if (actionRef.current || (kind === 'import' && !file)) return
    const lifecycle = lifecycleRef.current
    const isCurrent = () => lifecycle === lifecycleRef.current
    actionRef.current = true
    setBusy(kind)
    setError('')
    try {
      if (kind === 'export') {
        const latest = await api.getLibrary(token)
        if (!isCurrent()) return
        setLibrary(latest)
        const url = URL.createObjectURL(new Blob([libraryToBrowserBookmarksHtml(latest)], { type: 'text/html;charset=utf-8' }))
        const link = document.createElement('a')
        link.href = url
        link.download = `wotty-bookmarks-${new Date().toISOString().slice(0, 10)}.html`
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        showAdminToast(en ? 'Bookmark export downloaded.' : '书签导出文件已开始下载。')
      } else if (file) {
        if (file.size > MAX_BOOKMARK_IMPORT_BYTES) {
          setError(en ? 'The file must be 10 MB or smaller.' : '导入文件不能超过 10 MB。')
          return
        }
        const prepared = prepareLibraryImport(await file.text(), file.name, file.type)
        if (!isCurrent()) return
        if (!prepared) {
          setError(en ? 'Choose a browser HTML or unencrypted XBEL file containing HTTP/HTTPS bookmarks.' : '请选择包含 HTTP/HTTPS 书签的浏览器 HTML 或未加密 XBEL 文件。')
          return
        }
        await api.importLibraryXbel(token, prepared.xbel, false)
        notifyLibraryUpdated()
        if (!isCurrent()) return
        setFile(null)
        if (inputRef.current) inputRef.current.value = ''
        navigate('categories')
        showAdminToast(en ? 'Bookmarks imported.' : '书签已导入书签管理。')
      }
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.message : en ? 'Transfer failed. Please try again.' : '操作失败，请重试。')
    } finally { actionRef.current = false; if (isCurrent()) setBusy(null) }
  }

  const empty = library && !library.bookmarks.length && !library.folders.length
  return <div className="feature-page library-transfer-page">
    {error && <AdminToast key={error} tone="error">{error}</AdminToast>}
    <div className="import-export-grid">
      <section className="panel transfer-card">
        <span className="transfer-icon blue"><CloudDownload size={24} /></span>
        <h3>{en ? 'Export bookmarks' : '导出书签'}</h3>
        <p>{en ? 'Download your server bookmarks as an HTML file for Chrome, Edge, Firefox, and other browsers.' : '将服务器书签库导出为 HTML，可导入 Chrome、Edge、Firefox 等浏览器。'}</p>
        <dl className="transfer-details">
          <div><dt>{en ? 'Bookmarks' : '书签'}</dt><dd>{library ? library.bookmarks.length : '—'}</dd></div>
          <div><dt>{en ? 'Folders' : '文件夹'}</dt><dd>{library ? flattenLibraryFolders(library.folders).length : '—'}</dd></div>
          <div><dt>{en ? 'Format' : '导出格式'}</dt><dd>HTML</dd></div>
        </dl>
        <div className="inline-actions">
          <button className="primary-button" disabled={busy !== null || loading || !library || Boolean(empty)} onClick={() => void transfer('export')} type="button">{loading ? <LoaderCircle className="spin" size={15} /> : <CloudDownload size={15} />}{en ? (busy === 'export' ? 'Preparing…' : 'Export HTML') : (busy === 'export' ? '准备下载…' : '导出 HTML')}</button>
          <button aria-label={en ? 'Refresh library' : '刷新书签库'} className="toolbar-button" disabled={loading || busy !== null} onClick={() => void load()} type="button"><RefreshCw size={15} /></button>
        </div>
        {empty && <small className="form-hint left">{en ? 'Save or import bookmarks before exporting.' : '保存或导入书签后即可导出。'}</small>}
      </section>
      <section className="panel transfer-card">
        <span className="transfer-icon green"><CloudUpload size={24} /></span>
        <h3>{en ? 'Import bookmarks' : '导入书签'}</h3>
        <p>{en ? 'Import browser HTML or unencrypted XBEL. Folders are preserved, and existing bookmarks stay in place.' : '支持浏览器 HTML 和未加密 XBEL，保留文件夹层级并追加到现有书签库。'}</p>
        <label className="file-picker"><Upload size={18} /><span data-i18n-skip={Boolean(file)}>{file ? file.name : en ? 'Choose an HTML or XBEL file' : '选择 HTML 或 XBEL 文件'}</span><input accept=".html,.htm,.xbel,.xml,text/html,application/xml,text/xml" disabled={busy !== null} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError('') }} ref={inputRef} type="file" /></label>
        <button className="primary-button" disabled={busy !== null || !file} onClick={() => void transfer('import')} type="button"><CloudUpload size={15} />{en ? (busy === 'import' ? 'Importing…' : 'Import bookmarks') : (busy === 'import' ? '导入中…' : '导入书签')}</button>
        <small className="form-hint left">{en ? 'Files must be 10 MB or smaller. Imports are added to the server library.' : '单文件不超过 10 MB，导入后直接在书签管理中查看。'}</small>
      </section>
    </div>
  </div>
}
