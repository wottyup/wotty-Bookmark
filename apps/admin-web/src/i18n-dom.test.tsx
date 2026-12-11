// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GlobalUiLocalization, type Locale } from './i18n'

const NativeMutationObserver = globalThis.MutationObserver

describe('live interface localization', () => {
  let container: HTMLDivElement
  let root: Root
  let observers: Array<MutationObserver & { deliver: MutationCallback }>

  beforeEach(() => {
    observers = []
    // Deliver real DOM mutation records synchronously with a bounded drain,
    // so an observer feedback loop fails the test instead of hanging the runner.
    vi.stubGlobal('MutationObserver', class extends NativeMutationObserver {
      readonly deliver: MutationCallback

      constructor(callback: MutationCallback) {
        super(() => undefined)
        this.deliver = callback
        observers.push(this)
      }
    })
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function flushLocalization() {
    for (let pass = 0; pass < 5; pass += 1) {
      const pending = observers.map((observer) => ({ observer, records: observer.takeRecords() }))
      if (pending.every(({ records }) => records.length === 0)) return
      for (const { observer, records } of pending) {
        if (records.length) observer.deliver(records, observer)
      }
    }
    throw new Error('Interface localization keeps mutating the DOM without settling')
  }

  function render(locale: Locale, dialogOpen = false) {
    act(() => root.render(
      <GlobalUiLocalization locale={locale}>
        <strong>WOTTY</strong>
        <button aria-label="BookmarkTool" title="BookmarkTool">BookmarkTool</button>
        <label title="搜索目录">搜索目录<input placeholder="搜索目录" /></label>
        <span data-i18n-skip title="搜索目录">搜索目录</span>
        {dialogOpen && <section role="dialog"><h2>搜索目录</h2><kbd>Esc</kbd><button aria-label="关闭">关闭</button></section>}
      </GlobalUiLocalization>,
    ))
    flushLocalization()
  }

  it('settles after opening dynamic content following an English-to-Chinese switch', () => {
    render('en')
    render('zh-CN')
    render('zh-CN', true)

    expect(container.querySelector('[role="dialog"] h2')?.textContent).toBe('搜索目录')
    expect(container.querySelector('strong')?.textContent).toBe('WOTTY')
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('BookmarkTool')
  })

  it('restores translated text and attributes without rewriting unchanged content', () => {
    render('en')
    expect(container.querySelector('label')?.getAttribute('title')).toBe('Search folders')
    expect(container.querySelector('input')?.placeholder).toBe('Search folders')
    expect(container.querySelector('[data-i18n-skip]')?.textContent).toBe('搜索目录')

    render('zh-CN')
    expect(container.querySelector('label')?.getAttribute('title')).toBe('搜索目录')
    expect(container.querySelector('input')?.placeholder).toBe('搜索目录')

    container.querySelector('button')!.setAttribute('title', 'BookmarkTool connection')
    flushLocalization()
    expect(container.querySelector('button')?.title).toBe('BookmarkTool connection')
    expect(observers.every((observer) => observer.takeRecords().length === 0)).toBe(true)
  })

  it('continues translating newly mounted content after repeated language changes', () => {
    render('en')
    render('zh-CN')
    render('en', true)
    expect(container.querySelector('[role="dialog"] h2')?.textContent).toBe('Search folders')
    expect(container.querySelector('[role="dialog"] button')?.getAttribute('aria-label')).toBe('Close')

    render('zh-CN', true)
    expect(container.querySelector('[role="dialog"] h2')?.textContent).toBe('搜索目录')
    expect(container.querySelector('[role="dialog"] button')?.getAttribute('aria-label')).toBe('关闭')
  })

  it('localizes changed text and attributes without revisiting unrelated content', () => {
    render('en')
    const label = container.querySelector('label')!
    const readUnchangedAttribute = vi.spyOn(label, 'getAttribute')
    const button = container.querySelector('button')!
    button.firstChild!.textContent = '关闭'
    button.setAttribute('title', '搜索目录')
    flushLocalization()
    expect(button.textContent).toBe('Close')
    expect(button.title).toBe('Search folders')
    expect(readUnchangedAttribute).not.toHaveBeenCalled()
  })

  it('translates new subtrees including their root attributes and keeps user data intact', () => {
    render('en')
    const section = document.createElement('section')
    section.title = '搜索目录'
    section.innerHTML = '<button aria-label="关闭">关闭</button><span data-i18n-skip title="搜索目录">搜索目录</span>'
    container.querySelector('[data-i18n-root]')!.append(section)
    flushLocalization()
    expect(section.title).toBe('Search folders')
    expect(section.querySelector('button')?.textContent).toBe('Close')
    expect(section.querySelector('button')?.getAttribute('aria-label')).toBe('Close')
    expect(section.querySelector('span')?.textContent).toBe('搜索目录')
    expect(section.querySelector('span')?.title).toBe('搜索目录')
    expect(observers.every(observer => observer.takeRecords().length === 0)).toBe(true)
  })

  it('skips content removed before mutation delivery', () => {
    render('en')
    const section = document.createElement('section')
    section.textContent = '搜索目录'
    container.querySelector('[data-i18n-root]')!.append(section)
    section.remove()
    flushLocalization()
    expect(section.textContent).toBe('搜索目录')
  })
})
