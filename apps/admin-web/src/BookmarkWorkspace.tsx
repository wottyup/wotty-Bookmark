import { ArchiveRestore, FolderTree } from './icons'
import { useRef, type ReactNode, type KeyboardEvent } from 'react'
import type { Locale } from './i18n'

export function BookmarkWorkspace({ trash, language, onChange, children }: { trash: boolean; language: Locale; onChange: (trash: boolean) => void; children: ReactNode }) {
  const tabsRef = useRef<HTMLDivElement>(null)
  const en = language === 'en'
  function handleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') next = 1 - index
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = 1
    else return
    event.preventDefault()
    onChange(next === 1)
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }
  return <div className="bookmark-management-workspace">
    <div aria-label={en ? 'Bookmark views' : '书签管理视图'} className="workspace-view-tabs" ref={tabsRef} role="tablist">
      <button aria-controls="bookmark-workspace-panel" aria-selected={!trash} id="bookmark-library-tab" onClick={() => onChange(false)} onKeyDown={(event) => handleKey(event, 0)} role="tab" tabIndex={trash ? -1 : 0} type="button"><FolderTree size={16} />{en ? 'Bookmarks' : '全部书签'}</button>
      <button aria-controls="bookmark-workspace-panel" aria-selected={trash} id="bookmark-trash-tab" onClick={() => onChange(true)} onKeyDown={(event) => handleKey(event, 1)} role="tab" tabIndex={trash ? 0 : -1} type="button"><ArchiveRestore size={16} />{en ? 'Trash' : '回收站'}</button>
    </div>
    <div aria-labelledby={trash ? 'bookmark-trash-tab' : 'bookmark-library-tab'} className={`bookmark-workspace-panel${trash ? ' is-trash' : ''}`} id="bookmark-workspace-panel" role="tabpanel" tabIndex={0}>{children}</div>
  </div>
}
