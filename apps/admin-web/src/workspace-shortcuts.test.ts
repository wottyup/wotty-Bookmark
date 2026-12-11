import { describe, expect, it } from 'vitest'
import { shortcutAction } from './workspace-shortcuts'

const key = (value: string, extra = {}) => ({ key: value, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, ...extra })

describe('workspace shortcuts', () => {
  it('supports command search on both platforms and ordinary shortcuts outside inputs', () => {
    expect(shortcutAction(key('k', { ctrlKey: true }), true, false)).toBe('search')
    expect(shortcutAction(key('K', { metaKey: true }), false, false)).toBe('search')
    expect(shortcutAction(key('/'), false, false)).toBe('search')
    expect(shortcutAction(key('n'), false, false)).toBe('create')
    expect(shortcutAction(key('?', { shiftKey: true }), false, false)).toBe('help')
  })

  it('does not interrupt typing, composition, dialogs or browser shortcuts', () => {
    expect(shortcutAction(key('n'), true, false)).toBeNull()
    expect(shortcutAction(key('k', { ctrlKey: true }), false, true)).toBeNull()
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { repeat: true }]) {
      expect(shortcutAction(key('n', modifiers), false, false)).toBeNull()
    }
    expect(shortcutAction(key('k', { ctrlKey: true, shiftKey: true }), false, false)).toBeNull()
  })
})
