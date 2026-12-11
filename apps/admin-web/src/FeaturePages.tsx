import { BookmarkIcon as Bookmark } from './BookmarkIcon'
import {
  ArchiveRestore,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CloudDownload,
  CloudUpload,
  Fingerprint,
  ImageUp,
  Laptop,
  LoaderCircle,
  Moon,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sun,
  X,
} from './icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as api from './api'
import { translate, translateInterfaceText, type Locale } from './i18n'
import { createPortal } from 'react-dom'
import { useModalDialog } from './use-modal-dialog'
import { loadPreferences, optimizeAdminThemeBackground, savePreferences, shouldConfirmDangerousActions, type AdminTheme, type Preferences } from './preferences'
import { AdminToast } from './admin-prompts'
import { version as adminVersion } from '../package.json'

type Navigate = (section: string) => void

type PageProps = { token: string; navigate: Navigate }

function PageAlert({ children, tone = 'error' }: { children: React.ReactNode; tone?: 'error' | 'success' | 'warning' | 'info' }) {
  return <AdminToast tone={tone}>{children}</AdminToast>
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof api.ApiRequestError) {
    if (error.status === 401) return '登录已过期，请重新登录后再试。'
    if (error.status === 409) return '数据已发生变化，请刷新后重试。'
    if (error.status === 423) return '数据正在被其他操作使用，请稍后再试。'
    if (error.status === 429) return '请求过于频繁，请稍后再试。'
    return error.message
  }
  return error instanceof Error ? error.message : fallback
}

function ConfirmDialog({ title, description, confirmLabel, danger = false, onCancel, onConfirm, loading = false }: { title: string; description: string; confirmLabel: string; danger?: boolean; onCancel: () => void; onConfirm: () => void; loading?: boolean }) {
  const ref = useModalDialog(true, () => { if (!loading) onCancel() })
  const locale = loadPreferences().language
  const text = (value: string) => translateInterfaceText(value, locale)
  return createPortal(<div className="admin-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !loading) onCancel() }}><section aria-label={text(title)} aria-modal="true" aria-describedby="feature-confirm-description" className="admin-prompt-card admin-confirm-modal" ref={ref} role="alertdialog" tabIndex={-1}><div className="admin-prompt-heading"><strong>{text(title)}</strong><button aria-label={text('关闭')} disabled={loading} onClick={onCancel} type="button"><X size={16} /></button></div><p className="admin-prompt-message" id="feature-confirm-description">{text(description)}</p><div className="admin-prompt-actions"><button className="admin-prompt-cancel" data-autofocus disabled={loading} onClick={onCancel} type="button">{text('取消')}</button><button className={danger ? 'admin-prompt-action is-danger' : 'admin-prompt-action'} disabled={loading} onClick={onConfirm} type="button">{text(loading ? '处理中…' : confirmLabel)}</button></div></section></div>, document.body)
}

const DEVICE_CLIENT_KEY = 'bookmark-vault.device-client-id'
function getClientId() { let value = localStorage.getItem(DEVICE_CLIENT_KEY); if (!value) { value = crypto.randomUUID(); localStorage.setItem(DEVICE_CLIENT_KEY, value) } return value }

export function DevicesPage({ token, navigate, onSessionRevoked }: PageProps & { onSessionRevoked: () => void }) {
  const [devices, setDevices] = useState<api.Device[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [name] = useState(() => `${navigator.platform || '浏览器'} 管理后台`)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  async function load() {
    setError('')
    try { setDevices(await api.getDevices(token)) } catch (requestError) { setError(errorMessage(requestError, '设备列表读取失败')) } finally { setLoading(false) }
  }
  useEffect(() => {
    void (async () => {
      try { const device = await api.registerDevice(token, { clientId: getClientId(), name, deviceType: 'admin-web' }); setCurrentId(device.id) } catch (requestError) { setError(errorMessage(requestError, '当前设备登记失败')) }
      await load()
    })()
  }, [token])

  async function revoke(id: string) {
    setBusyId(id)
    try { await api.revokeDevice(token, id); setConfirmId(null); if (id === currentId) onSessionRevoked(); else await load() } catch (requestError) { setError(errorMessage(requestError, '设备撤销失败')) } finally { setBusyId(null) }
  }
  function requestRevoke(id: string) {
    if (shouldConfirmDangerousActions()) setConfirmId(id)
    else void revoke(id)
  }
  return <div className="feature-page">{error && <PageAlert>{error}</PageAlert>}<section className="panel"><div className="panel-heading"><div><p className="eyebrow">WOTTY BOOKMARK CLIENTS</p><h3>已登记设备</h3></div><button className="toolbar-button compact" disabled={loading} onClick={() => void load()} type="button"><RefreshCw size={14} /> 刷新</button></div>{loading ? <div className="feature-loading compact-loading"><LoaderCircle className="spin" size={24} /><span>正在读取设备…</span></div> : devices.length === 0 ? <div className="feature-empty compact-empty"><Laptop size={26} /><h3>还没有登记设备</h3><p>打开后台后，当前浏览器会自动登记为一个设备。</p></div> : <div className="device-list">{devices.map((device) => <article className={`device-card ${device.id === currentId ? 'current' : ''} ${device.revokedAt ? 'revoked' : ''}`} key={device.id}><span className="device-icon"><Laptop size={20} /></span><div className="device-content"><div className="device-title"><strong>{device.name}</strong>{device.id === currentId && <span className="current-badge">当前设备</span>}{device.revokedAt && <span className="revoked-badge">已撤销</span>}</div><p>{device.userAgentSummary || 'WOTTY BOOKMARK 管理后台'} · {device.deviceType}</p><small>最近活动 {formatDate(device.lastSeenAt)} · 登记于 {formatDate(device.createdAt)}</small></div>{!device.revokedAt && <button className="danger-button compact" disabled={busyId !== null || device.id === currentId} onClick={() => requestRevoke(device.id)} type="button">{device.id === currentId ? '当前设备' : '远程撤销'}</button>}</article>)}</div>}</section>{confirmId && <ConfirmDialog danger confirmLabel="确认撤销" description="撤销后，该设备关联的后台会话会立即失效，需要重新连接。" loading={busyId !== null} onCancel={() => setConfirmId(null)} onConfirm={() => void revoke(confirmId)} title="撤销这个设备？" />}</div>
}

export function PreferencesPage({ preferences, onChange }: { preferences: Preferences; onChange: (next: Preferences) => void }) {
  const t = (key: Parameters<typeof translate>[1]) => translate(preferences.language, key)
  const themeText = {
    heading: t('themeBackground'), local: t('themeSavedLocally'), light: t('themeLight'), lightDescription: t('themeLightDescription'),
    dark: t('themeDark'), darkDescription: t('themeDarkDescription'), warm: t('themeWarm'), warmDescription: t('themeWarmDescription'),
    custom: t('themeCustom'), customDescription: preferences.themeBackgroundImage ? t('themeBackgroundSet') : t('themeCustomDescription'),
    background: t('themeBackgroundImage'), uploadHint: t('themeUploadHint'), processing: t('themeProcessing'), replace: t('themeReplace'),
    upload: t('themeUpload'), remove: t('themeRemove'), transparency: t('themeTransparency'), textColor: t('themeTextColor'),
  }
  const themeInputRef = useRef<HTMLInputElement>(null)
  const [themeProcessing, setThemeProcessing] = useState(false)
  const [themeError, setThemeError] = useState('')
  function update(patch: Partial<Preferences>) { const next = { ...preferences, ...patch }; onChange(next); savePreferences(next) }
  const themes: { id: AdminTheme; label: string; description: string; icon: typeof Sun }[] = [
    { id: 'light', label: themeText.light, description: themeText.lightDescription, icon: Sun },
    { id: 'dark', label: themeText.dark, description: themeText.darkDescription, icon: Moon },
    { id: 'warm', label: themeText.warm, description: themeText.warmDescription, icon: Palette },
    { id: 'custom', label: themeText.custom, description: themeText.customDescription, icon: ImageUp },
  ]
  async function handleThemeImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setThemeProcessing(true)
    setThemeError('')
    try { update({ theme: 'custom', themeBackgroundImage: await optimizeAdminThemeBackground(file) }) }
    catch (reason) { setThemeError(reason instanceof Error ? reason.message : '背景图片处理失败') }
    finally { setThemeProcessing(false) }
  }
  return <div className="feature-page"><section className="panel settings-panel"><div className="admin-theme-settings"><div className="admin-theme-heading"><span><Palette size={16} /></span><div><strong>{themeText.heading}</strong><small>{themeText.local}</small></div></div><div aria-label={themeText.heading} className="admin-theme-options" role="radiogroup">{themes.map(({ id, label, description, icon: Icon }) => <button aria-checked={preferences.theme === id} className={`admin-theme-option admin-theme-option--${id} ${preferences.theme === id ? 'is-active' : ''}`} key={id} onClick={() => { setThemeError(''); if (id === 'custom' && !preferences.themeBackgroundImage) themeInputRef.current?.click(); else update({ theme: id }) }} role="radio" type="button"><span className="admin-theme-preview" style={id === 'custom' && preferences.themeBackgroundImage ? { backgroundImage: `url("${preferences.themeBackgroundImage}")` } : undefined}><Icon size={16} />{preferences.theme === id && <i><Check size={11} /></i>}</span><strong>{label}</strong><small>{description}</small></button>)}</div><div className="admin-theme-background-row"><span><strong>{themeText.background}</strong><small>{themeText.uploadHint}</small></span><button className="toolbar-button compact" disabled={themeProcessing} onClick={() => themeInputRef.current?.click()} type="button"><ImageUp size={14} />{themeProcessing ? themeText.processing : preferences.themeBackgroundImage ? themeText.replace : themeText.upload}</button>{preferences.themeBackgroundImage && <button aria-label={themeText.remove} className="admin-theme-remove" onClick={() => update({ theme: 'light', themeBackgroundImage: null })} title={themeText.remove} type="button"><X size={15} /></button>}<input accept="image/*" hidden onChange={(event) => void handleThemeImage(event)} ref={themeInputRef} type="file" /></div>{preferences.themeBackgroundImage && <><label className="admin-theme-slider"><span>{themeText.transparency}</span><output>{preferences.themeSurfaceTransparency}%</output><input max="100" min="0" onChange={(event) => update({ theme: 'custom', themeSurfaceTransparency: Number(event.currentTarget.value) })} type="range" value={preferences.themeSurfaceTransparency} /></label><label className="admin-theme-color"><span>{themeText.textColor}</span><input aria-label={themeText.textColor} onChange={(event) => update({ theme: 'custom', themeTextColor: event.currentTarget.value.toUpperCase() })} type="color" value={preferences.themeTextColor} /><output>{preferences.themeTextColor}</output></label></>}{themeError && <p className="admin-theme-error" role="alert">{themeError}</p>}</div><PreferenceSelect label={t('language')} description={t('languageDescription')} value={preferences.language} onChange={(value) => update({ language: value as Locale })} options={[['zh-CN', t('languageChinese')], ['en', t('languageEnglish')]]} /><PreferenceSelect label={t('interfaceDensity')} description={t('interfaceDensityDescription')} value={preferences.density} onChange={(value) => update({ density: value as Preferences['density'] })} options={[['comfortable', t('densityComfortable')], ['compact', t('densityCompact')]]} /><PreferenceSelect label={t('defaultPage')} description={t('defaultPageDescription')} value={preferences.defaultSection} onChange={(value) => update({ defaultSection: value })} options={[['overview', t('navOverview')], ['categories', t('navBookmarks')], ['connections', t('navConnections')], ['data', t('navData')], ['settings', t('navSettings')], ['help', t('navSupport')]]} /><PreferenceToggle label={t('reduceMotion')} description={t('reduceMotionDescription')} checked={preferences.reduceMotion} onChange={(checked) => update({ reduceMotion: checked })} /><PreferenceToggle label={t('confirmDangerousActions')} description={t('confirmDangerousActionsDescription')} checked={preferences.confirmDangerousActions} onChange={(checked) => update({ confirmDangerousActions: checked })} /></section></div>
}

export function BackupPage({ token }: { token: string }) {
  const [settings, setSettings] = useState<api.BackupSettings | null>(null)
  const [runs, setRuns] = useState<api.BackupRun[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null)

  async function load() {
    setError('')
    try {
      const [nextSettings, nextRuns] = await Promise.all([api.getBackupSettings(token), api.getBackupRuns(token)])
      setSettings(nextSettings)
      setRuns(nextRuns)
    } catch (requestError) {
      setError(errorMessage(requestError, '备份状态读取失败'))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { void load() }, [token])

  async function save() {
    if (!settings) return
    setSaving(true)
    setError('')
    try {
      setSettings(await api.updateBackupSettings(token, { enabled: settings.enabled, dailyTime: settings.dailyTime, retentionCount: settings.retentionCount }))
      setNotice('备份设置已保存。')
    } catch (requestError) {
      setError(errorMessage(requestError, '备份设置保存失败'))
    } finally {
      setSaving(false)
    }
  }

  async function runNow() {
    setRunning(true)
    setError('')
    try {
      const result = await api.runBackupNow(token)
      setRuns((current) => [result, ...current.filter((run) => run.id !== result.id)])
      setSettings(await api.getBackupSettings(token))
      setNotice('备份已完成：' + formatBytes(result.byteSize) + '。')
    } catch (requestError) {
      setError(errorMessage(requestError, '备份执行失败'))
    } finally {
      setRunning(false)
    }
  }

  async function download(run: api.BackupRun) {
    setError('')
    try {
      const blob = await api.downloadBackup(token, run.backupName)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${run.backupName}.tar.gz`
      link.click()
      URL.revokeObjectURL(url)
      setNotice('备份归档已开始下载。')
    } catch (requestError) { setError(errorMessage(requestError, '备份下载失败')) }
  }

  async function restore(name: string) {
    setRunning(true)
    setError('')
    try {
      const result = await api.restoreBackup(token, name)
      setConfirmRestore(null)
      setNotice(`备份已还原。当前数据已自动保护为 ${result.protectionBackup}；请重启 API 服务使数据库和主密钥完全生效。`)
      await load()
    } catch (requestError) { setError(errorMessage(requestError, '备份还原失败')) } finally { setRunning(false) }
  }

  function requestRestore(name: string) {
    if (shouldConfirmDangerousActions()) setConfirmRestore(name)
    else void restore(name)
  }

  if (loading) return <div className="feature-page full-page-state"><section className="panel feature-loading"><LoaderCircle className="spin" size={28} /><strong>正在读取备份设置…</strong><p>正在检查自动备份状态和最近记录。</p></section></div>
  if (!settings) return <div className="feature-page full-page-state"><section className="panel capability-state"><CloudUpload size={28} /><h3>备份服务暂时无法连接</h3><p>{error || '请稍后重试。'}</p><button className="primary-button" onClick={() => void load()} type="button">重新连接</button></section></div>
  return <div className="feature-page backup-page">
    {notice && <PageAlert tone="success"><strong>{notice}</strong></PageAlert>}
    {error && <PageAlert>{error}</PageAlert>}
    <section className="panel backup-settings-panel">
      <div className="panel-heading"><div><h3>备份计划</h3><p>备份账号、书签和服务器数据。</p></div><div className="inline-actions"><span className={'service-status ' + (settings.enabled ? 'online' : 'offline')}><i />{settings.enabled ? '自动备份已开启' : '自动备份已关闭'}</span><button className="primary-button compact" disabled={running} onClick={() => void runNow()} type="button"><CloudUpload size={15} /> {running ? '备份中…' : '立即备份'}</button></div></div>
      <div className="backup-form-grid">
        <label className="backup-toggle-row"><span><strong>启用每日自动备份</strong><small>按服务器本地时间执行。服务重启后会继续运行。</small></span><input aria-label="启用每日自动备份" checked={settings.enabled} className="toggle-input" onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} type="checkbox" /></label>
        <label className="backup-input-row"><span><strong>每天执行时间</strong><small>24 小时制，例如 03:00。</small></span><input aria-label="每天执行时间" max="23:59" min="00:00" onChange={(event) => setSettings({ ...settings, dailyTime: event.target.value })} pattern="[0-9]{2}:[0-9]{2}" type="time" value={settings.dailyTime} /></label>
        <label className="backup-input-row"><span><strong>最多保留份数</strong><small>超出后自动删除最旧的备份目录和记录。</small></span><input aria-label="最多保留份数" max="100" min="1" onChange={(event) => setSettings({ ...settings, retentionCount: Number(event.target.value) || 1 })} type="number" value={settings.retentionCount} /></label>
      </div>
      <div className="backup-save-row"><span>{settings.enabled && settings.nextRunAt ? '下一次备份：' + formatDate(settings.nextRunAt) : '关闭后不会执行定时备份。'}</span><button className="ghost-button" disabled={saving} onClick={() => void save()} type="button">{saving ? '保存中…' : '保存设置'}</button></div>
    </section>
    <section className="panel"><div className="panel-heading"><div><p className="eyebrow">BACKUP HISTORY</p><h3>最近备份</h3></div><button className="toolbar-button compact" onClick={() => void load()} type="button"><RefreshCw size={14} /> 刷新</button></div>{runs.length === 0 ? <div className="feature-empty compact-empty"><CalendarClock size={25} /><h3>还没有备份记录</h3><p>点击“立即备份”创建第一份服务器快照。</p></div> : <div className="backup-run-list">{runs.map((run) => <div className="backup-run-row" key={run.id}><span className={'backup-run-status ' + run.status}><i />{run.status === 'success' ? '成功' : run.status === 'running' ? '执行中' : '失败'}</span><div><strong>{run.backupName}</strong><span>{run.completedAt ? formatDate(run.completedAt) : formatDate(run.createdAt)} · {formatBytes(run.byteSize)}</span>{run.errorMessage && <small>{run.errorMessage}</small>}</div>{run.status === 'success' && <div className="inline-actions"><button className="ghost-button compact" disabled={running} onClick={() => void download(run)} type="button"><CloudDownload size={14} /> 下载</button><button className="danger-button compact" disabled={running} onClick={() => requestRestore(run.backupName)} type="button"><ArchiveRestore size={14} /> 还原</button></div>}</div>)}</div>}</section>
    <p className="workspace-note">下载完整服务器归档以便迁移或还原。还原前会自动备份当前数据，完成后需要重启 API 服务。</p>
    {confirmRestore && <ConfirmDialog danger confirmLabel="确认还原" description={`这会覆盖当前账号、书签和服务器数据。系统会先备份当前数据；还原后必须重启 API 服务。`} loading={running} onCancel={() => setConfirmRestore(null)} onConfirm={() => void restore(confirmRestore)} title={`还原 ${confirmRestore}？`} />}
  </div>
}
function PreferenceSelect({ label, description, value, onChange, options }: { label: string; description: string; value: string; onChange: (value: string) => void; options: string[][] }) { return <label className="preference-row"><span><strong>{label}</strong><small>{description}</small></span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select></label> }
function PreferenceToggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (value: boolean) => void }) { return <label className="preference-row"><span><strong>{label}</strong><small>{description}</small></span><input aria-label={label} checked={checked} className="toggle-input" onChange={(event) => onChange(event.target.checked)} type="checkbox" /></label> }

const helpArticles = [
  { id: 'setup', title: '如何连接侧边栏？', keywords: '连接 设备码 pairing sidebar connect browser', content: '进入“浏览器与设备”，填写浏览器名称并生成一次性连接码，然后在侧边栏输入 API 地址和设备码。连接码 10 分钟内有效且只能使用一次。' },
  { id: 'organize', title: '如何整理和恢复书签？', keywords: '多选 分类 文件夹 回收站 trash restore folders bookmarks', content: '在“书签管理”中整理书签和文件夹，支持 Ctrl / ⌘ 多选、Shift 连选和空白处框选。已删除的项目可在同页回收站恢复。' },
  { id: 'import', title: '如何导入或导出书签？', keywords: '导入 导出 HTML XBEL import export', content: '在“数据与备份”中导入浏览器导出的 HTML 或未加密 XBEL，书签会追加到服务器书签库。导出 HTML 可直接导入其他浏览器。' },
  { id: 'backups', title: '如何备份和还原？', keywords: '备份 还原 backup restore schedule', content: '在“数据与备份”中展开服务器备份与还原，可设置自动备份、立即备份或下载归档。还原会先保护当前数据，并需要重启 API 服务。' },
  { id: 'errors', title: '常见错误状态是什么意思？', keywords: '401 409 422 423 429 错误 error', content: '401 表示需要重新登录；409 表示数据已变化，请刷新后重试；422 表示数据格式无法识别；423 表示资源暂时被占用；429 表示请求过于频繁。' },
  { id: 'security', title: '服务器会保存哪些数据？', keywords: '安全 隐私 数据 保存 privacy security data', content: '服务器保存账号、书签与文件夹、设备连接信息和备份数据。侧边栏通过每个浏览器独立的一次性连接码连接你的服务器。' },
]
export function HelpPage({ navigate }: PageProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>('setup')
  const articles = useMemo(() => { const normalized = query.trim().toLowerCase(); return helpArticles.filter((article) => !normalized || `${article.title} ${article.keywords} ${article.content}`.toLowerCase().includes(normalized)) }, [query])
  return <div className="feature-page"><section className="panel help-search-panel"><label className="help-search"><CircleHelp size={17} /><input onChange={(event) => setQuery(event.target.value)} placeholder="搜索连接、书签、备份…" type="search" value={query} /></label><div className="help-layout"><aside className="help-topics"><strong>常见主题</strong>{helpArticles.slice(0, 4).map((article) => <button className={open === article.id ? 'active' : ''} key={article.id} onClick={() => setOpen(article.id)} type="button">{article.title}</button>)}</aside><div className="faq-list">{articles.length === 0 ? <div className="feature-empty compact-empty"><CircleHelp size={25} /><h3>没有匹配的帮助内容</h3><p>换一个关键词试试。</p></div> : articles.map((article) => <article className={`faq-item ${open === article.id ? 'open' : ''}`} key={article.id}><button onClick={() => setOpen(open === article.id ? null : article.id)} type="button"><strong>{article.title}</strong>{open === article.id ? <ChevronDown size={17} /> : <ChevronRight size={17} />}</button>{open === article.id && <p>{article.content}</p>}</article>)}</div></div></section><div className="quick-links"><button className="panel-link" onClick={() => navigate('connections')} type="button"><Laptop size={18} /><span><strong>浏览器与设备</strong><small>连接侧边栏并管理设备</small></span><ChevronRight size={16} /></button><button className="panel-link" onClick={() => navigate('data')} type="button"><CloudUpload size={18} /><span><strong>数据与备份</strong><small>导入导出书签，备份和还原服务器</small></span><ChevronRight size={16} /></button></div></div>
}

export function AboutPage() {
  const [health, setHealth] = useState<api.HealthResponse | null>(null)
  const [loading, setLoading] = useState(true)
  async function load() { setLoading(true); try { setHealth(await api.getHealth()) } catch { setHealth(null) } finally { setLoading(false) } }
  useEffect(() => { void load() }, [])
  return <div className="feature-page"><section className="about-hero panel"><span className="about-logo"><Fingerprint size={30} /></span><div><h3>WOTTY BOOKMARK</h3><p>让书签管理回到你自己的服务器。后台负责账户、设备和书签库状态；侧边栏负责日常收藏、整理和访问。</p></div></section><div className="about-grid"><section className="panel"><div className="panel-heading"><div><p className="eyebrow">SERVICE STATUS</p><h3>服务状态</h3></div><div className="inline-actions"><span className={`service-status ${health ? 'online' : 'offline'}`}><i />{loading ? '检查中…' : health ? '运行正常' : '无法连接'}</span><button className="toolbar-button compact" disabled={loading} onClick={() => void load()} type="button"><RefreshCw size={14} /> 刷新状态</button></div></div><dl className="about-details"><div><dt>API 服务</dt><dd>{health?.service ?? '—'}</dd></div><div><dt>API 版本</dt><dd>{health?.version ?? '—'}</dd></div><div><dt>访问地址</dt><dd>{window.location.origin}</dd></div></dl>{!health && !loading && <p className="form-error">无法连接服务，请确认 Rust API 正在运行。</p>}</section><section className="panel"><div className="panel-heading"><div><p className="eyebrow">ARCHITECTURE</p><h3>当前架构</h3></div></div><div className="architecture-list"><div><Bookmark size={17} /><span><strong>服务器书签库</strong><small>书签数据保存在自有服务器并跨浏览器使用</small></span></div><div><ShieldCheck size={17} /><span><strong>一次性设备码</strong><small>每个浏览器单独命名并绑定设备会话</small></span></div><div><Laptop size={17} /><span><strong>浏览器侧边栏</strong><small>直接操作服务器书签，不读取浏览器原生书签</small></span></div></div></section></div><p className="workspace-note"><span>管理后台版本</span> {adminVersion} · <span>当前页面不会收集书签内容</span></p></div>
}

function formatBytes(bytes: number) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB` }
function formatDate(value: string) { return new Date(value).toLocaleString() }
