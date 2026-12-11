import { describe, expect, it } from 'vitest'
import { ACTIVE_SECTION_STORAGE_KEY, confirmDangerousAction, defaultPreferences, loadActiveSection, loadPreferences, loadSidebarCollapsed, PREFERENCES_STORAGE_KEY, saveActiveSection, savePreferences, saveSidebarCollapsed, shouldConfirmDangerousActions, SIDEBAR_COLLAPSED_STORAGE_KEY } from './preferences'
import { ADMIN_SECTIONS } from './admin-navigation'

function storage(initial?: string) {
  const values = new Map<string, string>(initial ? [[PREFERENCES_STORAGE_KEY, initial]] : [])
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } as unknown as Storage
}

describe('admin preferences', () => {
  it('loads defaults when storage is missing or malformed', () => {
    expect(loadPreferences(storage())).toEqual(defaultPreferences)
    expect(loadPreferences(storage('{broken'))).toEqual(defaultPreferences)
    expect(loadPreferences(storage(JSON.stringify({ version: 2 })))).toEqual(defaultPreferences)
  })

  it('normalizes known values and persists a versioned payload', () => {
    const target = storage(JSON.stringify({ version: 1, language: 'en', density: 'wrong', reduceMotion: true }))
    const preferences = loadPreferences(target)
    expect(preferences).toEqual({ ...defaultPreferences, language: 'en', reduceMotion: true })

    savePreferences({ ...preferences, language: 'zh-CN', density: 'compact' }, target)
    expect(loadPreferences(target).density).toBe('compact')
    expect(loadPreferences(target).language).toBe('zh-CN')
  })

  it('falls back to Simplified Chinese for unknown language values and old preferences', () => {
    expect(loadPreferences(storage(JSON.stringify({ version: 1, language: 'fr' }))).language).toBe('zh-CN')
    expect(loadPreferences(storage(JSON.stringify({ version: 1, density: 'compact' }))).language).toBe('zh-CN')
  })

  it('falls back when a removed section is stored as the default', () => {
    const target = storage(JSON.stringify({ version: 1, defaultSection: 'audit-log' }))
    expect(loadPreferences(target).defaultSection).toBe('overview')
  })

  it('migrates the removed library default and last active page to categories', () => {
    const target = storage(JSON.stringify({ version: 1, defaultSection: 'library' }))
    const sections = ['overview', 'categories', 'backup']
    expect(loadPreferences(target).defaultSection).toBe('categories')
    expect(loadActiveSection(sections, 'library', target)).toBe('categories')
    expect(loadActiveSection(sections, 'library', null)).toBe('categories')

    target.setItem(ACTIVE_SECTION_STORAGE_KEY, 'library')
    expect(loadActiveSection(sections, 'overview', target)).toBe('categories')
    expect(loadActiveSection(['overview'], 'overview', target)).toBe('overview')
  })

  it('persists the last valid active section independently from the default preference', () => {
    const target = storage()
    const sections = ['overview', 'categories', 'backup']
    expect(loadActiveSection(sections, 'overview', target)).toBe('overview')

    saveActiveSection('backup', sections, target)
    expect(target.getItem(ACTIVE_SECTION_STORAGE_KEY)).toBe('backup')
    expect(loadActiveSection(sections, 'overview', target)).toBe('backup')
    expect(loadActiveSection(['overview', 'categories'], 'overview', target)).toBe('overview')

    saveActiveSection('removed-page', sections, target)
    expect(loadActiveSection(sections, 'overview', target)).toBe('backup')
    expect(loadActiveSection(sections, 'removed-page', target)).toBe('backup')
    expect(loadActiveSection(['backup'], 'removed-page', target)).toBe('backup')
  })

  it.each([
    ['storage', 'data'], ['backup', 'data'], ['import-export', 'data'],
    ['app-passwords', 'connections'], ['devices', 'connections'], ['floccus', 'connections'],
    ['account', 'settings'], ['preferences', 'settings'], ['about', 'help'], ['trash', 'categories'],
  ])('migrates saved %s pages to the %s workspace', (oldSection, workspace) => {
    const target = storage(JSON.stringify({ version: 1, defaultSection: oldSection }))
    expect(loadPreferences(target).defaultSection).toBe(workspace)
    expect(loadActiveSection(ADMIN_SECTIONS, oldSection, null)).toBe(workspace)
    target.setItem(ACTIVE_SECTION_STORAGE_KEY, oldSection)
    expect(loadActiveSection(ADMIN_SECTIONS, 'overview', target)).toBe(workspace)
  })

  it('uses the dangerous-action preference when deciding whether confirmation is needed', () => {
    const target = storage(JSON.stringify({ version: 1, confirmDangerousActions: false }))
    expect(shouldConfirmDangerousActions(target)).toBe(false)
    expect(confirmDangerousAction('should not open', target)).toBe(true)

    const confirming = storage(JSON.stringify({ version: 1, confirmDangerousActions: true }))
    expect(shouldConfirmDangerousActions(confirming)).toBe(true)
  })

  it('persists desktop sidebar collapsed state', () => {
    const target = storage()
    expect(loadSidebarCollapsed(target)).toBe(false)
    saveSidebarCollapsed(true, target)
    expect(target.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('1')
    expect(loadSidebarCollapsed(target)).toBe(true)
    saveSidebarCollapsed(false, target)
    expect(loadSidebarCollapsed(target)).toBe(false)
  })
})
