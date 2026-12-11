export const ADMIN_SECTIONS = ['overview', 'categories', 'connections', 'data', 'settings', 'help'] as const
export type AdminSection = typeof ADMIN_SECTIONS[number]
export type AdminPanel = 'trash' | 'devices' | 'transfer' | 'backup' | 'account' | 'preferences' | 'about'
export type AdminLocation = { section: AdminSection; panel: AdminPanel | null; folderId: string | null }

const paths: Record<AdminSection, string> = {
  overview: '/overview', categories: '/categories', connections: '/connections', data: '/data', settings: '/settings', help: '/help',
}
const panels: Record<AdminSection, readonly AdminPanel[]> = {
  overview: [], categories: ['trash'], connections: ['devices'], data: ['transfer', 'backup'], settings: ['account', 'preferences'], help: ['about'],
}
const aliases: Record<string, { section: AdminSection; panel?: AdminPanel }> = {
  library: { section: 'categories' },
  'bookmark-organizer': { section: 'categories' },
  trash: { section: 'categories', panel: 'trash' },
  'app-passwords': { section: 'connections' },
  'sidebar-connection': { section: 'connections' },
  devices: { section: 'connections', panel: 'devices' },
  floccus: { section: 'connections' },
  storage: { section: 'data', panel: 'transfer' },
  'import-export': { section: 'data', panel: 'transfer' },
  backup: { section: 'data', panel: 'backup' },
  account: { section: 'settings', panel: 'account' },
  preferences: { section: 'settings', panel: 'preferences' },
  security: { section: 'settings', panel: 'account' },
  about: { section: 'help', panel: 'about' },
}

export function resolveAdminDestination(id: string, options: { folderId?: string | null; panel?: AdminPanel | null } = {}): AdminLocation | null {
  const target: { section: AdminSection; panel?: AdminPanel } | null = ADMIN_SECTIONS.includes(id as AdminSection) ? { section: id as AdminSection } : Object.hasOwn(aliases, id) ? aliases[id] : null
  if (!target) return null
  const requestedPanel = options.panel === undefined ? target.panel ?? null : options.panel
  const panel = requestedPanel && panels[target.section].includes(requestedPanel) ? requestedPanel : null
  return { section: target.section, panel, folderId: target.section === 'categories' && !panel ? options.folderId || null : null }
}

export function adminLocationFromUrl(pathname: string, search = ''): AdminLocation | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  const canonical = Object.entries(paths).find(([, value]) => value === path)?.[0]
  const target = resolveAdminDestination(canonical ?? path.slice(1))
  if (!target) return null
  const params = new URLSearchParams(search)
  const requestedPanel = params.get('panel') as AdminPanel | null
  return resolveAdminDestination(target.section, {
    panel: requestedPanel && panels[target.section].includes(requestedPanel) ? requestedPanel : target.panel,
    folderId: params.get('folder'),
  })
}

export function adminLocationPath(location: AdminLocation): string {
  const params = new URLSearchParams()
  if (location.panel && panels[location.section].includes(location.panel)) params.set('panel', location.panel)
  if (location.section === 'categories' && !location.panel && location.folderId) params.set('folder', location.folderId)
  const search = params.toString()
  return paths[location.section] + (search ? `?${search}` : '')
}

export function normalizeAdminSection(id: string): string {
  return resolveAdminDestination(id)?.section ?? id
}
