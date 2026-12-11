import { describe, expect, it } from 'vitest'
import { ADMIN_SECTIONS, adminLocationFromUrl, adminLocationPath, normalizeAdminSection, resolveAdminDestination } from './admin-navigation'

describe('consolidated admin navigation', () => {
  it.each([
    ['/library', 'categories', null], ['/trash', 'categories', 'trash'],
    ['/sidebar-connection', 'connections', null], ['/app-passwords', 'connections', null], ['/devices', 'connections', 'devices'], ['/floccus', 'connections', null],
    ['/storage', 'data', 'transfer'], ['/import-export', 'data', 'transfer'], ['/backup', 'data', 'backup'],
    ['/account', 'settings', 'account'], ['/preferences', 'settings', 'preferences'], ['/security', 'settings', 'account'], ['/about', 'help', 'about'],
  ])('opens the matching section and tool for legacy path %s', (path, section, panel) => {
    expect(adminLocationFromUrl(path + '/')).toEqual({ section, panel, folderId: null })
  })

  it('round-trips a mixed-character folder id without carrying it into other tools', () => {
    const location = resolveAdminDestination('categories', { folderId: '项目 / a&b?c=1' })!
    const url = new URL(adminLocationPath(location), 'https://example.test')
    expect(adminLocationFromUrl(url.pathname, url.search)).toEqual(location)
    expect(adminLocationFromUrl('/categories', '?panel=trash&folder=hidden')?.folderId).toBeNull()
    expect(adminLocationFromUrl('/devices', '?folder=hidden')?.folderId).toBeNull()
  })

  it('preserves valid panel links and rejects panels from another workspace', () => {
    expect(adminLocationFromUrl('/data', '?panel=backup')).toEqual(resolveAdminDestination('backup'))
    expect(adminLocationFromUrl('/connections', '?panel=devices')).toEqual(resolveAdminDestination('devices'))
    expect(adminLocationFromUrl('/settings', '?panel=trash')?.panel).toBeNull()
    expect(adminLocationFromUrl('/connections', '?panel=floccus')).toEqual(resolveAdminDestination('connections'))
    expect(adminLocationFromUrl('/backup', '?panel=invalid')?.panel).toBe('backup')
  })

  it('resolves old internal actions and saved page names without accepting unknown destinations', () => {
    expect(normalizeAdminSection('import-export')).toBe('data')
    expect(normalizeAdminSection('preferences')).toBe('settings')
    expect(resolveAdminDestination('not-a-page')).toBeNull()
    expect(resolveAdminDestination('constructor')).toBeNull()
    expect(adminLocationFromUrl('/')).toBeNull()
    for (const section of ADMIN_SECTIONS) {
      const location = resolveAdminDestination(section)!
      expect(adminLocationFromUrl(adminLocationPath(location))).toEqual(location)
    }
  })
})
