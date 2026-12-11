import { ArrowDown, ArrowUp, ExternalLink, Trash2 } from './icons'
import { memo, useCallback, useSyncExternalStore, type DragEvent, type MouseEvent, type RefObject } from 'react'
import type { BookmarkItem } from './api'
import type { BookmarkSelectionModifiers } from './bookmark-tree'
import type { ExplorerSelectionStore } from './explorer-selection-store'
import { LibrarySiteIcon } from './LibrarySiteIcon'

export type ExplorerBookmarkHandlers = {
  select: (event: MouseEvent<HTMLDivElement>, id: string) => void
  toggle: (id: string, modifiers: BookmarkSelectionModifiers) => void
  dragStart: (event: DragEvent<HTMLElement>, id: string) => void
  dragEnd: () => void
  dragOver: (event: DragEvent<HTMLElement>, id: string) => void
  dragLeave: (event: DragEvent<HTMLElement>, id: string) => void
  drop: (event: DragEvent<HTMLElement>, id: string) => void
  step: (id: string, direction: 'up' | 'down') => void
  contextMenu: (event: MouseEvent, bookmark: BookmarkItem) => void
  remove: (id: string) => void
}

/** Only changed items render; event handlers read the latest committed selection. */
export const ExplorerBookmarkItem = memo(function ExplorerBookmarkItem({
  bookmark, layout, selection, dragging, dropPlacement, moving, sortDisabled, filtering, first, last, handlers, cut = false,
}: {
  bookmark: BookmarkItem
  layout: 'grid' | 'list'
  selection: ExplorerSelectionStore
  dragging: boolean
  dropPlacement: 'before' | 'after' | null
  moving: boolean
  sortDisabled: boolean
  filtering: boolean
  first: boolean
  last: boolean
  handlers: RefObject<ExplorerBookmarkHandlers>
  cut?: boolean
}) {
  const { id, url } = bookmark
  const selected = useSyncExternalStore(
    useCallback(listener => selection.subscribe(id, listener), [selection, id]),
    useCallback(() => selection.has(id), [selection, id]),
  )
  const title = bookmark.title || url
  const grid = layout === 'grid'
  const checkbox = <label className="checkbox-wrap explorer-folder-checkbox" onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} title="勾选以多选并整组排序">
    <input aria-label={`选择书签 ${title}`} checked={selected} disabled={moving} onChange={event => handlers.current.toggle(id, event.nativeEvent as globalThis.MouseEvent)} type="checkbox" />
    <span />
  </label>
  const actions = <div className="explorer-bookmark-actions">
    <button aria-label={`上移书签 ${title}`} disabled={sortDisabled || first} onClick={() => handlers.current.step(id, 'up')} title={filtering ? '清除搜索后可排序' : '上移书签'} type="button"><ArrowUp size={14} /></button>
    <button aria-label={`下移书签 ${title}`} disabled={sortDisabled || last} onClick={() => handlers.current.step(id, 'down')} title={filtering ? '清除搜索后可排序' : '下移书签'} type="button"><ArrowDown size={14} /></button>
    <a aria-label={`打开 ${title}`} href={url} rel="noreferrer" target="_blank" title="打开书签"><ExternalLink size={14} /></a>
    <button aria-label={`删除书签 ${title}`} className="explorer-bookmark-delete" disabled={moving} onClick={() => handlers.current.remove(id)} title="删除书签" type="button"><Trash2 size={14} /></button>
  </div>
  return <div
    className={`${grid ? 'explorer-card explorer-bookmark-card' : 'explorer-list-row explorer-bookmark-row'} ${selected ? 'selected' : ''} ${cut ? 'bookmark-is-cut' : ''} ${dragging ? 'bookmark-drag-source' : ''} ${dropPlacement ? `bookmark-drop-${dropPlacement}` : ''}`}
    data-explorer-id={id}
    draggable={!moving}
    onClick={event => handlers.current.select(event, id)}
    onContextMenu={event => handlers.current.contextMenu(event, bookmark)}
    onDragEnd={() => handlers.current.dragEnd()}
    onDragLeave={event => handlers.current.dragLeave(event, id)}
    onDragOver={event => handlers.current.dragOver(event, id)}
    onDragStart={event => {
      if ((event.target as Element).closest('a, button, input, label')) { event.preventDefault(); return }
      handlers.current.dragStart(event, id)
    }}
    onDrop={event => handlers.current.drop(event, id)}
    title="拖到书签前后调整位置，也可跨目录移动"
  >
    {grid ? <>
      <div className="explorer-card-header">
        <div className="explorer-card-leading">{checkbox}<span className="explorer-bookmark-icon"><LibrarySiteIcon discover={false} title={title} url={url} /></span></div>
        <span className="explorer-bookmark-kind">书签</span>
      </div>
      <div className="explorer-card-body">
        <a className="explorer-card-title explorer-bookmark-title" draggable={false} href={url} rel="noreferrer" target="_blank" title={title}>{bookmark.title || '未命名书签'}</a>
        <span className="explorer-card-meta explorer-bookmark-url" title={url}>{url}</span>
      </div>
      {actions}
    </> : <>
      <div className="explorer-list-col-name explorer-bookmark-name">
        {checkbox}
        <span className="explorer-bookmark-icon"><LibrarySiteIcon discover={false} title={title} url={url} /></span>
        <span className="explorer-bookmark-copy">
          <a draggable={false} href={url} rel="noreferrer" target="_blank" title={title}>{bookmark.title || '未命名书签'}</a>
          <small title={url}>{url}</small>
        </span>
      </div>
      <div className="explorer-list-col-count"><span className="explorer-bookmark-type">书签</span></div>
      <div className="explorer-list-col-sub">—</div>
      <div className="explorer-list-col-actions">{actions}</div>
    </>}
  </div>
})
