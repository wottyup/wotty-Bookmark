// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { CategoryManagementPage } from './CategoryManagementPage'
import { confirmAdminAction, notifyAdminError, showAdminToast } from './admin-prompts'

vi.mock('./api', async (original) => ({
  ...await original<typeof api>(),
  getLibrary: vi.fn(),
  moveLibraryNode: vi.fn(),
  deleteLibraryNode: vi.fn(),
  restoreLibraryNode: vi.fn(),
  resolveLibraryFavicons: vi.fn(),
}))
vi.mock('./admin-prompts', () => ({
  AdminToast: ({ children }: { children: ReactNode }) => <div role="status">{children}</div>,
  confirmAdminAction: vi.fn(), dismissAdminToast: vi.fn(), notifyAdminError: vi.fn(), showAdminToast: vi.fn(),
}))

describe('category bookmark management', () => {
  let host: HTMLDivElement, root: Root, library: api.LibraryTree

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    library = {
      folders: [{ id: 'bar', title: '收藏夹栏', systemRoot: 'bookmark_bar', bookmarkCount: 3, children: [
        { id: 'destination', title: '目标文件夹', position: 3, bookmarkCount: 0, children: [] },
      ] }],
      bookmarks: ['a', 'b', 'c'].map((id, position) => ({ id, title: `书签 ${id}`, url: `https://${id}.example.test`, parentId: 'bar', folderPath: '收藏夹栏', position })),
    }
    vi.mocked(api.getLibrary).mockImplementation(async () => structuredClone(library))
    vi.mocked(api.resolveLibraryFavicons).mockReset().mockResolvedValue({})
    vi.mocked(api.moveLibraryNode).mockImplementation(async (_token, id, parentId) => {
      const bookmark = library.bookmarks.find(item => item.id === id)!
      bookmark.parentId = parentId
      bookmark.folderPath = parentId === 'bar' ? '收藏夹栏' : '收藏夹栏 / 目标文件夹'
      return { moved: true }
    })
    const trash = new Map<string, api.LibraryBookmark>()
    vi.mocked(confirmAdminAction).mockResolvedValue(true)
    vi.mocked(api.deleteLibraryNode).mockImplementation(async (_token, id) => {
      trash.set(id, library.bookmarks.find(item => item.id === id)!)
      library.bookmarks = library.bookmarks.filter(item => item.id !== id)
      return { deleted: true }
    })
    vi.mocked(api.restoreLibraryNode).mockImplementation(async (_token, id) => {
      library.bookmarks.push(trash.get(id)!)
      return { restored: true }
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  async function mount(view: 'grid' | 'list', folder = 'bar') {
    localStorage.setItem('bookmark-vault.category-view.v1', view)
    await act(async () => root.render(<CategoryManagementPage token="test-token" requestedFolderId={folder} />))
  }
  const item = (id: string) => host.querySelector<HTMLElement>(`[data-explorer-id="${id}"]`)!
  function click(target: HTMLElement, modifiers: MouseEventInit = {}) {
    act(() => target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...modifiers })))
  }
  async function dragTo(source: HTMLElement, destination: HTMLElement) {
    // jsdom has no layout; drop in the folder centre, away from reorder edges.
    destination.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
    const dataTransfer = { setData: vi.fn(), effectAllowed: 'none', dropEffect: 'none' }
    for (const [target, type] of [[source, 'dragstart'], [destination, 'dragover'], [destination, 'drop'], [source, 'dragend']] as const) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 50 })
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
      await act(async () => { target.dispatchEvent(event) })
    }
  }
  function expectMoves(ids: string[], destination = 'destination') {
    expect(vi.mocked(api.moveLibraryNode).mock.calls).toEqual(ids.map(id => ['test-token', id, destination]))
    expect(library.bookmarks.filter(item => item.parentId === destination).map(item => item.id)).toEqual(ids)
  }
  function openMenu(target: HTMLElement) {
    act(() => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })))
  }
  function menuAction(label: string) {
    return [...host.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].find(button => button.textContent === label)!
  }
  async function activate(target: HTMLElement) {
    await act(async () => { target.click() })
  }

  it.each(['left', 'right'])('refreshes only the context bookmark from the %s pane', async pane => {
    await mount('grid')
    click(item('b'), { ctrlKey: true })
    openMenu(pane === 'right' ? item('a') : host.querySelector('[data-bookmark-id="a"]')!)
    await activate(menuAction('获取网站图标'))
    expect(api.resolveLibraryFavicons).toHaveBeenCalledExactlyOnceWith('test-token', ['https://a.example.test'], expect.objectContaining({ forceRefresh: true, signal: expect.any(AbortSignal) }))
    expect(host.querySelector('[role="menu"]')).toBeNull()
    expect(showAdminToast).toHaveBeenCalledWith('图标获取完成：成功 0 个，未获取 1 个。', expect.objectContaining({ tone: 'warning' }))
  })

  const dialogAction = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.icon-fetch-dialog button')].find(button => button.textContent === label)!

  it('gets icons for the selected bookmarks or current list through the visible entry', async () => {
    await mount('grid')
    await activate(host.querySelector('.category-refresh-icons')!)
    await activate(dialogAction('开始获取'))
    expect(vi.mocked(api.resolveLibraryFavicons).mock.calls[0][1]).toEqual(library.bookmarks.map(bookmark => bookmark.url))
    await activate(dialogAction('关闭'))
    click(item('b'), { ctrlKey: true })
    click(item('c'), { ctrlKey: true })
    await activate(host.querySelector('.category-refresh-icons')!)
    expect(document.querySelector('#icon-fetch-scope')).toHaveProperty('value', 'selected')
    await activate(dialogAction('开始获取'))
    expect(vi.mocked(api.resolveLibraryFavicons).mock.calls[1][1]).toEqual(['https://b.example.test', 'https://c.example.test'])
  })

  it('keeps expand and collapse in one toolbar control so icon refresh leaves search usable', async () => {
    await mount('grid')
    expect(host.querySelectorAll('.category-bookmarks-tools button')).toHaveLength(2)
    await activate(host.querySelector('[aria-label="收起全部文件夹"]')!)
    expect(host.querySelector('[data-bookmark-id="a"]')).toBeNull()
    await activate(host.querySelector('[aria-label="展开全部"]')!)
    expect(host.querySelector('[data-bookmark-id="a"]')).not.toBeNull()
  })

  it('can acquire the whole library from an empty current folder', async () => {
    await mount('grid', 'destination')
    const entry = host.querySelector<HTMLButtonElement>('.category-refresh-icons')!
    expect(entry.disabled).toBe(false)
    expect(entry.textContent).toBe('获取图标')
    await activate(entry)
    expect(document.querySelector('#icon-fetch-scope')).toHaveProperty('value', 'all')
    await activate(dialogAction('开始获取'))
    expect(vi.mocked(api.resolveLibraryFavicons).mock.calls[0][1]).toEqual(library.bookmarks.map(bookmark => bookmark.url))
  })

  it('shows per-site results and only retries the sites that were not acquired', async () => {
    const source = 'data:image/png;base64,first'
    vi.mocked(api.resolveLibraryFavicons).mockResolvedValueOnce({ 'https://a.example.test': source })
    await mount('grid')
    await activate(host.querySelector('.category-refresh-icons')!)
    await activate(dialogAction('开始获取'))
    expect(document.querySelector('[data-origin="https://a.example.test"]')?.getAttribute('data-state')).toBe('success')
    expect(document.querySelector('[data-origin="https://b.example.test"]')?.getAttribute('data-state')).toBe('failed')
    vi.mocked(api.resolveLibraryFavicons).mockResolvedValueOnce({ 'https://b.example.test': source, 'https://c.example.test': source })
    await activate(dialogAction('重试未获取 2'))
    expect(vi.mocked(api.resolveLibraryFavicons).mock.calls[1][1]).toEqual(['https://b.example.test', 'https://c.example.test'])
    expect(document.querySelectorAll('.icon-fetch-result[data-state="success"]')).toHaveLength(2)
  })

  it('allows selection while refreshing and cancels without starting duplicate work', async () => {
    vi.mocked(api.resolveLibraryFavicons).mockImplementation((_token, _urls, options) => new Promise((_resolve, reject) => options!.signal!.addEventListener('abort', () => reject(options!.signal!.reason))))
    await mount('grid')
    await activate(host.querySelector('.category-refresh-icons')!)
    await activate(dialogAction('开始获取'))
    expect(document.querySelector('.icon-fetch-summary')?.textContent).toContain('正在获取 0/3')
    await activate(dialogAction('后台运行'))
    click(item('b'), { ctrlKey: true })
    expect(item('b').querySelector('input')).toHaveProperty('checked', true)
    openMenu(item('a'))
    expect(menuAction('获取网站图标')).toHaveProperty('disabled', true)
    await activate(host.querySelector('.category-refresh-icons')!)
    await activate(dialogAction('取消获取'))
    expect(api.resolveLibraryFavicons).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.resolveLibraryFavicons).mock.calls[0][2]!.signal!.aborted).toBe(true)
    expect(document.querySelector('.icon-fetch-summary')?.textContent).toContain('已取消获取')
  })

  it('aborts icon requests when leaving the page without showing a completion toast', async () => {
    vi.mocked(api.resolveLibraryFavicons).mockImplementation((_token, _urls, options) => new Promise((_resolve, reject) => options!.signal!.addEventListener('abort', () => reject(options!.signal!.reason))))
    await mount('list')
    await activate(host.querySelector('.category-refresh-icons')!)
    await activate(dialogAction('开始获取'))
    await act(async () => root.render(null))
    expect(vi.mocked(api.resolveLibraryFavicons).mock.calls[0][2]!.signal!.aborted).toBe(true)
    expect(showAdminToast).not.toHaveBeenCalled()
  })

  describe.each(['grid', 'list'] as const)('%s view', view => {
    it('replaces the right pane selection on ordinary clicks across bookmarks and folders', async () => {
      await mount(view)
      const selected = () => [...host.querySelectorAll<HTMLElement>('[data-explorer-id].selected')].map(element => element.dataset.explorerId)
      click(item('a'))
      expect(selected()).toEqual(['a'])
      click(item('b'))
      expect(selected()).toEqual(['b'])
      click(item('destination'))
      expect(selected()).toEqual(['destination'])
      click(item('c'))
      click(item('c'))
      expect(selected()).toEqual(['c'])
      click(item('a'), { ctrlKey: true })
      expect(selected()).toEqual(['a', 'c'])
      click(item('a'))
      expect(selected()).toEqual(['a'])
    })

    it('keeps checkboxes additive for mixed folders and bookmarks', async () => {
      await mount(view)
      for (const id of ['destination', 'a', 'b']) click(item(id).querySelector('input')!)
      expect(host.querySelectorAll('[data-explorer-id].selected')).toHaveLength(3)
      click(item('a').querySelector('input')!)
      expect(item('a').querySelector('input')).toHaveProperty('checked', false)
      expect(item('b').querySelector('input')).toHaveProperty('checked', true)
      expect(item('destination').querySelector('input')).toHaveProperty('checked', true)
    })

    it('deletes a bookmark inside a folder without deleting other selected bookmarks, and can undo it', async () => {
      library.bookmarks.forEach(bookmark => { bookmark.parentId = 'destination' })
      await mount(view, 'destination')
      click(item('b'), { ctrlKey: true })
      await activate(item('a').querySelector('[aria-label="删除书签 书签 a"]')!)
      expect(api.deleteLibraryNode).toHaveBeenCalledExactlyOnceWith('test-token', 'a')
      expect(item('a')).toBeNull()
      expect(host.querySelector('[data-bookmark-id="a"]')).toBeNull()
      expect(item('b').querySelector('input')).toHaveProperty('checked', true)
      const undo = vi.mocked(showAdminToast).mock.calls.at(-1)![1]!.onUndo!
      await act(async () => { await undo() })
      expect(api.restoreLibraryNode).toHaveBeenCalledWith('test-token', 'a')
      expect(item('a')).not.toBeNull()
    })

    it('uses the bookmark context menu instead of the empty directory menu', async () => {
      await mount(view)
      openMenu(item('a'))
      expect(menuAction('剪切')).toBe(document.activeElement)
      expect(menuAction('粘贴')).toHaveProperty('disabled', true)
      expect(menuAction('新建文件夹')).toBeUndefined()
      await activate(menuAction('删除'))
      expect(api.deleteLibraryNode).toHaveBeenCalledExactlyOnceWith('test-token', 'a')
      expect(host.querySelector('[role="menu"]')).toBeNull()
    })

    it('deletes selected bookmarks from the right toolbar and retains failed items for retry', async () => {
      await mount(view)
      click(item('a'), { ctrlKey: true })
      click(item('b'), { ctrlKey: true })
      vi.mocked(api.deleteLibraryNode).mockRejectedValueOnce(new Error('temporary failure'))
      await activate(host.querySelector('[aria-label="删除选中书签"]')!)
      expect(item('a').querySelector('input')).toHaveProperty('checked', true)
      expect(item('b')).toBeNull()
      expect(item('c')).not.toBeNull()
      expect(showAdminToast).toHaveBeenCalledWith(expect.stringContaining('1 个删除失败'), expect.objectContaining({ tone: 'warning' }))
    })

    it('restores the parent scroll position after visiting an empty child folder', async () => {
      await mount(view)
      const content = host.querySelector<HTMLElement>('.explorer-content-container')!
      content.scrollTop = 720
      act(() => content.dispatchEvent(new Event('scroll')))
      await act(async () => { item('destination').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
      expect(content.scrollTop).toBe(0)
      await activate(host.querySelector('[aria-label="返回上一级"]')!)
      expect(content.scrollTop).toBe(720)
      click(item('a'), { ctrlKey: true })
      await activate(host.querySelector('[aria-label="刷新文件夹"]')!)
      expect(content.scrollTop).toBe(720)
    })

    it.each(['ctrl', 'checkbox'] as const)('moves every selected bookmark into the folder after %s selection', async selection => {
      await mount(view)
      for (const id of ['a', 'b']) {
        if (selection === 'checkbox') click(item(id).querySelector('input')!)
        else click(item(id), { ctrlKey: true })
      }
      expect(host.querySelectorAll('[data-explorer-id].selected')).toHaveLength(2)
      await dragTo(item('b'), item('destination'))
      expectMoves(['a', 'b'])
      expect(item('a')).toBeNull()
      expect(item('b')).toBeNull()
      expect(item('c')).not.toBeNull()
      expect(host.textContent).toContain('已将 2 个书签归入目标文件夹')
      await act(async () => { item('destination').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
      expect(item('a')).not.toBeNull()
      expect(item('b')).not.toBeNull()
      expect(item('c')).toBeNull()
    })

    it('moves only the grabbed bookmark when it is outside the current selection', async () => {
      await mount(view)
      click(item('a'), { ctrlKey: true })
      click(item('b'), { ctrlKey: true })
      await dragTo(item('c'), item('destination'))
      expectMoves(['c'])
    })

    it('does not include the left pane selection when dragging from the right pane', async () => {
      await mount(view)
      for (const id of ['a', 'b']) click(host.querySelector<HTMLInputElement>(`[data-bookmark-id="${id}"] input`)!)
      expect(host.querySelectorAll('.category-bookmark-row.selected')).toHaveLength(2)
      expect(host.querySelectorAll('[data-explorer-id].selected')).toHaveLength(0)
      await dragTo(item('b'), item('destination'))
      expectMoves(['b'])
    })

    it('moves the selection to an ancestor folder through the breadcrumb', async () => {
      library.bookmarks.forEach(bookmark => { bookmark.parentId = 'destination' })
      await mount(view, 'destination')
      click(item('a'), { ctrlKey: true })
      click(item('b'), { ctrlKey: true })
      const ancestor = host.querySelector<HTMLElement>('.explorer-breadcrumb-segment .explorer-breadcrumb-btn')!
      await dragTo(item('a'), ancestor)
      expectMoves(['a', 'b'], 'bar')
      expect(item('c')).not.toBeNull()
    })
  })

  it('does not submit a deletion when the confirmation is cancelled, or remove a failed item', async () => {
    await mount('grid')
    vi.mocked(confirmAdminAction).mockResolvedValueOnce(false)
    await activate(item('a').querySelector('[aria-label="删除书签 书签 a"]')!)
    expect(api.deleteLibraryNode).not.toHaveBeenCalled()
    vi.mocked(api.deleteLibraryNode).mockRejectedValueOnce(new Error('delete failed'))
    await activate(item('a').querySelector('[aria-label="删除书签 书签 a"]')!)
    expect(item('a')).not.toBeNull()
    expect(notifyAdminError).toHaveBeenCalled()
  })

  it('keeps one confirmation active when the delete action is triggered repeatedly', async () => {
    await mount('grid')
    let resolveConfirmation!: (confirmed: boolean) => void
    vi.mocked(confirmAdminAction).mockImplementationOnce(() => new Promise(resolve => { resolveConfirmation = resolve }))
    const button = item('a').querySelector<HTMLElement>('[aria-label="删除书签 书签 a"]')!
    click(button)
    click(button)
    expect(confirmAdminAction).toHaveBeenCalledTimes(1)
    expect(api.deleteLibraryNode).not.toHaveBeenCalled()
    await act(async () => { resolveConfirmation(true) })
    expect(api.deleteLibraryNode).toHaveBeenCalledExactlyOnceWith('test-token', 'a')
  })

  it('cuts a left bookmark and pastes it into the folder of another left bookmark', async () => {
    library.bookmarks.find(bookmark => bookmark.id === 'b')!.parentId = 'destination'
    await mount('grid')
    openMenu(host.querySelector('[data-bookmark-id="a"]')!)
    await activate(menuAction('剪切'))
    expect(api.moveLibraryNode).not.toHaveBeenCalled()
    expect(host.querySelector('[data-bookmark-id="a"]')!.classList).toContain('bookmark-is-cut')
    openMenu(host.querySelector('[data-bookmark-id="b"]')!)
    await activate(menuAction('粘贴'))
    expect(api.moveLibraryNode).toHaveBeenCalledExactlyOnceWith('test-token', 'a', 'destination')
    expect(host.querySelector('.explorer-clipboard-title')).toBeNull()
  })

  it('keeps the cut bookmark after a failed paste, then allows a retry through the folder menu', async () => {
    await mount('grid')
    openMenu(host.querySelector('[data-bookmark-id="a"]')!)
    await activate(menuAction('剪切'))
    vi.mocked(api.moveLibraryNode).mockRejectedValueOnce(new Error('temporary failure'))
    openMenu(item('destination'))
    await activate(menuAction('粘贴到此目录'))
    expect(host.querySelector('.explorer-clipboard-title')!.textContent).toContain('书签 a')
    openMenu(item('destination'))
    await activate(menuAction('粘贴到此目录'))
    expect(library.bookmarks.find(bookmark => bookmark.id === 'a')!.parentId).toBe('destination')
    expect(host.querySelector('.explorer-clipboard-title')).toBeNull()
  })

  it('supports pasting from the right pane into a left folder and deleting a left bookmark', async () => {
    await mount('list')
    openMenu(item('a'))
    await activate(menuAction('剪切'))
    openMenu(host.querySelector('[data-folder-id="destination"]')!)
    await activate(menuAction('粘贴到此目录'))
    expectMoves(['a'])
    openMenu(host.querySelector('[data-bookmark-id="a"]')!)
    await activate(menuAction('删除'))
    expect(api.deleteLibraryNode).toHaveBeenCalledExactlyOnceWith('test-token', 'a')
  })

  it('restores scroll positions when the requested folder changes through browser history', async () => {
    await mount('list')
    const content = host.querySelector<HTMLElement>('.explorer-content-container')!
    content.scrollTop = 480
    act(() => content.dispatchEvent(new Event('scroll')))
    await mount('list', 'destination')
    expect(content.scrollTop).toBe(0)
    await mount('list', 'bar')
    expect(content.scrollTop).toBe(480)
  })

  it('ignores a queued scroll event when opening a menu but closes it on subsequent scrolling', async () => {
    await mount('grid')
    const content = host.querySelector<HTMLElement>('.explorer-content-container')!
    content.scrollTop = 120
    openMenu(item('a'))
    act(() => content.dispatchEvent(new Event('scroll')))
    expect(menuAction('剪切')).not.toBeUndefined()
    content.scrollTop = 160
    act(() => content.dispatchEvent(new Event('scroll')))
    expect(host.querySelector('[role="menu"]')).toBeNull()
  })

  it('keeps multi-bookmark dragging from the left pane working', async () => {
    await mount('grid')
    for (const id of ['a', 'b']) click(host.querySelector<HTMLInputElement>(`[data-bookmark-id="${id}"] input`)!)
    await dragTo(host.querySelector('[data-bookmark-id="b"]')!, item('destination'))
    expectMoves(['a', 'b'])
  })
})
