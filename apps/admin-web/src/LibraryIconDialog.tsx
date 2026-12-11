import { Check, Circle, CircleAlert, Globe, ImageDown, LoaderCircle, RotateCcw, Square, X } from './icons'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BookmarkItem } from './api'
import { showAdminToast } from './admin-prompts'
import { getCachedLibraryFavicon, getLibraryFaviconOrigin, isLocalLibraryFavicon } from './library-favicon'
import { refreshLibraryIcons, type IconFetchResult, type IconRefreshProgress } from './refresh-library-icons'
import { useModalDialog } from './use-modal-dialog'
import { GlobalUiLocalization, type Locale } from './i18n'

export type IconFetchScope = { id: string; label: string; bookmarks: BookmarkItem[] }
type Target = { origin: string; title: string; count: number; bookmark: BookmarkItem }

function groupTargets(bookmarks: BookmarkItem[]): Target[] {
  const sites = new Map<string, Target>()
  for (const bookmark of bookmarks) {
    const origin = getLibraryFaviconOrigin(bookmark.url)
    if (!origin) continue
    const previous = sites.get(origin)
    if (previous) previous.count++
    else sites.set(origin, { origin, title: bookmark.title || origin, count: 1, bookmark })
  }
  return [...sites.values()]
}

const ResultRow = memo(function ResultRow({ target, result, token }: { target: Target; result?: IconFetchResult; token: string }) {
  const state = result?.state ?? 'pending'
  const source = getCachedLibraryFavicon(target.origin, token)
  const labels: Record<IconFetchResult['state'], string> = { pending: '待获取', running: '获取中', success: '已获取', failed: '获取失败', 'needs-browser': '需浏览器获取', cancelled: '已取消' }
  const Status = state === 'success' ? Check : state === 'running' ? LoaderCircle : state === 'failed' || state === 'needs-browser' ? CircleAlert : state === 'cancelled' ? Square : Circle
  return <li className="icon-fetch-result" data-origin={target.origin} data-state={state}>
    <span className="icon-fetch-preview">{source ? <img alt="" height={24} src={source} width={24} /> : <Globe size={20} />}</span>
    <span className="icon-fetch-site"><strong data-i18n-skip title={target.title}>{target.title}</strong><small data-i18n-skip title={target.origin}>{target.origin}{target.count > 1 ? ` · ${target.count} 个书签` : ''}</small>{result?.message && <span className="icon-fetch-message">{result.message}</span>}</span>
    <span className="icon-fetch-state"><Status className={state === 'running' ? 'spin' : ''} size={14} /><span>{labels[state]}</span></span>
  </li>
})

export function LibraryIconDialog({ open, token, scopes, initialScope, autoStart = false, language = 'zh-CN', onClose, onProgress }: {
  open: boolean
  token: string
  scopes: IconFetchScope[]
  initialScope: string
  autoStart?: boolean
  language?: Locale
  onClose: () => void
  onProgress: (progress: IconRefreshProgress | null) => void
}) {
  const [scope, setScope] = useState(initialScope)
  const [results, setResults] = useState<Map<string, IconFetchResult>>(() => new Map())
  const [taskTargets, setTaskTargets] = useState<Target[] | null>(null)
  const [progress, setProgress] = useState<IconRefreshProgress | null>(null)
  const [summary, setSummary] = useState<IconRefreshProgress | null>(null)
  const [notice, setNotice] = useState('')
  const [failedOnly, setFailedOnly] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const alive = useRef(true)
  const started = useRef(false)
  const dialog = useModalDialog<HTMLDivElement>(open, onClose)
  const bookmarks = scopes.find(item => item.id === scope)?.bookmarks ?? []
  const preview = useMemo(() => groupTargets(bookmarks), [bookmarks])
  const targets = taskTargets ?? preview
  const failed = targets.filter(target => { const state = results.get(target.origin)?.state; return state === 'failed' || state === 'needs-browser' || state === 'cancelled' })
  const displayed = failedOnly ? failed : targets
  const local = targets.some(target => isLocalLibraryFavicon(target.origin))

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; controller.current?.abort() }
  }, [])
  useEffect(() => {
    let active = true
    if (autoStart && !started.current) queueMicrotask(() => {
      if (active && !started.current) { started.current = true; void run(bookmarks) }
    })
    return () => { active = false }
  }, [autoStart])

  async function run(requested: BookmarkItem[]) {
    if (controller.current) return
    const sites = groupTargets(requested)
    if (!sites.length) { setNotice('此范围没有可以获取图标的网站。'); return }
    const job = new AbortController()
    controller.current = job
    setTaskTargets(sites); setResults(new Map()); setSummary(null); setNotice(''); setFailedOnly(false)
    try {
      const outcome = await refreshLibraryIcons(token, requested.map(bookmark => bookmark.url), {
        signal: job.signal,
        onProgress: value => { if (alive.current) { setProgress(value); onProgress(value) } },
        onResult: result => { if (alive.current) setResults(current => new Map(current).set(result.origin, result)) },
      })
      if (alive.current) {
        setSummary(outcome)
        showAdminToast(`图标获取完成：成功 ${outcome.succeeded} 个，未获取 ${outcome.failed} 个。`, { tone: outcome.failed ? 'warning' : 'success', title: '获取网站图标' })
      }
    } catch (error) {
      if (alive.current) {
        const message = job.signal.aborted ? '已取消获取，已完成的图标会保留。' : error instanceof Error ? error.message : '图标获取失败，请重试。'
        setNotice(message)
        setResults(current => {
          const next = new Map(current)
          sites.forEach(target => { if (!next.has(target.origin) || next.get(target.origin)?.state === 'running') next.set(target.origin, { origin: target.origin, state: job.signal.aborted ? 'cancelled' : 'failed', message: job.signal.aborted ? undefined : message }) })
          return next
        })
      }
    } finally {
      if (controller.current === job) controller.current = null
      if (alive.current) { setProgress(null); onProgress(null) }
    }
  }

  if (!open) return null
  return createPortal(<GlobalUiLocalization locale={language}><div className="modal-backdrop icon-fetch-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div aria-labelledby="icon-fetch-title" aria-modal="true" className="admin-modal icon-fetch-dialog" ref={dialog} role="dialog" tabIndex={-1}>
      <div className="modal-heading"><div><h2 id="icon-fetch-title">获取网站图标</h2><p>按网站获取，自动用于后台和侧栏。同一网站只获取一次。</p></div><button aria-label="关闭图标获取面板" className="modal-close" onClick={onClose} type="button"><X size={17} /></button></div>
      <div className="icon-fetch-scope"><label htmlFor="icon-fetch-scope">获取范围</label><select disabled={!!progress} id="icon-fetch-scope" onChange={event => { setScope(event.target.value); setTaskTargets(null); setResults(new Map()); setSummary(null); setNotice(''); setFailedOnly(false) }} value={scope}>{scopes.map(item => <option disabled={!item.bookmarks.length} key={item.id} value={item.id}>{item.label} · {item.bookmarks.length} 个书签</option>)}</select><span>{targets.length} 个网站</span></div>
      <div aria-live="polite" className="icon-fetch-summary" role="status">
        {progress ? <><LoaderCircle className="spin" size={16} /><span>正在获取 {progress.completed}/{progress.total} · 成功 {progress.succeeded} · 未获取 {progress.failed}</span></> : summary ? <><Check size={16} /><span>已完成 {summary.total} 个网站 · 成功 {summary.succeeded} · 未获取 {summary.failed}</span></> : <><ImageDown size={16} /><span>{notice || '点击开始，获取所选范围的网站图标。'}</span></>}
        {failed.length > 0 && <button aria-pressed={failedOnly} className="icon-fetch-filter" onClick={() => setFailedOnly(value => !value)} type="button">{failedOnly ? '查看全部' : `查看未获取 ${failed.length}`}</button>}
      </div>
      {notice && summary && <p className="icon-fetch-notice">{notice}</p>}
      <ul aria-label="网站图标获取结果" className="icon-fetch-results">{displayed.map(target => <ResultRow key={target.origin} result={results.get(target.origin)} target={target} token={token} />)}{!displayed.length && <li className="icon-fetch-empty">此范围没有可获取的网站图标。</li>}</ul>
      {local && <p className="icon-fetch-help">内网站点由已连接此后台的书签插件获取，请确认浏览器能打开该网站。</p>}
      <div className="modal-actions icon-fetch-actions">
        {progress ? <><button className="toolbar-button" onClick={() => controller.current?.abort()} type="button"><Square size={14} />取消获取</button><button className="primary-button" onClick={onClose} type="button">后台运行</button></> : <>
          <button className="toolbar-button" onClick={onClose} type="button">关闭</button>
          {failed.length > 0 && <button className="toolbar-button" onClick={() => void run(failed.map(target => target.bookmark))} type="button"><RotateCcw size={14} />重试未获取 {failed.length}</button>}
          <button className="primary-button" disabled={!preview.length} onClick={() => void run(bookmarks)} type="button"><ImageDown size={15} />{taskTargets ? '重新获取' : '开始获取'}</button>
        </>}
      </div>
    </div>
  </div></GlobalUiLocalization>, document.body)
}
