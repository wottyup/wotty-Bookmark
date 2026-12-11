import { useEffect, useRef, useState } from 'react'
import { IconMotionContext } from './icons'
import { LibraryFaviconAccount } from './local-library-favicon'
import {
  LayoutDashboard,
  HardDrive,
  FolderTree,
  Trash2,
  KeyRound,
  RefreshCw,
  Cloud,
  Laptop,
  User,
  Sliders,
  ArrowUpDown,
  HelpCircle,
  Info,
  Search,
  LogOut,
  Link2,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sun,
  Moon,
  Languages,
  Keyboard,
  Eye,
  EyeOff,
} from './icons'
import {
  DevicesPage,
  PreferencesPage,
  HelpPage,
  AboutPage,
  BackupPage,
} from './FeaturePages'
import { LibraryTransferPage } from './LibraryTransferPage'
import { LibraryTrashPage } from './LibraryTrashPage'
import { CategoryManagementPage } from './CategoryManagementPage'
import { copyText } from './clipboard'
import * as api from './api'
import { GlobalUiLocalization, translate, type Locale } from './i18n'
import { applyAdminTheme, loadActiveSection, loadPreferences, saveActiveSection, savePreferences, loadSidebarCollapsed, saveSidebarCollapsed, type Preferences } from './preferences'
import { confirmAdminAction, dismissAdminConfirmation, dismissAdminToast } from './admin-prompts'

import { version as adminVersion } from '../package.json'
import { CommandPalette } from './CommandPalette'
import { QuickCreateModal } from './QuickCreateModal'
import { WorkspaceOverview } from './WorkspaceOverview'
import { ShortcutHelp } from './ShortcutHelp'
import { isTypingTarget, shortcutAction } from './workspace-shortcuts'
import { useModalDialog } from './use-modal-dialog'
import { ADMIN_SECTIONS, adminLocationFromUrl, adminLocationPath, resolveAdminDestination, type AdminLocation, type AdminSection } from './admin-navigation'
import { WorkspaceDisclosure } from './WorkspaceDisclosure'
import { BookmarkWorkspace } from './BookmarkWorkspace'
import type { CommandPageEntry } from './command-palette'

type NavIconName =
  | 'overview'
  | 'storage'
  | 'categories'
  | 'trash'
  | 'passwords'
  | 'sidebar'
  | 'backup'
  | 'devices'
  | 'account'
  | 'preferences'
  | 'import-export'
  | 'help'
  | 'about'
  | 'sync'


type NavItem = { id: AdminSection; label: string; icon: NavIconName; hidden?: boolean }
type NavGroup = { label?: string; items: NavItem[] }

function getNavGroups(locale: Locale): NavGroup[] {
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)
  return [{ items: [
    { id: 'overview', label: t('navOverview'), icon: 'overview' },
    { id: 'categories', label: t('navBookmarks'), icon: 'categories' },
    { id: 'connections', label: t('navConnections'), icon: 'sidebar' },
    { id: 'data', label: t('navData'), icon: 'backup' },
    { id: 'settings', label: t('navSettings'), icon: 'preferences' },
    { id: 'help', label: t('navSupport'), icon: 'help' },
  ] }]
}

function allNavItems(groups: NavGroup[]) {
  return groups.flatMap((group) => group.items)
}

function getCommandPages(locale: Locale): CommandPageEntry[] {
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)
  return [
    ...allNavItems(getNavGroups(locale)).map(item => ({ id: item.id, label: item.label })),
    { id: 'trash', label: t('navTrash'), group: t('navBookmarks'), searchOnly: true },
    { id: 'app-passwords', label: t('navSidebarConnection'), group: t('navConnections'), keywords: '连接码 pairing sidebar browser', searchOnly: true },
    { id: 'devices', label: t('navDevices'), group: t('navConnections'), searchOnly: true },
    { id: 'import-export', label: t('navImportExport'), group: t('navData'), searchOnly: true },
    { id: 'backup', label: t('navBackup'), group: t('navData'), keywords: '还原 restore', searchOnly: true },
    { id: 'account', label: t('navAccount'), group: t('navSettings'), searchOnly: true },
    { id: 'preferences', label: t('navPreferences'), group: t('navSettings'), keywords: '主题 theme language 语言', searchOnly: true },
    { id: 'about', label: t('navAbout'), group: t('navSupport'), keywords: '服务状态 service status', searchOnly: true },
  ]
}

function NavIcon({ name, size = 18 }: { name: NavIconName; size?: number }) {
  switch (name) {
    case 'overview':
      return <LayoutDashboard size={size} strokeWidth={1.8} />
    case 'storage':
      return <HardDrive size={size} strokeWidth={1.8} />
    case 'categories':
      return <FolderTree size={size} strokeWidth={1.8} />
    case 'trash':
      return <Trash2 size={size} strokeWidth={1.8} />
    case 'passwords':
      return <KeyRound size={size} strokeWidth={1.8} />
    case 'sidebar':
      return <Link2 size={size} strokeWidth={1.8} />
    case 'sync':
      return <RefreshCw size={size} strokeWidth={1.8} />
    case 'backup':
      return <Cloud size={size} strokeWidth={1.8} />
    case 'devices':
      return <Laptop size={size} strokeWidth={1.8} />
    case 'account':
      return <User size={size} strokeWidth={1.8} />
    case 'preferences':
      return <Sliders size={size} strokeWidth={1.8} />
    case 'import-export':
      return <ArrowUpDown size={size} strokeWidth={1.8} />
    case 'help':
      return <HelpCircle size={size} strokeWidth={1.8} />
    case 'about':
      return <Info size={size} strokeWidth={1.8} />
    default:
      return <Info size={size} strokeWidth={1.8} />
  }
}

function BrandLogo({ size = 20, src = '/logo.webp' }: { size?: number; src?: string }) {
  return (
    <img
      alt="Wotty Bookmark Logo"
      className="brand-logo-img"
      height={size}
      src={src}
      width={size}
    />
  )
}

const SESSION_STORAGE_KEY = 'bookmark-vault.session'
const SESSION_RETRY_DELAY_MS = 3000

type SessionCheckState = 'checking' | 'ready' | 'unavailable'
type ServiceState = 'checking' | 'online' | 'offline'

function loadStoredSession(): api.Session | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<api.Session>
    if (!value.token || !value.user?.id || !value.user.loginIdentifier) return null
    return value as api.Session
  } catch {
    localStorage.removeItem(SESSION_STORAGE_KEY)
    return null
  }
}

function persistSession(session: api.Session | null) {
  try {
    if (session) localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    // Private browsing or a storage quota error should not prevent login.
  }
}

function App() {
  const validSections = ADMIN_SECTIONS
  const [preferences, setPreferences] = useState<Preferences>(() => loadPreferences())
  const [location, setLocation] = useState<AdminLocation>(() => adminLocationFromUrl(window.location.pathname, window.location.search)
    ?? resolveAdminDestination(loadActiveSection(validSections, preferences.defaultSection, localStorage))!)
  const activeSection = location.section
  const activePanel = location.panel
  const [session, setSession] = useState<api.Session | null>(() => loadStoredSession())
  const [sessionCheck, setSessionCheck] = useState<SessionCheckState>(session ? 'checking' : 'ready')
  const [sessionNotice, setSessionNotice] = useState('')
  const [sessionRetry, setSessionRetry] = useState(0)
  const [serviceState, setServiceState] = useState<ServiceState>('checking')
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(loadSidebarCollapsed)
  const [commandOpen, setCommandOpen] = useState(false)
  const [quickCreate, setQuickCreate] = useState<'bookmark' | 'folder' | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const categoryFolderId = location.folderId
  const lastBookmarkFolderRef = useRef<string | null>(categoryFolderId)
  const navigationRef = useModalDialog(navigationOpen, () => setNavigationOpen(false))
  const navigationTriggerRef = useRef<HTMLButtonElement>(null)
  const languageVersionRef = useRef(0)
  const languageSaveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const navGroups = getNavGroups(preferences.language)
  const t = (key: Parameters<typeof translate>[1]) => translate(preferences.language, key)

  useEffect(() => {
    if (!navigationOpen) return
    const desktop = window.matchMedia('(min-width: 681px)')
    const closeOnDesktop = () => { if (desktop.matches) setNavigationOpen(false) }
    desktop.addEventListener('change', closeOnDesktop)
    return () => {
      desktop.removeEventListener('change', closeOnDesktop)
    }
  }, [navigationOpen])

  function handleSessionChange(nextSession: api.Session | null) {
    setNavigationOpen(false)
    setCommandOpen(false)
    setQuickCreate(null)
    setShortcutsOpen(false)
    setSession(nextSession)
    setSessionCheck('ready')
    setSessionNotice('')
    persistSession(nextSession)
  }

  useEffect(() => {
    if (!session?.token) return
    return api.subscribeUnauthorized((token) => {
      if (token !== session.token) return
      if (sessionCheck !== 'ready') return
      setNavigationOpen(false)
      setSession(null)
      setSessionCheck('ready')
      setSessionNotice(translate(preferences.language, 'sessionExpired'))
      persistSession(null)
    })
  }, [session?.token, sessionCheck, preferences.language])

  useEffect(() => {
    if (!session?.token || sessionCheck === 'ready') return
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let checking = false
    const check = async () => {
      if (checking) return
      checking = true
      try {
        await api.getCurrentUser(session.token)
        if (!cancelled) setSessionCheck('ready')
      } catch (error) {
        if (cancelled) return
        if (error instanceof api.ApiRequestError && error.status === 401) {
          setSession(null)
          setSessionCheck('ready')
          setSessionNotice(translate(preferences.language, 'sessionExpired'))
          persistSession(null)
          return
        }
        setSessionCheck('unavailable')
        retryTimer = setTimeout(() => void check(), SESSION_RETRY_DELAY_MS)
      } finally {
        checking = false
      }
    }
    const onlineListener = () => {
      if (retryTimer) clearTimeout(retryTimer)
      void check()
    }
    window.addEventListener('online', onlineListener)
    void check()
    return () => {
      cancelled = true
      if (retryTimer) clearTimeout(retryTimer)
      window.removeEventListener('online', onlineListener)
    }
  }, [session?.token, sessionCheck === 'ready', sessionRetry])

  useEffect(() => {
    if (!session || sessionCheck !== 'ready') return
    let cancelled = false
    const check = async () => {
      try {
        await api.getHealth()
        if (!cancelled) setServiceState('online')
      } catch {
        if (!cancelled) setServiceState('offline')
      }
    }
    void check()
    const timer = setInterval(() => void check(), 15000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [session?.token, sessionCheck])

  function navigate(section: string, options?: { folderId?: string | null }) {
    const next = resolveAdminDestination(section, options)
    if (!next) return
    setNavigationOpen(false)
    dismissAdminConfirmation()
    dismissAdminToast()
    if (next.section === 'categories' && !next.panel) lastBookmarkFolderRef.current = next.folderId
    const path = adminLocationPath(next)
    if (window.location.pathname + window.location.search !== path) window.history.pushState(null, '', path)
    setLocation(next)
    saveActiveSection(next.section, validSections)
  }

  useEffect(() => {
    const path = adminLocationPath(location)
    if (window.location.pathname + window.location.search !== path) window.history.replaceState(null, '', path)
    saveActiveSection(activeSection, validSections)
    const onPopState = () => {
      dismissAdminConfirmation()
      dismissAdminToast()
      const next = adminLocationFromUrl(window.location.pathname, window.location.search)
        ?? resolveAdminDestination(loadActiveSection(validSections, loadPreferences().defaultSection, localStorage))!
      setNavigationOpen(false)
      setCommandOpen(false)
      setQuickCreate(null)
      setShortcutsOpen(false)
      const path = adminLocationPath(next)
      if (window.location.pathname + window.location.search !== path) window.history.replaceState(null, '', path)
      if (next.section === 'categories' && !next.panel) lastBookmarkFolderRef.current = next.folderId
      setLocation(next)
      saveActiveSection(next.section, validSections)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    if (!session || sessionCheck !== 'ready') return
    const frame = requestAnimationFrame(() => {
      const content = document.querySelector<HTMLElement>('.workspace-content')
      const target = activePanel && document.querySelector<HTMLElement>(`[data-workspace-panel="${activePanel}"]`)
      if (target) { target.scrollIntoView({ block: 'start' }); target.focus({ preventScroll: true }) }
      else if (content && activeSection !== 'categories') content.scrollTop = 0
    })
    return () => cancelAnimationFrame(frame)
  }, [location, session?.token, sessionCheck])

  function handlePreferencesChange(next: Preferences) {
    const languageChanged = next.language !== preferences.language
    setPreferences(next)
    savePreferences(next)
    document.documentElement.dataset.density = next.density
    document.documentElement.classList.toggle('reduce-motion', next.reduceMotion)
    if (languageChanged) {
      languageVersionRef.current += 1
      if (session) {
        const token = session.token
        const language = next.language
        // Serialize writes: a quick en → zh-CN change must not let a slower
        // earlier request overwrite the later language on the server.
        languageSaveQueueRef.current = languageSaveQueueRef.current
          .catch(() => undefined)
          .then(() => api.updateAccountPreferences(token, { language }))
          .then(() => undefined)
          // A local change is deliberately kept when the service is offline.
          // The next explicit language change will retry with the latest session.
          .catch(() => undefined)
      }
    }
  }

  useEffect(() => {
    if (!session || sessionCheck !== 'ready') return
    const versionAtRequest = languageVersionRef.current
    let cancelled = false
    void api.getAccountPreferences(session.token)
      .then((remote) => {
        if (cancelled || languageVersionRef.current !== versionAtRequest) return
        setPreferences((current) => {
          if (current.language === remote.language) return current
          const next = { ...current, language: remote.language }
          savePreferences(next)
          return next
        })
      })
      // Retain the local preference while an older API image or a temporary
      // network outage cannot serve account preferences.
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [session?.token, sessionCheck])

  useEffect(() => {
    document.documentElement.dataset.density = preferences.density
    applyAdminTheme(preferences)
    document.documentElement.classList.toggle('reduce-motion', preferences.reduceMotion)
    document.documentElement.lang = preferences.language
  }, [preferences])

  function toggleSidebar() {
    setSidebarCollapsed((current) => { saveSidebarCollapsed(!current); return !current })
  }

  function cycleTheme() {
    const themes = ['light', 'dark', 'warm'] as const
    const index = themes.findIndex((theme) => theme === preferences.theme)
    handlePreferencesChange({ ...preferences, theme: themes[(index + 1) % themes.length] })
  }

  function openQuickCreate(kind: 'bookmark' | 'folder') {
    setNavigationOpen(false)
    setCommandOpen(false)
    setQuickCreate(kind)
  }

  useEffect(() => {
    if (!session || sessionCheck !== 'ready') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && commandOpen) {
        if (!event.isComposing) { event.preventDefault(); setCommandOpen(false) }
        return
      }
      const action = shortcutAction(event, isTypingTarget(event.target), Boolean(document.querySelector('[aria-modal="true"]')))
      if (!action) return
      event.preventDefault()
      if (action === 'search') setCommandOpen(true)
      if (action === 'create') openQuickCreate('bookmark')
      if (action === 'help') setShortcutsOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [session?.token, sessionCheck, commandOpen])

  async function handleLogout() {
    setNavigationOpen(false)
    dismissAdminConfirmation()
    dismissAdminToast()
    if (session) await api.logout(session.token).catch(() => undefined)
    handleSessionChange(null)
  }

  if (!session) {
    return <IconMotionContext.Provider value={!preferences.reduceMotion}><GlobalUiLocalization locale={preferences.language}><LoginCard locale={preferences.language} notice={sessionNotice} onLogin={handleSessionChange} /></GlobalUiLocalization></IconMotionContext.Provider>
  }

  if (sessionCheck !== 'ready') {
    return <IconMotionContext.Provider value={!preferences.reduceMotion}><GlobalUiLocalization locale={preferences.language}>
      <main className="auth-page">
        <section className="auth-card session-check-card" role="status">
          <span className="session-check-icon"><RefreshCw size={22} strokeWidth={1.8} /></span>
          <h1>{sessionCheck === 'checking' ? t('sessionChecking') : t('apiConnecting')}</h1>
          <p className="muted">{sessionCheck === 'checking' ? t('sessionCheckingDescription') : t('apiConnectingDescription')}</p>
          <button className="toolbar-button" onClick={() => { setSessionCheck('checking'); setSessionRetry((value) => value + 1) }} type="button">{t('retryNow')}</button>
        </section>
      </main>
    </GlobalUiLocalization></IconMotionContext.Provider>
  }

  const activeLabel = allNavItems(navGroups).find((item) => item.id === activeSection)?.label ?? t('adminConsole')
  const isCategoryWorkspace = activeSection === 'categories'

  return <IconMotionContext.Provider value={!preferences.reduceMotion}><GlobalUiLocalization locale={preferences.language}><LibraryFaviconAccount.Provider value={session.token}>
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${navigationOpen ? 'navigation-open' : ''}`}>
      {navigationOpen && <button aria-label={t('closeNavigation')} className="navigation-scrim" onClick={() => setNavigationOpen(false)} tabIndex={-1} type="button" />}
      <aside aria-label={t('adminConsole')} aria-modal={navigationOpen || undefined} className="sidebar" id="admin-navigation" ref={navigationRef} role={navigationOpen ? 'dialog' : undefined}>
        <div className="sidebar-brand">
          <span className="brand-mark"><BrandLogo size={32} /></span>
          <div className="sidebar-brand-copy"><strong>WOTTY</strong><span>BOOKMARK</span></div>
          <button aria-label={t('closeNavigation')} className="navigation-close icon-button" onClick={() => setNavigationOpen(false)} type="button"><X size={18} /></button>
        </div>
        <button className="sidebar-search" onClick={() => { setNavigationOpen(false); setCommandOpen(true) }} title={t('quickSearch')} type="button"><Search size={16} /><span>{preferences.language === 'en' ? 'Find anything' : '搜索与快捷操作'}</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
        <nav className="nav-list" aria-label={t('adminConsole')}>
          {navGroups.map((group, index) => (
            <div className="nav-group" key={group.label ?? `group-${index}`}>
              {group.label && <p className="nav-group-label">{group.label}</p>}
              {group.items.filter((item) => !item.hidden).map((item) => (
                <button
                  data-autofocus={activeSection === item.id || undefined}
                  aria-current={activeSection === item.id ? 'page' : undefined}
                  className={`nav-item ${activeSection === item.id ? 'active' : ''}`}
                  key={item.id}
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => navigate(item.id)}
                  type="button"
                >
                  <span className="nav-icon"><NavIcon name={item.icon} /></span>
                  <span className="nav-label">{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className={'rail-service-status ' + serviceState} title={t(serviceState === 'online' ? 'serviceOnline' : serviceState === 'offline' ? 'serviceOffline' : 'serviceChecking')}><i /><span>{t(serviceState === 'online' ? 'serviceOnline' : serviceState === 'offline' ? 'serviceOffline' : 'serviceChecking')}</span><small>v{adminVersion}</small></div>
          <div className="sidebar-account-row">
          <div className="sidebar-user" data-i18n-skip title={session.user.loginIdentifier}>
            <span className="sidebar-user-avatar">{session.user.loginIdentifier.charAt(0).toUpperCase()}</span>
            <div>
              <strong>{t('administrator')}</strong>
              <small>{session.user.loginIdentifier}</small>
            </div>
          </div>
          <button aria-label={t('signOut')} title={t('signOut')} className="sidebar-logout" onClick={() => void handleLogout()} type="button">
            <LogOut size={16} strokeWidth={1.8} />
          </button>
          </div>
          <button aria-expanded={!sidebarCollapsed} aria-controls="admin-navigation" aria-label={t(sidebarCollapsed ? 'expandSidebar' : 'collapseSidebar')} title={t(sidebarCollapsed ? 'expandSidebar' : 'collapseSidebar')} className="sidebar-collapse" onClick={toggleSidebar} type="button">{sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}<span>{t('collapseSidebar')}</span></button>
        </div>
      </aside>
      <main className={`main-content ${isCategoryWorkspace ? 'category-main-content' : ''}`}>
        <header className="workspace-header">
          <div className="workspace-heading">
            <button aria-controls="admin-navigation" aria-expanded={navigationOpen} aria-label={t('openNavigation')} className="navigation-trigger icon-button" onClick={() => setNavigationOpen(true)} ref={navigationTriggerRef} type="button"><Menu size={20} /></button>
            <div><p>{t('adminConsole')}</p><h1>{activeLabel}</h1></div>
          </div>
          <div className="workspace-tools">
            <button aria-label={t('quickSearch')} aria-haspopup="dialog" className="workspace-search-trigger" onClick={() => setCommandOpen(true)} type="button"><Search size={16} /><span>{t('quickSearch')}</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
            <div className="workspace-utilities">
              <button aria-label={t('switchTheme')} className="icon-button" onClick={cycleTheme} title={t('switchTheme')} type="button">{preferences.theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}</button>
              <button aria-label={t('switchLanguage')} className="icon-button" onClick={() => handlePreferencesChange({ ...preferences, language: preferences.language === 'en' ? 'zh-CN' : 'en' })} title={t('switchLanguage')} type="button"><Languages size={18} /></button>
              <button aria-label={preferences.language === 'en' ? 'Keyboard shortcuts' : '键盘快捷键'} className="icon-button shortcut-help-trigger" onClick={() => setShortcutsOpen(true)} title={preferences.language === 'en' ? 'Keyboard shortcuts (?)' : '键盘快捷键 (?)'} type="button"><Keyboard size={18} /></button>
            </div>
            <button className="primary-button workspace-create" onClick={() => openQuickCreate('bookmark')} type="button"><Plus size={17} /><span>{t('quickCreate')}</span></button>
          </div>
        </header>
        <div className={`workspace-content ${isCategoryWorkspace ? 'category-workspace-content' : ''}`}>
          {activeSection === 'overview' && <WorkspaceOverview language={preferences.language} navigate={navigate} onCreate={openQuickCreate} onSearch={() => setCommandOpen(true)} token={session.token} />}
          {activeSection === 'categories' && <BookmarkWorkspace language={preferences.language} trash={activePanel === 'trash'} onChange={(trash) => trash ? navigate('trash') : navigate('categories', { folderId: lastBookmarkFolderRef.current })}>
            {activePanel === 'trash'
              ? <LibraryTrashPage navigate={navigate} token={session.token} />
              : <CategoryManagementPage token={session.token} language={preferences.language} requestedFolderId={categoryFolderId} onFolderChange={(folderId) => navigate('categories', { folderId })} />}
          </BookmarkWorkspace>}
          {activeSection === 'connections' && <div className="feature-page consolidated-workspace">
            <SidebarConnectionPage token={session.token} />
            <WorkspaceDisclosure panel="devices" title={t('navDevices')} description={t('devicesSummary')} reveal={activePanel === 'devices'} revealKey={location}>
              <DevicesPage navigate={navigate} onSessionRevoked={() => handleSessionChange(null)} token={session.token} />
            </WorkspaceDisclosure>
          </div>}
          {activeSection === 'data' && <div className="feature-page consolidated-workspace">
            <div data-workspace-panel="transfer" tabIndex={-1}><LibraryTransferPage language={preferences.language} navigate={navigate} token={session.token} /></div>
            <WorkspaceDisclosure panel="backup" title={t('backupRestore')} description={t('backupSummary')} reveal={activePanel === 'backup'} revealKey={location}>
              <BackupPage token={session.token} />
            </WorkspaceDisclosure>
          </div>}
          {activeSection === 'settings' && <div className="feature-page consolidated-workspace">
            <div data-workspace-panel="account" tabIndex={-1}><AccountSettings loginIdentifier={session.user.loginIdentifier} /></div>
            <div data-workspace-panel="preferences" tabIndex={-1}><PreferencesPage onChange={handlePreferencesChange} preferences={preferences} /></div>
          </div>}
          {activeSection === 'help' && <div className="feature-page consolidated-workspace">
            <HelpPage navigate={navigate} token={session.token} />
            <WorkspaceDisclosure panel="about" title={t('aboutStatus')} description={t('aboutSummary')} reveal={activePanel === 'about'} revealKey={location}><AboutPage /></WorkspaceDisclosure>
          </div>}
        </div>
      </main>
    </div>
    <CommandPalette open={commandOpen} token={session.token} language={preferences.language} pages={getCommandPages(preferences.language)} onClose={() => setCommandOpen(false)} onNavigate={navigate} onOpenQuickCreate={openQuickCreate} onCycleTheme={cycleTheme} onToggleLanguage={() => handlePreferencesChange({ ...preferences, language: preferences.language === 'en' ? 'zh-CN' : 'en' })} />
    <QuickCreateModal open={quickCreate !== null} token={session.token} language={preferences.language} defaultKind={quickCreate ?? 'bookmark'} defaultParentId={activeSection === 'categories' ? categoryFolderId : null} onClose={() => setQuickCreate(null)} />
    <ShortcutHelp open={shortcutsOpen} language={preferences.language} onClose={() => setShortcutsOpen(false)} />
  </LibraryFaviconAccount.Provider></GlobalUiLocalization></IconMotionContext.Provider>
}

function LoginCard({ locale, notice, onLogin }: { locale: Locale; notice: string; onLogin: (session: api.Session) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [loginIdentifier, setLoginIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const submittingRef = useRef(false)
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

  async function submit() {
    if (submittingRef.current || !loginIdentifier.trim() || !password) return
    submittingRef.current = true
    setLoading(true)
    setError('')
    try {
      const session = mode === 'login'
        ? await api.login(loginIdentifier, password)
        : await api.register(loginIdentifier, password)
      onLogin(session)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : t('requestFailed'))
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card"><form onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <div className="brand auth-brand"><span className="brand-mark"><BrandLogo size={18} /></span> {t('appName')}</div>
        <p className="eyebrow">SELF-HOSTED BOOKMARK SYNC</p>
        <h1>{t('loginTitle')}</h1>
        <p className="muted">{t('loginDescription')}</p>
        {notice && <p className="session-expired-notice" role="alert">{notice}</p>}
        <label>{t('emailOrUsername')}<input autoComplete="username" required value={loginIdentifier} onChange={(event) => setLoginIdentifier(event.target.value)} placeholder="you@example.com" type="text" /></label>
        <label htmlFor="account-password">{t('password')}</label><div className="auth-password-field"><input id="account-password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder={locale === 'en' ? 'At least 12 characters' : '至少 12 个字符'} type={showPassword ? 'text' : 'password'} /><button aria-label={t(showPassword ? 'hidePassword' : 'showPassword')} aria-pressed={showPassword} className="icon-button" onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={loading || !loginIdentifier || !password} type="submit">{loading ? t('processing') : mode === 'login' ? t('login') : t('createAccount')}</button>
        <button className="switch-button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }} type="button">{mode === 'login' ? t('noAccountCreate') : t('hasAccountLogin')}</button>
        <p className="form-hint">{t('loginHint')}</p>
      </form></section>
    </main>
  )
}


function BookmarkSourceSettings({ onSourceModeChange, token }: { onSourceModeChange: (sourceMode: api.BookmarkSourceMode) => void; token: string }) {
  const [sourceMode, setSourceMode] = useState<api.BookmarkSourceMode>('server')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let cancelled = false
    void api.getAccountPreferences(token)
      .then((preferences) => { if (!cancelled) { setSourceMode(preferences.sourceMode); onSourceModeChange(preferences.sourceMode) } })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [onSourceModeChange, token])

  async function selectServerSource() {
    if (loading || saving || sourceMode === 'server') return
    setSaving(true)
    setNotice('')
    try {
      const preferences = await api.updateAccountPreferences(token, { sourceMode: 'server' })
      setSourceMode(preferences.sourceMode)
      onSourceModeChange(preferences.sourceMode)
      setNotice('书签来源已保存，重新打开或刷新侧边栏后生效。')
    } catch (requestError) {
      setNotice(requestError instanceof Error ? requestError.message : '书签来源保存失败')
    } finally { setSaving(false) }
  }

  return <section className="panel bookmark-source-settings-panel">
    <div className="panel-heading">
      <div><p className="eyebrow">BOOKMARK SOURCE</p><h3>书签来源设置</h3></div>
      <span className="service-status online"><i />{sourceMode === 'browser' ? '浏览器模式' : '服务器模式'}</span>
    </div>
    <p className="account-panel-intro">{sourceMode === 'browser'
      ? '当前使用浏览器书签，可切换为独立服务器书签；切换不会删除已有书签。'
      : '侧边栏直接读写服务器书签库。为每个浏览器生成一次性连接码即可连接。'}</p>
    <div className="bookmark-source-options">
      <button aria-pressed={sourceMode === 'server'} className={'bookmark-source-option ' + (sourceMode === 'server' ? 'active' : '')} disabled={loading || saving} onClick={() => void selectServerSource()} type="button">
        <span className="bookmark-source-option-icon"><HardDrive size={19} /></span>
        <span><strong>独立服务器书签</strong><small>侧边栏直接读写服务器书签库。</small></span>
        <span className="bookmark-source-radio" />
      </button>
    </div>
    {notice && <p className="form-hint left">{notice}</p>}
  </section>
}

function SidebarConnectionPage({ token }: { token: string }) {
  const [sourceMode, setSourceMode] = useState<api.BookmarkSourceMode>('server')
  const [sidebarPairing, setSidebarPairing] = useState<api.SidebarPairing | null>(null)
  const [pairings, setPairings] = useState<api.SidebarPairingRecord[]>([])
  const [browserName, setBrowserName] = useState('')
  const [pairing, setPairing] = useState(false)
  const [loadingPairings, setLoadingPairings] = useState(true)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [pairingError, setPairingError] = useState('')
  async function loadPairings() {
    setLoadingPairings(true)
    try { setPairings(await api.getSidebarPairings(token)) } catch (requestError) { setPairingError(requestError instanceof Error ? requestError.message : '连接码列表读取失败') } finally { setLoadingPairings(false) }
  }
  useEffect(() => { if (sourceMode === 'server') void loadPairings(); else setLoadingPairings(false) }, [sourceMode, token])
  async function handleSidebarPairing() {
    const name = browserName.trim()
    if (!name) {
      setPairingError('请先填写浏览器名称')
      return
    }
    setPairing(true)
    setPairingError('')
    try { setSidebarPairing(await api.createSidebarPairing(token, name)); setBrowserName(''); await loadPairings() } catch (requestError) { setPairingError(requestError instanceof Error ? requestError.message : '设备码创建失败') } finally { setPairing(false) }
  }
  async function revokePairing(id: string) {
    if (!await confirmAdminAction('撤销这个侧边栏连接码？已连接的该浏览器会立即失去访问权限。')) return
    setRevokingId(id); setPairingError('')
    try { await api.revokeSidebarPairing(token, id); if (sidebarPairing?.id === id) setSidebarPairing(null); await loadPairings() } catch (requestError) { setPairingError(requestError instanceof Error ? requestError.message : '连接码撤销失败') } finally { setRevokingId(null) }
  }
  function pairingStatus(item: api.SidebarPairingRecord) {
    if (item.revokedAt) return '已撤销'
    if (item.usedAt) return '已连接'
    if (new Date(item.expiresAt).getTime() <= Date.now()) return '已过期'
    return '待连接'
  }
  return <div className="feature-page bookmark-source-settings-page"><BookmarkSourceSettings onSourceModeChange={setSourceMode} token={token} />{sourceMode === 'server' && <><section className="panel sidebar-pairing-panel"><div className="panel-heading"><div><p className="eyebrow">SIDEBAR CONNECTION</p><h3>侧边栏连接</h3></div></div><p className="account-panel-intro">为每个浏览器生成一次性连接码，连接后即可在侧边栏管理服务器书签库。</p>{sidebarPairing ? <div className="secret-box"><strong>“{sidebarPairing.browserName || browserName || '浏览器'}”连接码已生成，请立即使用</strong><div className="config-fields"><ConfigField label="API 地址" value={sidebarPairing.serverUrl} /><ConfigField label="设备码" value={sidebarPairing.deviceCode} /></div><p>有效期至 {new Date(sidebarPairing.expiresAt).toLocaleString()}，且只能使用一次。</p><button className="toolbar-button compact" onClick={() => setSidebarPairing(null)} type="button">生成另一个连接码</button></div> : <><label className="pairing-browser-field">浏览器名称<input autoFocus maxLength={80} onChange={(event) => { setBrowserName(event.target.value); setPairingError('') }} placeholder="例如：Chrome 工作浏览器" value={browserName} /></label><button className="primary-button compact" disabled={pairing || !browserName.trim()} onClick={() => void handleSidebarPairing()} type="button">{pairing ? '生成中…' : '生成侧边栏连接码'}</button>{pairingError && <p className="form-error">{pairingError}</p>}</>}</section><section className="panel pairing-history-panel"><div className="panel-heading"><div><p className="eyebrow">PAIRING HISTORY</p><h3>已创建的连接码</h3></div><button className="toolbar-button compact" disabled={loadingPairings} onClick={() => void loadPairings()} type="button"><RefreshCw size={14} /> 刷新</button></div>{loadingPairings ? <div className="empty-state"><span>…</span><h4>正在读取连接码</h4></div> : pairings.length === 0 ? <div className="empty-state"><span>◇</span><h4>还没有创建连接码</h4><p>为不同浏览器生成的连接码会显示在这里。</p></div> : <div className="pairing-list">{pairings.map((item) => <div className="pairing-row" key={item.id}><div><strong>{item.browserName}</strong><span>创建于 {new Date(item.createdAt).toLocaleString()} · {item.usedAt ? '已完成连接' : `有效期至 ${new Date(item.expiresAt).toLocaleString()}`}</span></div><div className="pairing-row-actions"><span className={`pairing-status ${item.revokedAt ? 'revoked' : item.usedAt ? 'used' : 'pending'}`}>{pairingStatus(item)}</span>{!item.revokedAt && <button className="danger-button compact" disabled={revokingId !== null} onClick={() => void revokePairing(item.id)} type="button">{revokingId === item.id ? '撤销中…' : '撤销授权'}</button>}</div></div>)}</div>}{pairingError && <p className="form-error">{pairingError}</p>}</section></>}</div>
}

function AccountSettings({ loginIdentifier }: { loginIdentifier: string }) {
  return <section className="workspace-account-summary">
    <User size={19} />
    <div><span>登录账号</span><strong data-i18n-skip>{loginIdentifier}</strong></div>
    <span className="service-status online"><i />账号正常</span>
  </section>
}

function CopyButton({ className = 'copy-btn', value }: { className?: string; value: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    const copied = await copyText(value)
    setState(copied ? 'copied' : 'failed')
    window.setTimeout(() => setState('idle'), 2400)
  }
  const label = state === 'copied' ? '✓ 已复制' : state === 'failed' ? '复制失败' : '复制'
  return <button aria-label={label} className={className} onClick={() => void copy()} title={state === 'failed' ? '浏览器拒绝访问剪贴板，请手动选择文本复制' : '复制'} type="button">{label}</button>
}

function ConfigField({ label, value, copyable = true }: { label: string; value: string; copyable?: boolean }) {
  return (
    <div className="config-field">
      <span className="config-field-label">{label}</span>
      <code className={`config-field-value ${!copyable ? 'config-field-muted' : ''}`}>{value}</code>
      {copyable && (
        <CopyButton value={value} />
      )}
    </div>
  )
}
function GuideStep({ number, title, content }: { number: string; title: string; content: string }) { return <div className="guide-step"><span>{number}</span><div><h4>{title}</h4><p>{content}</p></div></div> }
export default App
