import { createElement, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

export type Locale = 'zh-CN' | 'en'

export type TranslationKey =
  | 'appName'
  | 'adminConsole'
  | 'administrator'
  | 'signOut'
  | 'openNavigation'
  | 'closeNavigation'
  | 'serviceOnline'
  | 'serviceOffline'
  | 'serviceChecking'
  | 'adminWorkspace'
  | 'navOverview'
  | 'navDataManagement'
  | 'navCategories'
  | 'navTrash'
  | 'navSecurityManagement'
  | 'navSidebarConnection'
  | 'navBackup'
  | 'navDevices'
  | 'navSystemSettings'
  | 'navAccount'
  | 'navPreferences'
  | 'navImportExport'
  | 'navHelpSupport'
  | 'navHelp'
  | 'navAbout'
  | 'navBookmarks'
  | 'navConnections'
  | 'navData'
  | 'navSettings'
  | 'navSupport'
  | 'devicesSummary'
  | 'backupRestore'
  | 'backupSummary'
  | 'aboutStatus'
  | 'aboutSummary'
  | 'language'
  | 'languageDescription'
  | 'languageChinese'
  | 'languageEnglish'
  | 'interfaceDensity'
  | 'interfaceDensityDescription'
  | 'densityComfortable'
  | 'densityCompact'
  | 'defaultPage'
  | 'defaultPageDescription'
  | 'reduceMotion'
  | 'reduceMotionDescription'
  | 'confirmDangerousActions'
  | 'confirmDangerousActionsDescription'
  | 'themeBackground'
  | 'themeSavedLocally'
  | 'themeLight'
  | 'themeLightDescription'
  | 'themeDark'
  | 'themeDarkDescription'
  | 'themeWarm'
  | 'themeWarmDescription'
  | 'themeCustom'
  | 'themeCustomDescription'
  | 'themeBackgroundSet'
  | 'themeBackgroundImage'
  | 'themeUploadHint'
  | 'themeProcessing'
  | 'themeReplace'
  | 'themeUpload'
  | 'themeRemove'
  | 'themeTransparency'
  | 'themeTextColor'
  | 'loginTitle'
  | 'loginDescription'
  | 'emailOrUsername'
  | 'password'
  | 'login'
  | 'createAccount'
  | 'processing'
  | 'noAccountCreate'
  | 'hasAccountLogin'
  | 'loginHint'
  | 'requestFailed'
  | 'sessionChecking'
  | 'sessionCheckingDescription'
  | 'apiConnecting'
  | 'apiConnectingDescription'
  | 'retryNow'
  | 'sessionExpired'
  | 'collapseSidebar'
  | 'expandSidebar'
  | 'quickSearch'
  | 'quickCreate'
  | 'switchTheme'
  | 'switchLanguage'
  | 'showPassword'
  | 'hidePassword'
  | 'welcomeBack'

type TranslationTable = Record<TranslationKey, string>

const zhCN: TranslationTable = {
  appName: '书签管理',
  adminConsole: '管理控制台',
  administrator: '管理员',
  signOut: '退出登录',
  openNavigation: '打开导航',
  closeNavigation: '关闭导航',
  serviceOnline: '服务正常',
  serviceOffline: '服务未连接',
  serviceChecking: '连接中',
  adminWorkspace: '管理控制台',
  navOverview: '概览',
  navDataManagement: '数据管理',
  navCategories: '分类管理',
  navTrash: '回收站',
  navSecurityManagement: '安全管理',
  navSidebarConnection: '书签来源设置',
  navBackup: '数据备份',
  navDevices: '设备管理',
  navSystemSettings: '系统设置',
  navAccount: '账号设置',
  navPreferences: '偏好设置',
  navImportExport: '导入/导出',
  navHelpSupport: '帮助与支持',
  navHelp: '帮助中心',
  navAbout: '关于项目',
  navBookmarks: '书签管理',
  navConnections: '浏览器与设备',
  navData: '数据与备份',
  navSettings: '设置',
  navSupport: '帮助与关于',
  devicesSummary: '查看已连接设备，撤销不再使用的会话',
  backupRestore: '服务器备份与还原',
  backupSummary: '自动备份计划、完整服务器归档和还原',
  aboutStatus: '关于与服务状态',
  aboutSummary: '项目版本、运行状态和服务信息',
  language: '界面语言',
  languageDescription: '立即切换管理后台的导航、标题、登录和设置界面。',
  languageChinese: '简体中文',
  languageEnglish: 'English',
  interfaceDensity: '界面密度',
  interfaceDensityDescription: '调整面板和列表的留白。',
  densityComfortable: '舒适',
  densityCompact: '紧凑',
  defaultPage: '默认打开页面',
  defaultPageDescription: '下次打开后台时优先进入的页面。',
  reduceMotion: '减少界面动效',
  reduceMotionDescription: '关闭页面过渡和悬停位移动效。',
  confirmDangerousActions: '危险操作始终确认',
  confirmDangerousActionsDescription: '永久删除、清空和撤销操作前显示确认弹窗。',
  themeBackground: '主题与背景',
  themeSavedLocally: '只保存在当前设备',
  themeLight: '白色',
  themeLightDescription: '简洁明亮',
  themeDark: '黑色',
  themeDarkDescription: '低光阅读',
  themeWarm: '暖色',
  themeWarmDescription: '柔和纸感',
  themeCustom: '自定义',
  themeCustomDescription: '自己的背景',
  themeBackgroundSet: '已设置背景',
  themeBackgroundImage: '背景图片',
  themeUploadHint: '上传后自动压缩，最大 20 MB',
  themeProcessing: '正在处理…',
  themeReplace: '替换',
  themeUpload: '上传',
  themeRemove: '移除背景图片',
  themeTransparency: '内容透明度',
  themeTextColor: '文字颜色',
  loginTitle: '管理你的同步服务',
  loginDescription: '管理你的书签库、整理收藏，并连接常用浏览器。',
  emailOrUsername: '邮箱或用户名',
  password: '密码',
  login: '登录',
  createAccount: '创建账户',
  processing: '处理中…',
  noAccountCreate: '还没有账户？创建账户',
  hasAccountLogin: '已有账户？返回登录',
  loginHint: '账户密码只用于登录；侧边栏连接使用一次性设备码，不要填写账户密码。',
  requestFailed: '请求失败',
  sessionChecking: '正在确认登录状态',
  sessionCheckingDescription: '请稍候，正在核对已保存的登录信息。',
  apiConnecting: '正在连接 API 服务',
  apiConnectingDescription: 'API 服务暂时不可用，正在自动重试。首次启动时可能需要等待 Rust 编译完成。',
  retryNow: '立即重试',
  sessionExpired: '登录已过期，请重新登录。',
  collapseSidebar: '收起侧边栏',
  expandSidebar: '展开侧边栏',
  quickSearch: '搜索书签或命令…',
  quickCreate: '新建',
  switchTheme: '切换主题',
  switchLanguage: '切换语言',
  showPassword: '显示密码',
  hidePassword: '隐藏密码',
  welcomeBack: '欢迎回来',
}

const en: TranslationTable = {
  appName: 'Bookmark Manager',
  adminConsole: 'ADMIN CONSOLE',
  administrator: 'Administrator',
  signOut: 'Sign out',
  openNavigation: 'Open navigation',
  closeNavigation: 'Close navigation',
  serviceOnline: 'Service online',
  serviceOffline: 'Service offline',
  serviceChecking: 'Connecting',
  adminWorkspace: 'Admin workspace',
  navOverview: 'Overview',
  navDataManagement: 'DATA MANAGEMENT',
  navCategories: 'Category management',
  navTrash: 'Trash',
  navSecurityManagement: 'SECURITY',
  navSidebarConnection: 'Bookmark source settings',
  navBackup: 'Data backup',
  navDevices: 'Devices',
  navSystemSettings: 'SETTINGS',
  navAccount: 'Account',
  navPreferences: 'Preferences',
  navImportExport: 'Import / export',
  navHelpSupport: 'HELP & SUPPORT',
  navHelp: 'Help center',
  navAbout: 'About',
  navBookmarks: 'Bookmarks',
  navConnections: 'Browsers & devices',
  navData: 'Data & backups',
  navSettings: 'Settings',
  navSupport: 'Help & about',
  devicesSummary: 'Review connected devices and revoke unused sessions',
  backupRestore: 'Server backup & restore',
  backupSummary: 'Scheduled backups, complete server archives and recovery',
  aboutStatus: 'About & service status',
  aboutSummary: 'Project version, runtime status and service information',
  language: 'Display language',
  languageDescription: 'Updates the admin navigation, headings, sign-in, and settings immediately.',
  languageChinese: '简体中文',
  languageEnglish: 'English',
  interfaceDensity: 'Interface density',
  interfaceDensityDescription: 'Adjust the spacing in panels and lists.',
  densityComfortable: 'Comfortable',
  densityCompact: 'Compact',
  defaultPage: 'Default page',
  defaultPageDescription: 'Choose the page opened first the next time you visit the admin console.',
  reduceMotion: 'Reduce motion',
  reduceMotionDescription: 'Turn off page transitions and hover movement.',
  confirmDangerousActions: 'Always confirm dangerous actions',
  confirmDangerousActionsDescription: 'Show a confirmation before permanently deleting, clearing, or revoking.',
  themeBackground: 'Themes & background',
  themeSavedLocally: 'Saved on this device',
  themeLight: 'White',
  themeLightDescription: 'Clean and bright',
  themeDark: 'Black',
  themeDarkDescription: 'Comfortable in low light',
  themeWarm: 'Warm',
  themeWarmDescription: 'Soft paper tone',
  themeCustom: 'Custom',
  themeCustomDescription: 'Your own background',
  themeBackgroundSet: 'Background set',
  themeBackgroundImage: 'Background image',
  themeUploadHint: 'Compressed automatically, up to 20 MB',
  themeProcessing: 'Processing…',
  themeReplace: 'Replace',
  themeUpload: 'Upload',
  themeRemove: 'Remove background image',
  themeTransparency: 'Surface transparency',
  themeTextColor: 'Text color',
  loginTitle: 'Manage your sync service',
  loginDescription: 'Manage your bookmark library, organize your finds, and connect your browsers.',
  emailOrUsername: 'Email or username',
  password: 'Password',
  login: 'Sign in',
  createAccount: 'Create account',
  processing: 'Working…',
  noAccountCreate: 'No account yet? Create one',
  hasAccountLogin: 'Already have an account? Sign in',
  loginHint: 'Your account password is only for signing in. The sidebar uses a one-time device code; never enter your account password there.',
  requestFailed: 'Request failed',
  sessionChecking: 'Checking your session',
  sessionCheckingDescription: 'Please wait while we verify your saved sign-in.',
  apiConnecting: 'Connecting to the API',
  apiConnectingDescription: 'The API is temporarily unavailable. Retrying automatically. The first startup may take longer while Rust compiles.',
  retryNow: 'Retry now',
  sessionExpired: 'Your session has expired. Please sign in again.',
  collapseSidebar: 'Collapse sidebar',
  expandSidebar: 'Expand sidebar',
  quickSearch: 'Search bookmarks or commands…',
  quickCreate: 'New',
  switchTheme: 'Switch theme',
  switchLanguage: 'Switch language',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  welcomeBack: 'Welcome back',
}

const translations: Record<Locale, TranslationTable> = { 'zh-CN': zhCN, en }

export function translate(locale: Locale, key: TranslationKey): string {
  return translations[locale][key]
}

/**
 * Text emitted by the existing feature modules.  Keeping this separate from
 * the navigation dictionary lets legacy and newly added pages share one
 * language boundary while their business data remains untouched.
 */
const englishInterfaceText: Record<string, string> = {
  '书签保存在自己的服务器，与浏览器原生书签独立。': 'Bookmarks stay on your server, independently of native browser bookmarks.',
  '导入书签': 'Import bookmarks',
  '支持浏览器导出的 HTML 和 XBEL 文件': 'Supports HTML and XBEL bookmark exports',
  '新建书签或文件夹': 'Create a bookmark or folder',
  '管理后台版本': 'Admin console version',
  '当前页面不会收集书签内容': 'This page does not collect bookmark contents',
  '你的书签，井然有序。': 'A little order. A better bookmark library.',
  '集中收藏与整理，在自己的服务器上安心保存。': 'Collect and organize your links, safely on your own server.',
  '管理书签': 'Manage bookmarks',
  '连接浏览器': 'Connect a browser',
  '服务器书签': 'Server bookmarks',
  '书签文件夹': 'Bookmark folders',
  '集中保存在自己的服务器': 'Stored on your own server',
  '按主题整理，查找更轻松': 'Organized by topic, easy to find',
  '连接与使用': 'Connect and get started',
  '常用操作': 'Quick actions',
  '整理文件夹': 'Organize folders',
  '分类、移动与调整书签顺序': 'Sort, move and reorder your bookmarks',
  '导入与导出': 'Import and export',
  '迁移已有收藏，保留自己的副本': 'Bring your bookmarks and keep a copy',
  '管理备份': 'Manage backups',
  '查看备份记录与自动备份计划': 'Backup history and schedules',
  '关闭': 'Close',
  '取消': 'Cancel',
  '确认': 'Confirm',
  '刷新': 'Refresh',
  '刷新中…': 'Refreshing…',
  '重新连接': 'Reconnect',
  '读取失败': 'Could not load',
  '操作失败': 'Action failed',
  '操作完成': 'Completed',
  '已完成': 'Done',
  '处理中…': 'Working…',
  '保存中…': 'Saving…',
  '保存': 'Save',
  '保存设置': 'Save settings',
  '保存修改': 'Save changes',
  '删除': 'Delete',
  '恢复': 'Restore',
  '清空': 'Clear',
  '下载': 'Download',
  '还原': 'Restore',
  '编辑': 'Edit',
  '打开': 'Open',
  '复制': 'Copy',
  '复制失败': 'Copy failed',
  '✓ 已复制': '✓ Copied',
  '生成中…': 'Creating…',
  '检查中…': 'Checking…',
  '运行正常': 'Running normally',
  '无法连接': 'Unable to connect',
  '正常': 'Normal',
  '成功': 'Succeeded',
  '失败': 'Failed',
  '执行中': 'Running',
  '已撤销': 'Revoked',
  '已连接': 'Connected',
  '已过期': 'Expired',
  '待连接': 'Pending',
  '根目录': 'Root',
  '书签': 'Bookmark',
  '文件夹': 'Folder',
  '名称': 'Name',
  '网址': 'URL',
  '保存到': 'Save to',
  '所在文件夹': 'Folder',
  '操作': 'Actions',
  '全部书签': 'All bookmarks',
  '未命名书签': 'Untitled bookmark',
  '没有匹配的书签': 'No matching bookmarks',
  '没有匹配的帮助内容': 'No matching help content',
  '还没有历史版本': 'No history yet',
  '回收站是空的': 'Trash is empty',
  '已删除的书签': 'Deleted bookmarks',
  '清空回收站': 'Empty trash',
  '确认恢复': 'Restore',
  '确认导入': 'Import',
  '确认还原': 'Restore',
  '永久删除': 'Permanently delete',
  '恢复书签？': 'Restore bookmark?',
  '清空回收站？': 'Empty trash?',
  '永久删除？': 'Permanently delete?',
  '撤销这个设备？': 'Revoke this device?',
  '确认撤销': 'Revoke',
  '备份计划': 'Backup schedule',
  '自动备份': 'Automated backups',
  '立即备份': 'Back up now',
  '备份中…': 'Backing up…',
  '最近备份': 'Recent backups',
  '启用每日自动备份': 'Enable daily backups',
  '每天执行时间': 'Daily run time',
  '最多保留份数': 'Maximum backups to keep',
  '下一次备份：': 'Next backup: ',
  '关闭后不会执行定时备份。': 'No scheduled backup will run while disabled.',
  '还没有备份记录': 'No backup records yet',
  '导入文件': 'Import file',
  '文件大小': 'File size',
  '最近修改': 'Last modified',
  '准备下载…': 'Preparing download…',
  '历史版本': 'History',
  '清理旧版本': 'Clean up old versions',
  '选择 HTML、XBEL 或 JSON 文件': 'Choose an HTML, XBEL, or JSON file',
  '服务状态': 'Service status',
  '当前架构': 'Current architecture',
  '刷新状态': 'Refresh status',
  '账号信息': 'Account information',
  '账号状态': 'Account status',
  '登录方式': 'Sign-in method',
  '邮箱或用户名': 'Email or username',
  '账户安全': 'Account security',
  '删除账户': 'Delete account',
  '侧边栏连接': 'Sidebar connection',
  '书签来源设置': 'Bookmark source settings',
  '浏览器模式': 'Browser mode',
  '服务器模式': 'Server mode',
  '浏览器原生书签': 'Native browser bookmarks',
  '独立服务器书签': 'Independent server bookmarks',
  '当前使用浏览器书签，可切换为独立服务器书签；切换不会删除已有书签。': 'You currently use browser bookmarks. You can switch to independent server bookmarks without deleting existing bookmarks.',
  '侧边栏直接读写服务器书签库。为每个浏览器生成一次性连接码即可连接。': 'The sidebar reads and writes the server bookmark library directly. Create a one-time connection code for each browser to connect.',
  '选择侧边栏使用的书签来源。切换只改变侧边栏读写目标，不会自动删除另一侧的书签。': 'Choose which bookmark source the sidebar uses. Switching only changes the sidebar read/write target; it does not delete bookmarks on the other side.',
  '侧边栏读写服务器书签库，不依赖浏览器原生书签。': 'The sidebar reads and writes the server bookmark library without relying on native browser bookmarks.',
  '书签来源已保存，重新打开或刷新侧边栏后生效。': 'Bookmark source saved. Reopen or refresh the sidebar for it to take effect.',
  '已创建的连接码': 'Created connection codes',
  '浏览器名称': 'Browser name',
  'API 地址': 'API address',
  '设备码': 'Device code',
  '生成另一个连接码': 'Create another connection code',
  '生成侧边栏连接码': 'Create sidebar connection code',
  '正在读取连接码': 'Loading connection codes',
  '还没有创建连接码': 'No connection codes yet',
  '开启加密，并再次填写同一串': 'Enable encryption and enter the same password',
  '创建中…': 'Creating…',
  '正在生成…': 'Generating…',
  '生成并填入专用密码': 'Generate and fill password',
  '还没有专用密码': 'No password yet',
  '书签组织架构': 'Bookmark organization',
  '服务器书签组织架构': 'Server bookmark organization',
  '收起': 'Collapse',
  '展开': 'Expand',
  '展开全部': 'Expand all',
  '收起全部': 'Collapse all',
  '按文件夹分类': 'Grouped by folder',
  '选择目标文件夹…': 'Choose destination folder…',
  '可批量移动或移入回收站': 'Move in bulk or send to trash',
  '取消选择': 'Clear selection',
  '确认移动': 'Move',
  '移动到…': 'Move to…',
  '服务器书签库暂时无法连接': 'Server bookmark library is unavailable',
  '正在加载服务器书签库…': 'Loading server bookmark library…',
  '我的服务器书签库': 'My server bookmark library',
  '独立书签库': 'Independent bookmark library',
  '根目录书签': 'Root bookmarks',
  '仅看根目录书签': 'Show only root bookmarks',
  '只显示根目录直属书签': 'Show only bookmarks directly in the root',
  '显示全部书签': 'Show all bookmarks',
  '根目录还没有书签': 'No bookmarks in the root yet',
  '关闭筛选可查看全部书签；新建时可以选择根目录。': 'Turn off the filter to see all bookmarks. Select Root when creating a bookmark to save it here.',
  '新建内容': 'Create content',
  '导入浏览器书签': 'Import browser bookmarks',
  '选择浏览器书签文件': 'Choose browser bookmark file',
  '文件夹管理': 'Folder management',
  '服务器书签库回收站': 'Server bookmark library trash',
  '暂无文件夹，可在上方新建文件夹。': 'No folders yet. Create one above.',
  '编辑书签': 'Edit bookmark',
  '编辑文件夹': 'Edit folder',
  '修改后会立即同步到服务器书签库。': 'Changes are saved to the server bookmark library immediately.',
  '移动文件夹会保留其中的书签和子文件夹。': 'Moving a folder preserves its bookmarks and child folders.',
  '服务器存储摘要': 'Server storage summary',
  '端到端加密': 'End-to-end encrypted',
  '存储占用': 'Storage used',
  '同步状态': 'Sync status',
  '文件数量': 'Files',
  '占用空间': 'Storage used',
  '单文件上限': 'Per-file limit',
  '暂无记录': 'No records',
  '读取中': 'Loading',
  '尚未同步': 'Not synced yet',
  '待配置': 'Needs setup',
  '准备就绪': 'Ready',
  '从服务器书签库开始管理': 'Start with your server bookmark library',
  '三步完成配置': 'Get set up in three steps',
  '连接服务器书签库': 'Connect the server bookmark library',
  '直接收藏和整理': 'Save and organize directly',
}

const englishInterfacePatterns: Array<[RegExp, string]> = [
  [/^已选择 (\d+) 个$/, 'Selected $1'],
  [/^(\d+) 个结果 · (\d+) 个文件夹$/, '$1 results · $2 folders'],
  [/^(\d+) 个书签 · 总目录$/, '$1 bookmarks · all folders'],
  [/^(\d+) 条书签$/, '$1 bookmarks'],
  [/^显示 (\d+) 条$/, 'Showing $1'],
  [/^当前筛选：(\d+) 条$/, 'Current filter: $1'],
  [/^(\d+) 个$/, '$1'],
  [/^(\d+) 项$/, '$1 items'],
  [/^(\d+) 级$/, 'Level $1'],
  [/^已将 (\d+) 个书签归入目标文件夹$/, 'Moved $1 bookmarks to the destination folder'],
  [/^已将 (\d+) 个书签移到根目录$/, 'Moved $1 bookmarks to root'],
  [/^已将 (\d+) 个书签移入服务器书签库回收站$/, 'Moved $1 bookmarks to the server library trash'],
  [/^已导入 (\d+) 个书签节点到服务器书签库$/, 'Imported $1 bookmark nodes into the server library'],
  [/^已迁移 (\d+) 个节点$/, 'Migrated $1 nodes'],
  [/^创建于 (.+) · 已完成连接$/, 'Created $1 · connected'],
  [/^创建于 (.+) · 有效期至 (.+)$/, 'Created $1 · expires $2'],
  [/^有效期至 (.+)，且只能使用一次。$/, 'Expires $1 and can only be used once.'],
  [/^删除于 (.+)$/, 'Deleted $1'],
  [/^最近活动 (.+) · 登记于 (.+)$/, 'Active $1 · registered $2'],
  [/^下一次备份：(.*)$/, 'Next backup: $1'],
  [/^备份已完成：(.*)。$/, 'Backup complete: $1.'],
  [/^已清理 (\d+) 个旧版本。$/, 'Cleaned up $1 old versions.'],
  [/^将“(.+)”移入服务器书签库回收站？$/, 'Move “$1” to the server library trash?'],
  [/^将“(.+)”及其子内容移入服务器书签库回收站？$/, 'Move “$1” and its contents to the server library trash?'],
  [/^将“(.+)”及其子内容永久删除？此操作无法恢复。$/, 'Permanently delete “$1” and its contents? This cannot be undone.'],
  [/^(\d+) 个书签 · (\d+) 个文件夹$/, '$1 bookmarks · $2 folders'],
  [/^显示 (\d+) \/ (\d+)$/, 'Showing $1 / $2'],
  [/^最近同步 (.+)$/, 'Last synced $1'],
  [/^单文件上限 (.+)$/, 'Per-file limit $1'],
  [/^(.*) 条书签$/, '$1 bookmarks'],
  [/^(.*) 个文件夹$/, '$1 folders'],
  [/^原位置：(.*)$/, 'Original location: $1'],
  [/^(.+) · 删除于 (.+)$/, '$1 · deleted $2'],
  [/^(.+) · 登记于 (.+)$/, '$1 · registered $2'],
  [/^(.+) 个可用历史版本$/, '$1 available history versions'],
  [/^已导入 (.+) 个书签节点到服务器书签库$/, 'Imported $1 bookmark nodes into the server library'],
  [/^已迁移 (.+) 个节点$/, 'Migrated $1 nodes'],
  [/^创建于 (.+) · 有效期至 (.+)$/, 'Created $1 · expires $2'],
  [/^有效期至 (.+)，且只能使用一次。$/, 'Expires $1 and can be used only once.'],
  [/^(.+)连接码已生成，请立即使用$/, '$1 connection code is ready. Use it now.'],
  [/^删除于 (.+)$/, 'Deleted $1'],
  [/^(.+) 级$/, 'Level $1'],
  [/^下一次备份：(.*)$/, 'Next backup: $1'],
  [/^备份已完成：(.*)。$/, 'Backup complete: $1.'],
  [/^已清理 (.+) 个旧版本。$/, 'Cleaned up $1 old versions.'],
]

Object.assign(englishInterfaceText, {
  "数据正在被其他操作使用，请稍后再试。": "The data is in use. Please try again shortly.",
  "数据已发生变化，请刷新后重试。": "The data has changed. Refresh and try again.",
  "数据已变化，请刷新后重试。": "The data has changed. Refresh and try again.",
  "侧边栏直接读写服务器书签库。": "The sidebar reads and writes your server bookmark library directly.",
  "为每个浏览器生成一次性连接码，连接后即可在侧边栏管理服务器书签库。": "Create a one-time code for each browser to manage your server bookmarks from the sidebar.",
  "搜索连接、书签、备份…": "Search connections, bookmarks, backups…",
  "进入“浏览器与设备”，填写浏览器名称并生成一次性连接码，然后在侧边栏输入 API 地址和设备码。连接码 10 分钟内有效且只能使用一次。": "Open Browsers & devices, enter a browser name, and create a one-time connection code. Enter the API URL and device code in the sidebar. Codes expire in 10 minutes and can only be used once.",
  "如何整理和恢复书签？": "How do I organize and restore bookmarks?",
  "在“书签管理”中整理书签和文件夹，支持 Ctrl / ⌘ 多选、Shift 连选和空白处框选。已删除的项目可在同页回收站恢复。": "Organize bookmarks and folders in Bookmarks. Ctrl / ⌘ adds to the selection, Shift selects a range, and dragging over empty space selects an area. Restore deleted items from Trash on the same page.",
  "如何导入或导出书签？": "How do I import or export bookmarks?",
  "在“数据与备份”中导入浏览器导出的 HTML 或未加密 XBEL，书签会追加到服务器书签库。导出 HTML 可直接导入其他浏览器。": "Import browser HTML or unencrypted XBEL in Data & backups to add bookmarks to the server library. Export HTML to import your bookmarks into another browser.",
  "如何备份和还原？": "How do I back up and restore data?",
  "在“数据与备份”中展开服务器备份与还原，可设置自动备份、立即备份或下载归档。还原会先保护当前数据，并需要重启 API 服务。": "Expand Server backup & restore in Data & backups to schedule backups, back up now, or download an archive. Restoring first backs up the current data and requires an API restart.",
  "401 表示需要重新登录；409 表示数据已变化，请刷新后重试；422 表示数据格式无法识别；423 表示资源暂时被占用；429 表示请求过于频繁。": "401 means sign in again; 409 means the data changed, so refresh and retry; 422 means the format is invalid; 423 means the resource is busy; 429 means requests are too frequent.",
  "服务器保存账号、书签与文件夹、设备连接信息和备份数据。侧边栏通过每个浏览器独立的一次性连接码连接你的服务器。": "The server stores accounts, bookmarks, folders, device connections, and backups. Each browser connects to your server with its own one-time code.",
  "浏览器与设备": "Browsers & devices",
  "数据与备份": "Data & backups",
  "连接侧边栏并管理设备": "Connect the sidebar and manage devices",
  "导入导出书签，备份和还原服务器": "Import and export bookmarks, back up and restore the server",
  "备份账号、书签和服务器数据。": "Back up accounts, bookmarks, and server data.",
  "下载完整服务器归档以便迁移或还原。还原前会自动备份当前数据，完成后需要重启 API 服务。": "Download a complete server archive for migration or recovery. Restoring first backs up current data and requires an API restart.",
  "这会覆盖当前账号、书签和服务器数据。系统会先备份当前数据；还原后必须重启 API 服务。": "This replaces current accounts, bookmarks, and server data. Current data is backed up first. Restart the API service after restoring.",
  "账号正常": "Account active",
  "返回书签管理": "Back to bookmarks",
  "解锁中…": "Unlocking…",
  "导入完成，书签已显示在“书签管理”": "Import complete. Bookmarks are now in “Bookmarks”.",
  "进入“浏览器与设备”，填写浏览器名称并生成一次性设备码，然后在 WOTTY BOOKMARK 侧边栏输入 API 地址和设备码。连接码 10 分钟内有效且只能使用一次。": "Open Browsers & devices, enter a browser name, and generate a one-time device code. Enter the API URL and code in the WOTTY BOOKMARK sidebar. The code expires in 10 minutes and can only be used once.",
  "在“浏览器与设备”页面填写浏览器名称并生成连接信息，将 API 地址和一次性设备码分别填入 WOTTY BOOKMARK 侧边栏。设备码 10 分钟内有效且只能使用一次，连接后不需要应用密码或登录密码。": "Enter a browser name in Browsers & devices and generate connection details. Enter the API URL and one-time device code in the WOTTY BOOKMARK sidebar. The code expires in 10 minutes and is single-use. No app or sign-in password is needed after pairing.",
  "同步完成后，服务器会自动解密并建立索引。": "After syncing, the server decrypts and builds an index automatically.",
  '401 409 422 423 429 错误': 'Errors 401 409 422 423 429',
  '24 小时制，例如 03:00。': 'Uses 24-hour time, for example 03:00.',
  'API 服务': 'API service',
  'API 版本': 'API version',
  'Chrome 应用商店': 'Chrome Web Store',
  'Edge 应用商店': 'Edge Add-ons',
  'WOTTY BOOKMARK 管理后台': 'WOTTY BOOKMARK admin console',
  '· 删除于': '· deleted ',
  '· 登记于': '· registered ',
  '”连接码已生成，请立即使用': '” connection code is ready. Use it now.',
  '一次性设备码': 'One-time device code',
  '下载当前 `bookmarks.xbel` 原始文件，可用于备份或迁移到另一台服务。': 'Download the current raw `bookmarks.xbel` file for backup or migration to another service.',
  '两处填写同一串。': 'Enter the same password in both places.',
  '个': 'items',
  '删除于': 'Deleted',
  '刷新分类树': 'Refresh category tree',
  '备份已完成：': 'Backup complete: ',
  '导入/导出': 'Import / export',
  '导入完成': 'Import complete',
  '导入并覆盖？': 'Import and replace?',
  '导出 bookmarks.xbel': 'Export bookmarks.xbel',
  '已导入': 'Imported',
  '已选择': 'Selected',
  '当前筛选：': 'Current filter: ',
  '恢复历史版本？': 'Restore history version?',
  '所选文件': 'Selected file',
  '折叠': 'Collapse',
  '操作失败，请重试': 'Action failed. Please try again.',
  '显示': 'Showing',
  '最近活动': 'Last active',
  '有效期至': 'Expires',
  '服务器书签列表': 'Server bookmark list',
  '服务器书签库': 'Server bookmark library',
  '服务器书签库回收站已清空': 'Server bookmark library trash emptied',
  '服务器书签库读取失败': 'Could not load server bookmark library',
  '服务器书签库还是空的': 'Server bookmark library is empty',
  '服务器会保存哪些数据？': 'What data does the server store?',
  '条': 'items',
  '条书签': 'bookmarks',
  '根目录下': 'At root',
  '格式待处理': 'Format pending',
  '清除搜索': 'Clear search',
  '用户名': 'Username',
  '登录已过期，请重新登录。': 'Your session expired. Sign in again.',
  '登录已过期，请重新登录后再试。': 'Your session expired. Sign in again and retry.',
  '登录账号': 'Sign-in account',
  '移动到此处': 'Move here',
  '至少 12 个字符': 'At least 12 characters',
  '让书签管理回到你自己的服务器。后台负责账户、设备和书签库状态；侧边栏负责日常收藏、整理和访问。': 'Bring bookmark management back to your own server. The admin console handles account, devices, and library status; the sidebar handles daily saving, organization, and access.',
  '读取存储状态失败': 'Could not load storage status',
  '返回分类管理': 'Back to Category management',
  '还没有可管理的书签索引': 'There is no manageable bookmark index yet',
  '还没有登记设备': 'There are no registered devices yet',
  '这个管理模块正在设计中，书签管理和侧边栏会保持独立运行。': 'This management module is still being designed. Bookmark management and the sidebar continue to work independently.',
  '这些书签已经在目标文件夹中': 'These bookmarks are already in the destination folder',
  '这会永久删除回收站中的所有记录，且无法恢复。': 'This permanently deletes every trash record and cannot be undone.',
  '进入“侧边栏连接”，填写浏览器名称并生成一次性设备码，然后在 WOTTY BOOKMARK 侧边栏输入 API 地址和设备码。连接码 10 分钟内有效且只能使用一次。': 'Go to Sidebar connection, enter a browser name, and create a one-time device code. Then enter the API address and device code in the WOTTY BOOKMARK sidebar. The code works once and expires in 10 minutes.',
  '连接码列表读取失败': 'Could not load connection codes',
  '连接码撤销失败': 'Could not revoke connection code',
  '项': 'items',
  '个书签 · 总目录': 'bookmarks · all folders',
  '个书签节点到服务器书签库': 'bookmark nodes into the server library',
  '个可用历史版本': 'available history versions',
  '个文件夹': 'folders',
  '个结果 ·': 'results ·',
  '为不同浏览器生成的连接码会显示在这里。': 'Connection codes created for different browsers appear here.',
  '为什么后台能管理加密书签？': 'Why can the admin console manage encrypted bookmarks?',
  '也可以拖动已选书签到左侧文件夹': 'You can also drag selected bookmarks to a folder on the left',
  '书签会恢复到原文件夹；如果原文件夹不存在，将恢复到根目录。': 'The bookmark returns to its original folder, or to the root if that folder no longer exists.',
  '书签保存在你自己的服务器上；为每个浏览器生成一次性连接码后，就能在侧边栏直接收藏、整理和访问。': 'Bookmarks live on your own server. Create a one-time connection code for each browser to save, organize, and open them directly from the sidebar.',
  '书签名称': 'Bookmark name',
  '书签已保存到服务器书签库': 'Bookmark saved to the server library',
  '书签已更新': 'Bookmark updated',
  '书签归类失败，请刷新后重试': 'Could not organize bookmarks. Refresh and try again.',
  '书签数据保存在自有服务器并跨浏览器使用': 'Bookmark data is stored on your server and shared across browsers',
  '书签文件夹': 'Bookmark folders',
  '书签移动失败，请刷新后重试': 'Could not move bookmarks. Refresh and try again.',
  '点击回到根目录，也可将书签或文件夹拖到此处': 'Open root, or drop bookmarks or folders here to move them',
  '书签读取失败': 'Could not load bookmarks',
  '从分类管理页移除的书签会显示在这里。': 'Bookmarks removed from Category management appear here.',
  '例如：Chrome 工作浏览器': 'For example: Chrome work browser',
  '例如：稍后阅读': 'For example: Read later',
  '侧边栏 API 地址 设备码 pairing': 'sidebar API address device code pairing',
  '侧边栏 API 地址 设备码 浏览器名称': 'sidebar API address device code browser name',
  '侧边栏的新增、移动和删除会直接保存到服务器书签库。': 'Sidebar additions, moves, and deletions are saved directly to the server library.',
  '侧边栏设备码如何使用？': 'How do I use a sidebar device code?',
  '保存到服务器': 'Save to server',
  '全部书签': 'All bookmarks',
  '关闭后不会执行定时备份。': 'No scheduled backup will run while disabled.',
  '创建于': 'Created',
  '创建失败': 'Could not create',
  '删除书签失败，请刷新后重试': 'Could not delete bookmarks. Refresh and try again.',
  '前往分类管理解锁': 'Go to Category management to unlock',
  '加密书签解锁失败': 'Could not unlock encrypted bookmarks',
  '历史版本 恢复 备份 导入导出': 'history restore backup import export',
  '历史版本已恢复。': 'History version restored.',
  '历史版本恢复失败': 'Could not restore history version',
  '历史版本清理失败': 'Could not clean up history',
  '原位置：': 'Original location: ',
  '可在侧边栏收藏当前页，或从上方导入书签。': 'Save the current page from the sidebar, or import bookmarks above.',
  '同步基线重建失败': 'Could not rebuild sync baseline',
  '同步完成后不需要再去分类管理验证，服务器会自动解密并建立索引。': 'After syncing, you do not need to verify in Category management; the server decrypts and creates an index automatically.',
  '启用每日自动备份': 'Enable daily automatic backups',
  '回收站已清空。': 'Trash emptied.',
  '回收站读取失败': 'Could not load trash',
  '在 WOTTY BOOKMARK 侧边栏输入 API 地址和一次性设备码。': 'Enter the API address and one-time device code in the WOTTY BOOKMARK sidebar.',
  '在“侧边栏连接”页面填写浏览器名称并生成连接信息，将 API 地址和一次性设备码分别填入 WOTTY BOOKMARK 侧边栏。设备码 10 分钟内有效且只能使用一次，连接后不需要应用密码或登录密码。': 'On Sidebar connection, enter a browser name and generate connection information. Enter the API address and one-time device code in the WOTTY BOOKMARK sidebar. The code lasts 10 minutes, works once, and requires neither an app password nor sign-in password after connection.',
  '在浏览器插件市场搜索': 'Search the browser extension store for',
  '填写浏览器名称，生成一次性连接码并在侧边栏完成绑定。': 'Enter a browser name, create a one-time connection code, and finish pairing in the sidebar.',
  '备份下载失败': 'Could not download backup',
  '备份归档已开始下载。': 'Backup archive download started.',
  '备份执行失败': 'Backup failed',
  '备份服务暂时无法连接': 'Backup service is unavailable',
  '备份状态读取失败': 'Could not load backup status',
  '备份设置保存失败': 'Could not save backup settings',
  '备份设置已保存。': 'Backup settings saved.',
  '备份还原失败': 'Could not restore backup',
  '复制这一串，后面两处都填它': 'Copy this password and use it in both fields below',
  '如何恢复历史版本？': 'How do I restore a history version?',
  '如何连接侧边栏？': 'How do I connect the sidebar?',
  '安全 隐私 数据 保存 服务器': 'security privacy data storage server',
  '导入会替换当前服务器书签库。确定继续吗？': 'Importing replaces the current server bookmark library. Continue?',
  '导入导出状态读取失败': 'Could not load import/export status',
  '导入文件失败': 'Could not import file',
  '将右侧书签拖入左侧文件夹即可归类': 'Drag bookmarks on the right into folders on the left to organize them',
  '将选中的书签移动到文件夹': 'Move selected bookmarks to folder',
  '左侧书签拖入文件夹；右侧文件夹可互相嵌套，拖到“全部书签”可移回顶级': 'Drag bookmarks on the left into folders; folders on the right can nest. Drag to “All bookmarks” to return to the top level.',
  '已从回收站恢复到服务器书签库': 'Restored from trash to the server library',
  '已完成连接': 'Connected',
  '已永久删除回收站内容': 'Trash content permanently deleted',
  '已永久删除回收站记录。': 'Trash record permanently deleted.',
  '已登记设备': 'Registered devices',
  '常见主题': 'Popular topics',
  '常见错误状态是什么意思？': 'What do common error states mean?',
  '并安装，或点击下方直达链接。': 'and install it, or use the direct links below.',
  '开启加密，并再次填写同一串': 'Enable encryption and enter the same password again',
  '当前设备': 'Current device',
  '当前设备登记失败': 'Could not register current device',
  '我已推送，重新检查': 'I pushed changes; check again',
  '所选书签已经位于该文件夹中': 'Selected bookmarks are already in that folder',
  '打开书签': 'Open bookmark',
  '打开后台后，当前浏览器会自动登记为一个设备。': 'Opening the admin console automatically registers this browser as a device.',
  '拖动到其他文件夹可移动整棵分支': 'Drag to another folder to move this entire branch',
  '拖动到右侧文件夹': 'Drag to the folder on the right',
  '拖动到左侧文件夹': 'Drag to the folder on the left',
  '单击选择；Shift 选择连续区域；Ctrl 点击添加或取消选择；Ctrl + Shift 追加连续区域。拖动任意已选书签到右侧文件夹即可归档。': 'Click to select; Shift-click selects a range; Ctrl-click adds or removes an item; Ctrl + Shift-click adds a range. Drag any selected bookmark to a folder on the right to organize it.',
  '按服务器本地时间执行。服务重启后会继续运行。': 'Runs in the server local time and continues after a service restart.',
  '换一个关键词试试。': 'Try another keyword.',
  '换个关键词，或切换左侧文件夹。': 'Try another keyword or choose a folder on the left.',
  '换个搜索关键词，或先在右侧选择其他文件夹。': 'Try another search term or choose a different folder on the right.',
  '搜索书签、网址或文件夹': 'Search bookmarks, URLs, or folders',
  '搜索书签名称、网址或文件夹': 'Search bookmark names, URLs, or folders',
  '搜索服务器书签': 'Search server bookmarks',
  '搜索标题、网址或文件夹': 'Search titles, URLs, or folders',
  '搜索配置、加密、错误码…': 'Search setup, encryption, error codes…',
  '撤销中…': 'Revoking…',
  '撤销后，该设备关联的后台会话会立即失效，需要重新连接。': 'After revocation, the admin session linked to this device is invalidated immediately and must reconnect.',
  '撤销授权': 'Revoke access',
  '撤销这个侧边栏连接码？已连接的该浏览器会立即失去访问权限。': 'Revoke this sidebar connection code? The connected browser loses access immediately.',
  '支持 Chrome、Edge、Firefox 导出的 HTML，也支持 XBEL 文件；会导入到独立服务器书签库。': 'Supports bookmark HTML exported by Chrome, Edge, and Firefox, plus XBEL files. Imports go to the independent server library.',
  '放入此处': 'Drop here',
  '放大组织树': 'Zoom in organization tree',
  '文件名（Bookmarks file）': 'File name (Bookmarks file)',
  '文件夹及其全部内容已移动': 'Folder and all contents moved',
  '文件夹及其内容': 'Folder and contents',
  '文件夹已保存到服务器书签库': 'Folder saved to the server library',
  '文件夹已更新': 'Folder updated',
  '文件夹已移动到顶级目录': 'Folder moved to top level',
  '文件夹移动失败，请刷新后重试': 'Could not move folder. Refresh and try again.',
  '无法读取存储状态': 'Could not load storage status',
  '无法读取服务器书签库': 'Could not load server bookmark library',
  '无法连接服务，请确认 Rust API 正在运行。': 'Unable to connect. Confirm that the Rust API is running.',
  '导入完成，书签已显示在“分类管理”': 'Import complete. Bookmarks are now in “Category management”.',
  '正在检查自动备份状态和最近记录。': 'Checking automatic backup status and recent records.',
  '正在读取服务器中的文件夹和书签。': 'Loading folders and bookmarks from the server.',
  '右键空白处或点击上方按钮可新建文件夹；点击顶栏“新建”可添加书签。': 'Right-click empty space or use the button above to create a folder. Use New in the top bar to add a bookmark.',
  '正在读取书签索引…': 'Loading bookmark index…',
  '正在读取回收站…': 'Loading trash…',
  '正在读取备份设置…': 'Loading backup settings…',
  '正在读取存储状态': 'Loading storage status',
  '正在读取服务器书签库…': 'Loading server bookmark library…',
  '正在读取设备…': 'Loading devices…',
  '每个浏览器单独命名并绑定设备会话': 'Each browser is named and bound to its own device session',
  '没有找到可导入的 HTTP/HTTPS 书签，请确认这是浏览器导出的书签 HTML 文件。': 'No importable HTTP/HTTPS bookmarks found. Confirm that this is a browser-exported bookmark HTML file.',
  '浏览器': 'Browser',
  '浏览器侧边栏': 'Browser sidebar',
  '浏览器拒绝访问剪贴板，请手动选择文本复制': 'The browser denied clipboard access. Select and copy the text manually.',
  '清理旧历史版本？被清理的版本将无法再恢复。': 'Clean up old history versions? Removed versions cannot be restored.',
  '清空服务器书签库回收站？所有已删除内容都将永久删除，无法恢复。': 'Empty the server library trash? All deleted content will be permanently removed and cannot be restored.',
  '点击“立即备份”创建第一份服务器快照。': 'Click “Back up now” to create the first server snapshot.',
  '直接操作服务器书签，不读取浏览器原生书签': 'Operates server bookmarks directly without reading browser-native bookmarks',
  '确认移动': 'Confirm move',
  '移入回收站': 'Move to trash',
  '移动中…': 'Moving…',
  '移动为顶级文件夹': 'Move to top level',
  '移动到文件夹': 'Move to folder',
  '移除已保存口令': 'Remove saved password',
  '移除服务器口令': 'Remove server password',
  '等待同步': 'Waiting for sync',
  '组织文件夹': 'Organize folders',
  '缩小组织树': 'Zoom out organization tree',
  '网站图标': 'Website icon',
  '自动备份已关闭': 'Automatic backups are off',
  '自动备份已开启': 'Automatic backups are on',
  '设备列表读取失败': 'Could not load device list',
  '设备撤销失败': 'Could not revoke device',
  '设备码创建失败': 'Could not create device code',
  '访问地址': 'Access address',
  '请先填写浏览器名称': 'Enter a browser name first',
  '请更换搜索关键词。': 'Try a different search term.',
  '请求过于频繁，请稍后再试。': 'Too many requests. Please try again shortly.',
  '请稍候，正在从服务器获取真实数据。': 'Please wait while current data is fetched from the server.',
  '请稍后重试。': 'Please try again shortly.',
  '账号信息': 'Account information',
  '超出后自动删除最旧的备份目录和记录。': 'When exceeded, the oldest backup directory and record are removed automatically.',
  '远程撤销': 'Revoke remotely',
  '重新检查': 'Check again',
  '重置组织树视图': 'Reset organization tree view',
  '需要由浏览器重新建立同步身份': 'The browser must rebuild its sync identity',
  '验证中…': 'Verifying…',
  '验证并解锁': 'Verify and unlock',
  '，且只能使用一次。': ', and it can be used only once.',
  '，依次填入以下字段：': ', then fill the following fields:',
  '确认操作': 'Confirm action',
  '确定': 'Confirm',
  '取消': 'Cancel',
  '快速搜索书签': 'Quick bookmark search',
  '输入关键词搜索书签、域名或文件夹…': 'Search bookmarks, domains, or folders…',
  '最近书签': 'Recent bookmarks',
  '查看全部': 'View all',
  '文件夹分布': 'Folder breakdown',
  '在线设备': 'Devices',
  '已开启': 'Enabled',
  '未开启': 'Disabled',
  '当前已登记设备': 'Registered devices',
  '添加第一条书签': 'Add your first bookmark',
  '暂无书签': 'No bookmarks yet',
  '集中收藏与整理，在自己的服务器上安心保存与跨端同步。': 'Collect, organize, and sync your links safely across devices on your own server.',
  '整理分类': 'Organize categories',
  '快速新建书签': 'Quick add bookmark',
  '复制网址': 'Copy URL',
  '已复制网址': 'URL copied',
  '复制网址失败': 'Failed to copy URL',
  '目录筛选': 'Folders',
  '收藏夹栏直属': 'Bookmarks bar only',
  '收起目录栏': 'Collapse folders',
  '展开目录栏': 'Expand folders',
  '默认排序': 'Default order',
  '按标题 A-Z': 'Title A–Z',
  '按域名': 'Domain',
  '批量移动': 'Move selected',
  '批量删除': 'Delete selected',
  '批量移动书签': 'Move selected bookmarks',
  '新建书签': 'New bookmark',
  '新建文件夹': 'New folder',
  '书签列表': 'Bookmarks',
  '目录管理': 'Explorer',
  '双栏并排': 'Split view',
  '搜索已删除书签…': 'Search deleted bookmarks…',
  '显示已撤销设备': 'Show revoked devices',
  '隐藏已撤销设备': 'Hide revoked devices',
  '在线 / 活跃设备': 'Active devices',
  '拖拽文件到此处，或点击选择': 'Drop a file here, or click to browse',
  '快捷键说明': 'Keyboard shortcuts',
  '全局命令面板': 'Global command palette',
  '快速搜索书签、跳转页面或切换主题': 'Quickly search bookmarks, jump pages, or switch themes',
  '连续多选': 'Range multi-select',
  '按住 Shift 点击书签行可连续选择': 'Hold Shift and click bookmark rows to select a range',
  '返回顶部或取消': 'Close modal or cancel action',
  '关闭弹窗或退出当前选择': 'Dismiss dialogs, menus, or active selections',
  '加密解锁状态': 'Encryption unlock status',
  '已解锁': 'Unlocked',
  '未解锁': 'Locked',
  '无需解锁': 'Not encrypted',
  '点击查看该文件夹书签': 'Click to filter bookmarks in this folder',
  '查看书签': 'View bookmarks',
  '暂无文件夹': 'No folders yet',
  '清空筛选': 'Clear filter',
  '搜索目录': 'Search folders',
  '快捷新建': 'Quick create',
  '去整理': 'Organize',
  '系统保护': 'System protection',
  '同步与设备': 'Sync & devices',
})

Object.assign(englishInterfaceText, {
  '正在读取书签库…': 'Loading library…',
  '服务器目录管理': 'Library folders',
  '全部收藏夹': 'All folders',
  '返回上一级': 'Parent folder',
  '刷新文件夹': 'Refresh folders',
  '网格视图': 'Grid view',
  '列表视图': 'List view',
  '在此目录下新建文件夹': 'Create a folder here',
  '剪切': 'Cut',
  '粘贴': 'Paste',
  '已剪切：': 'Cut: ',
  '取消剪切': 'Cancel cut',
  '粘贴到此书签所在文件夹': 'Paste into this bookmark’s folder',
  '粘贴到此目录': 'Paste into this folder',
  '粘贴到当前目录': 'Paste into current folder',
  '删除选中书签': 'Delete selected bookmarks',
  '书签与文件夹操作': 'Bookmark and folder actions',
  'Ctrl / ⌘ 多选': 'Ctrl / ⌘ to select',
  '未选择项目': 'No items selected',
  '调整选中项目顺序': 'Reorder selected items',
  '上移选中项目': 'Move selected items up',
  '下移选中项目': 'Move selected items down',
  '勾选以多选并整组排序': 'Select multiple items to reorder together',
  'Ctrl / ⌘ 点击多选，Shift 点击连选': 'Ctrl / ⌘-click to toggle; Shift-click for a range',
  '合并选中项目并上移；按住连续上移': 'Group selected items and move up; hold to continue',
  '合并选中项目并下移；按住连续下移': 'Group selected items and move down; hold to continue',
  '单击选中并筛选书签；Ctrl / ⌘ 多选，Shift 连选，双击进入': 'Click to select and filter bookmarks; Ctrl / ⌘-click to toggle, Shift-click for a range, double-click to enter',
  'Ctrl / ⌘ 点击多选，Shift 点击连选；上移、下移可整组排序，双击文件夹可进入。': 'Ctrl / ⌘-click to toggle, Shift-click for a range; move selected items up or down together, double-click folders to enter.',
  '排序保存失败，请刷新后重试': 'Unable to save the order. Refresh and try again.',
  '空白处拖动框选，Ctrl / ⌘ 追加选择，Shift 点击连选': 'Drag on empty space to select; Ctrl / ⌘ to add, Shift-click for a range',
  '空白处拖动框选，Ctrl / ⌘ 追加选择': 'Drag on empty space to select; Ctrl / ⌘ to add',
  '空白处拖动框选，Ctrl / ⌘ 点击或框选追加，Shift 点击连选；Esc 取消框选。': 'Drag on empty space to select; Ctrl / ⌘-click or drag to add, Shift-click for a range; Esc cancels the box.',
  '已保存选中项目的顺序': 'Selected item order saved',
  '已撤回项目排序': 'Item reorder undone',
  '刷新书签库': 'Refresh library',
  '书签列表工具': 'Bookmark list tools',
  '刷新网站图标': 'Refresh website icons',
  '取消图标刷新': 'Cancel icon refresh',
  '已取消图标刷新，已完成的图标会保留。': 'Icon refresh cancelled. Completed updates are kept.',
  '网站图标刷新失败，请稍后重试。': 'Unable to refresh website icons. Try again later.',
  '获取网站图标': 'Get website icons',
  '获取图标': 'Get icons',
  '查看图标获取进度': 'View icon progress',
  '获取选中、当前列表或全部书签的网站图标': 'Get icons for selected bookmarks, this list, or the entire library',
  '按网站获取，自动用于后台和侧栏。同一网站只获取一次。': 'Get each website’s icon once and use it in the admin and sidebar.',
  '关闭图标获取面板': 'Close icon panel',
  '获取范围': 'Scope',
  '待获取': 'Pending',
  '获取中': 'Fetching',
  '已获取': 'Fetched',
  '获取失败': 'Failed',
  '需浏览器获取': 'Browser required',
  '开始获取': 'Start fetching',
  '重新获取': 'Fetch again',
  '取消获取': 'Cancel fetching',
  '后台运行': 'Run in background',
  '点击开始，获取所选范围的网站图标。': 'Start fetching icons for the selected scope.',
  '网站图标获取结果': 'Website icon results',
  '此范围没有可获取的网站图标。': 'There are no website icons to fetch in this scope.',
  '此范围没有可以获取图标的网站。': 'There are no eligible websites in this scope.',
  '内网站点由已连接此后台的书签插件获取，请确认浏览器能打开该网站。': 'Local sites use the extension connected to this admin. Make sure your browser can open the website.',
  '内网图标需安装或更新书签插件，并连接到当前后台后刷新网页': 'Install or update the bookmark extension, connect it to this admin, and reload this page.',
  '网站无法访问或未提供可用图标，原图已保留': 'The site is unavailable or has no usable icon. Your previous icon is kept.',
  '网站无法访问或未提供可用图标': 'The site is unavailable or has no usable icon.',
  '已取消获取，已完成的图标会保留。': 'Fetching cancelled. Completed icons are kept.',
  '图标获取失败，请重试。': 'Unable to get icons. Try again.',
  '请先将书签插件连接到此后台': 'Connect the bookmark extension to this admin first.',
  '插件连接的服务器与当前后台不一致': 'The extension is connected to a different server.',
  '插件与当前后台登录的账号不一致': 'The extension is signed in to a different account.',
  '插件或后台登录已过期，请重新连接': 'The extension or admin session expired. Reconnect and try again.',
  '图标已获取，但无法保存到后台，请检查连接': 'The icon was fetched but could not be saved. Check your connection.',
  '获取超时，请确认浏览器能打开该网站后重试': 'Fetching timed out. Check that your browser can open the site, then retry.',
  '收起全部文件夹': 'Collapse all folders',
  '搜索名称、网址或文件夹': 'Search names, URLs or folders',
  '书签显示顺序': 'Bookmark display order',
  '保存顺序': 'Saved order',
  '名称 A–Z': 'Name A–Z',
  '按网站': 'Website',
  '筛选文件夹': 'Filter folders',
  '全部文件夹': 'All folders',
  '选择当前结果中的全部书签': 'Select all current results',
  '全选当前结果': 'Select results',
  '包含子文件夹': 'Include subfolders',
  '清除筛选': 'Clear filters',
  '批量书签操作': 'Bookmark batch actions',
  '批量移动的目标文件夹': 'Destination folder for selected bookmarks',
  '选择目标文件夹': 'Choose destination',
  '无法读取书签库': 'Could not load library',
  '这个文件夹还没有书签': 'This folder has no bookmarks yet',
  '试试其他关键词，或查看全部书签。': 'Try another search or view all bookmarks.',
  '保存一个网址，或导入浏览器里的收藏。': 'Save a URL or import bookmarks from your browser.',
  '查看全部书签': 'View all bookmarks',
  '按书签库原有顺序显示': 'In saved library order',
  '仅调整显示，不改变保存顺序': 'Display order only; saved order is unchanged',
  '暂无文件夹，可从顶部新建文件夹。': 'No folders yet. Create one from the New button.',
  '已复制书签网址': 'Bookmark URL copied',
  '分类工作区': 'Organization workspace',
  '书签列表': 'Bookmark list',
  '文件夹浏览': 'Browse folders',
  '搜索分类书签': 'Search bookmarks to organize',
  '清除书签搜索': 'Clear bookmark search',
  '搜索当前目录': 'Search current folder',
  '清除目录搜索': 'Clear folder search',
  '换个搜索关键词，或先选择其他文件夹。': 'Try another search or choose a different folder.',
  '显示全部书签': 'Show all bookmarks',
  '请输入有效的 http:// 或 https:// 网页地址。': 'Enter a valid http:// or https:// address.',
  '删除书签': 'Delete bookmarks',
  '已撤回本次操作': 'Action undone',
  '请等待当前操作完成后重试': 'Wait for the current action to finish, then retry',
})
englishInterfacePatterns.unshift(
  [/^获取中 (\d+)\/(\d+)$/, 'Fetching $1/$2'],
  [/^正在获取 (\d+)\/(\d+) · 成功 (\d+) · 未获取 (\d+)$/, 'Fetching $1/$2 · $3 succeeded · $4 not fetched'],
  [/^已完成 (\d+) 个网站 · 成功 (\d+) · 未获取 (\d+)$/, '$1 websites completed · $2 succeeded · $3 not fetched'],
  [/^图标获取完成：成功 (\d+) 个，未获取 (\d+) 个。$/, 'Icons fetched: $1 succeeded, $2 not fetched.'],
  [/^重试未获取 (\d+)$/, 'Retry $1 not fetched'],
  [/^查看未获取 (\d+)$/, 'View $1 not fetched'],
  [/^(\d+) 个网站$/, '$1 websites'],
  [/^当前书签 · (\d+) 个书签$/, 'This bookmark · $1 bookmarks'],
  [/^选中书签 · (\d+) 个书签$/, 'Selected · $1 bookmarks'],
  [/^当前列表 · (\d+) 个书签$/, 'Current list · $1 bookmarks'],
  [/^全部书签 · (\d+) 个书签$/, 'Entire library · $1 bookmarks'],
  [/^刷新选中 (\d+) 个书签的网站图标$/, 'Refresh icons for $1 selected bookmarks'],
  [/^刷新当前列表 (\d+) 个书签的网站图标$/, 'Refresh icons for $1 bookmarks in this list'],
  [/^正在刷新网站图标：(\d+)\/(\d+)$/, 'Refreshing website icons: $1/$2'],
  [/^网站图标刷新完成：成功 (\d+) 个，失败 (\d+) 个。$/, 'Website icons refreshed: $1 succeeded, $2 failed.'],
  [/^删除书签 (.+)$/, 'Delete bookmark $1'],
  [/^共 (\d+) 个文件夹 · (\d+) 个书签$/, '$1 folders · $2 bookmarks'],
  [/^已剪切书签「(.+)」，可在目标文件夹粘贴$/, 'Cut “$1”. Paste into the destination folder.'],
  [/^确定将书签「(.+)」移入服务器书签库回收站吗？$/, 'Move bookmark “$1” to the library trash?'],
  [/^确定将选中的 (\d+) 个书签移入服务器书签库回收站吗？$/, 'Move $1 selected bookmarks to the library trash?'],
  [/^已将 (\d+) 个书签移入回收站，(\d+) 个删除失败；可撤回已删除项$/, 'Moved $1 bookmarks to trash; $2 failed. You can undo the deleted items.'],
  [/^已选择 (\d+) 个项目$/, '$1 items selected'],
  [/^选择文件夹 (.+)$/, 'Select folder $1'],
  [/^选择书签 (.+)$/, 'Select bookmark $1'],
  [/^(\d+) 条书签 · (\d+) 个文件夹$/, '$1 bookmarks · $2 folders'],
  [/^显示 (\d+) 条书签$/, 'Showing $1 bookmarks'],
  [/^已选 (\d+) 条$/, '$1 selected'],
  [/^复制网址 (.+)$/, 'Copy URL for $1'],
  [/^将选中的 (\d+) 条书签移入回收站？$/, 'Move $1 selected bookmarks to trash?'],
  [/^已将 (\d+) 条书签移入回收站$/, 'Moved $1 bookmarks to trash'],
  [/^已移动 (\d+) 条书签$/, 'Moved $1 bookmarks'],
  [/^已将 (\d+) 条书签移入回收站；(\d+) 条未完成，请重试。$/, 'Moved $1 bookmarks to trash; $2 failed. Please retry.'],
  [/^已移动 (\d+) 条书签；(\d+) 条未完成，请重试。$/, 'Moved $1 bookmarks; $2 failed. Please retry.'],
  [/^已撤回 (\d+) 条，(\d+) 条未完成，请在书签库中检查。$/, 'Undid $1 bookmarks; $2 failed. Check your library.'],
)

export function translateInterfaceText(value: string, locale: Locale): string {
  if (locale === 'zh-CN') return value
  const match = value.match(/^(\s*)([\s\S]*?)(\s*)$/)
  const leading = match?.[1] ?? ''
  const source = match?.[2] ?? value
  const trailing = match?.[3] ?? ''
  const exact = englishInterfaceText[source]
  if (exact) return `${leading}${exact}${trailing}`
  for (const [pattern, replacement] of englishInterfacePatterns) {
    if (pattern.test(source)) return `${leading}${source.replace(pattern, replacement)}${trailing}`
  }
  return value
}

const originalText = new WeakMap<Text, string>()
const originalAttributes = new WeakMap<Element, Map<string, string>>()
const localizableAttributes = ['aria-label', 'title', 'placeholder']
// Even unchanged DOM writes notify our observer, so both locales must skip them.

function skipsTextLocalization(element: Element | null): boolean {
  return Boolean(element?.closest('[data-i18n-skip], code, pre, textarea, input, .library-bookmark-copy, .library-folder-copy, .category-bookmark-info, .organization-folder-button > span'))
}

function skipsAttributeLocalization(element: Element): boolean {
  // Input values, bookmark titles, folder names, and URLs are user data.
  // Their labels/placeholders remain application UI and should still translate.
  return Boolean(element.closest('[data-i18n-skip], code, pre, .library-bookmark-copy, .library-folder-copy, .category-bookmark-info, .organization-folder-button > span'))
}

function localizeTextNode(node: Text, locale: Locale) {
  if (skipsTextLocalization(node.parentElement)) return
  const current = node.data
  const saved = originalText.get(node)
  const translatedSaved = saved ? translateInterfaceText(saved, 'en') : undefined
  if (locale === 'zh-CN') {
    if (saved && current === translatedSaved && current !== saved) node.data = saved
    return
  }
  const source = saved && current === translatedSaved ? saved : current
  originalText.set(node, source)
  const translated = translateInterfaceText(source, locale)
  if (translated !== current) node.data = translated
}

function localizeAttribute(element: Element, attribute: string, locale: Locale) {
  if (skipsAttributeLocalization(element)) return
  const current = element.getAttribute(attribute)
  if (current === null) return
  const values = originalAttributes.get(element) ?? new Map<string, string>()
  const saved = values.get(attribute)
  const translatedSaved = saved ? translateInterfaceText(saved, 'en') : undefined
  if (locale === 'zh-CN') {
    if (saved && current === translatedSaved && current !== saved) element.setAttribute(attribute, saved)
    return
  }
  const source = saved && current === translatedSaved ? saved : current
  values.set(attribute, source)
  originalAttributes.set(element, values)
  const translated = translateInterfaceText(source, locale)
  if (translated !== current) element.setAttribute(attribute, translated)
}

function applyInterfaceLocalization(root: Node, locale: Locale) {
  if (root.nodeType === Node.TEXT_NODE) { localizeTextNode(root as Text, locale); return }
  if (!(root instanceof Element)) return
  localizableAttributes.forEach(attribute => localizeAttribute(root, attribute, locale))
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    localizeTextNode(node as Text, locale)
    node = walker.nextNode()
  }
  root.querySelectorAll('[aria-label], [title], [placeholder]').forEach((element) => {
    localizableAttributes.forEach((attribute) => localizeAttribute(element, attribute, locale))
  })
}

/** Translate changed content without rescanning unrelated bookmark cards. */
function localizeInterfaceMutations(root: Element, records: MutationRecord[], locale: Locale) {
  const added = new Set(records.flatMap(record => record.type === 'childList' ? [...record.addedNodes] : []))
  const isInsideAddedNode = (node: Node) => {
    for (let parent = node.parentNode; parent && parent !== root; parent = parent.parentNode) {
      if (added.has(parent)) return true
    }
    return false
  }
  for (const node of added) {
    if (root.contains(node) && !isInsideAddedNode(node)) applyInterfaceLocalization(node, locale)
  }
  for (const record of records) {
    if (!root.contains(record.target) || added.has(record.target) || isInsideAddedNode(record.target)) continue
    if (record.type === 'characterData') localizeTextNode(record.target as Text, locale)
    else if (record.type === 'attributes' && record.attributeName) localizeAttribute(record.target as Element, record.attributeName, locale)
  }
}

/** Applies the selected interface language to every mounted admin page. */
export function GlobalUiLocalization({ children, locale }: { children: ReactNode; locale: Locale }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    applyInterfaceLocalization(element, locale)
    const options = { attributes: true, attributeFilter: localizableAttributes, characterData: true, childList: true, subtree: true }
    const observer = new MutationObserver(records => {
      // Our own translated writes are already localized; do not queue another scan.
      observer.disconnect()
      try { localizeInterfaceMutations(element, records, locale) }
      finally { observer.observe(element, options) }
    })
    observer.observe(element, options)
    return () => observer.disconnect()
  }, [locale])
  return createElement('div', { 'data-i18n-root': '', ref: root, style: { display: 'contents' } }, children)
}
