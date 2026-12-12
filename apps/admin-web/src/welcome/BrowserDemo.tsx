import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { BookmarkCheck } from 'pulsoicon-react/icons/bookmark-check'
import { ChevronLeft } from 'pulsoicon-react/icons/chevron-left'
import { LockKeyhole } from 'pulsoicon-react/icons/lock-keyhole'
import { MousePointerClick } from 'pulsoicon-react/icons/mouse-pointer-click'
import { PanelRight } from 'pulsoicon-react/icons/panel-right'
import { BookmarkIcon } from '../BookmarkIcon'
import {
  ArrowUpRight, Check, ChevronDown, ChevronRight, Cloud, Folder, FolderOpen, Laptop,
  Moon, Search, ShieldCheck, Sun, X,
} from '../icons'

const photos = [
  { name: '云海日出', file: 'summit', id: '1506905925346-21bda4d32df4' },
  { name: '夏日山丘', file: 'hills', id: '1501854140801-50d01698950b' },
  { name: '湖畔木屋', file: 'lake', id: '1470770841072-f978cf4d019e' },
]

const libraries = {
  cloud: [
    { name: '设计灵感', links: [
      { icon: 'figma', title: 'Figma', url: 'https://www.figma.com/' },
      { icon: 'dribbble', title: 'Dribbble', url: 'https://dribbble.com/' },
      { icon: 'behance', title: 'Behance', url: 'https://www.behance.net/' },
      { icon: 'awwwards', title: 'Awwwards', url: 'https://www.awwwards.com/' },
    ] },
    { name: '开发工具', links: [
      { icon: 'github', title: 'GitHub', url: 'https://github.com/' },
      { icon: 'vercel', title: 'Vercel', url: 'https://vercel.com/' },
      { icon: 'vite', title: 'Vite', url: 'https://vite.dev/' },
    ] },
    { name: '效率工具', links: [
      { icon: 'notion', title: 'Notion', url: 'https://www.notion.com/' },
      { icon: 'linear', title: 'Linear', url: 'https://linear.app/' },
    ] },
  ],
  local: [
    { name: '收藏夹栏', links: [
      { icon: 'github', title: 'GitHub', url: 'https://github.com/' },
      { icon: 'notion', title: 'Notion', url: 'https://www.notion.com/' },
      { icon: 'figma', title: 'Figma Community', url: 'https://www.figma.com/community/' },
    ] },
    { name: '学习资料', links: [
      { icon: 'vite', title: 'Vite 文档', url: 'https://cn.vite.dev/guide/' },
      { icon: 'vercel', title: 'Vercel Docs', url: 'https://vercel.com/docs' },
    ] },
  ],
}

type Source = keyof typeof libraries
type Bookmark = { icon: string; title: string; url: string }
type SavedPhoto = Bookmark & { source: Source; folder: string }

function BookmarkLink({ link, shortcut }: { link: Bookmark; shortcut?: number }) {
  return (
    <a className="demo-link" href={link.url} target="_blank" rel="noreferrer">
      {shortcut && <kbd>{shortcut}</kbd>}
      <img src={`/site/icons/${link.icon}.png`} alt="" width="18" height="18" />
      <span>{link.title}</span>
      <small>{new URL(link.url).hostname.replace(/^www\./, '')}</small>
      <ArrowUpRight size={15} />
    </a>
  )
}

type FolderPickerProps = {
  names: string[]
  value: string
  onChange: (name: string) => void
}

function FolderPicker({ names, value, onChange }: FolderPickerProps) {
  const listId = useId()
  const [active, setActive] = useState<number | null>(null)
  const selected = names.indexOf(value)
  const open = active !== null

  function choose(index: number) {
    onChange(names[index])
    setActive(null)
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return
    switch (event.key) {
      case 'ArrowDown':
        setActive(open ? Math.min(active + 1, names.length - 1) : selected)
        break
      case 'ArrowUp':
        setActive(open ? Math.max(active - 1, 0) : selected)
        break
      case 'Home':
        setActive(0)
        break
      case 'End':
        setActive(names.length - 1)
        break
      case 'Enter':
      case ' ':
        if (!open) return
        choose(active)
        break
      case 'Escape':
        if (!open) return
        setActive(null)
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <div className="demo-picker">
      <button
        type="button"
        className="picker-trigger"
        role="combobox"
        aria-label="选择收藏文件夹"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true })
          setActive(open ? null : selected)
        }}
        onBlur={() => setActive(null)}
        onKeyDown={handleKey}
      >
        <Folder size={17} />
        <span>{value}</span>
        <ChevronDown size={16} animated={false} />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="收藏文件夹"
          className="picker-menu"
          onMouseDown={event => event.preventDefault()}
        >
          {names.map((name, index) => (
            <li
              key={name}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === selected}
              data-active={index === active}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(index)}
            >
              <Folder size={17} />
              <span>{name}</span>
              {index === selected && <Check size={16} animated={false} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Library({ page }: { page: Bookmark }) {
  const [source, setSource] = useState<Source>('cloud')
  const [dark, setDark] = useState(false)
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState(libraries.cloud[0].name)
  const [expanded, setExpanded] = useState([folder])
  const [saved, setSaved] = useState<SavedPhoto[]>([])
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const current = saved.filter(item => item.source === source)
  const favorite = current.find(item => item.url === page.url)
  const folders = libraries[source].map(group => ({
    name: group.name,
    links: [...current.filter(item => item.folder === group.name), ...group.links],
  }))
  const keyword = query.trim().toLowerCase()
  const results = folders.flatMap(group => group.links).filter(link =>
    (link.title + ' ' + link.url).toLowerCase().includes(keyword),
  )

  function changeSource(next: Source) {
    if (source === next) return
    setSource(next)
    setQuery('')
    setFolder(libraries[next][0].name)
    setExpanded([libraries[next][0].name])
    list.current?.scrollTo(0, 0)
  }

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') setQuery('')
    if (!keyword || event.ctrlKey || event.metaKey) return

    let index = 0
    if (event.altKey && event.shiftKey) {
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)
      if (!digit) return
      index = Number(digit[1]) - 1
    } else if (event.key !== 'Enter' || event.altKey || event.shiftKey) {
      return
    }

    if (!results[index]) return
    event.preventDefault()
    window.open(results[index].url, '_blank', 'noopener,noreferrer')
  }

  function toggleSave() {
    if (favorite) {
      setSaved(saved.filter(item => item !== favorite))
      return
    }
    setSaved([{ ...page, source, folder }, ...saved])
    setExpanded([folder])
    setQuery('')
    list.current?.scrollTo(0, 0)
  }

  return (
    <aside className="demo-library" data-theme={dark ? 'dark' : 'light'} aria-label="书签侧边栏演示">
      <div className="library-header">
        <img src="/logo.webp" width="24" height="23" alt="" />
        <strong>书签库</strong>
        <div className="source-picker" role="group" aria-label="书签来源">
          <button aria-pressed={source === 'local'} onClick={() => changeSource('local')}>
            <Laptop size={14} /> 本地
          </button>
          <button aria-pressed={source === 'cloud'} onClick={() => changeSource('cloud')}>
            <Cloud size={15} /> 云端
          </button>
        </div>
        <button className="theme-switch" onClick={() => setDark(!dark)} aria-label={dark ? '切换浅色侧栏' : '切换深色侧栏'}>
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>
      <div className="demo-search">
        <label htmlFor="demo-search-input"><Search size={17} /></label>
        <input
          id="demo-search-input"
          ref={search}
          type="text"
          value={query}
          placeholder="搜索书签或网址"
          aria-label="搜索演示书签或网址"
          onChange={event => {
            setQuery(event.target.value)
            list.current?.scrollTo(0, 0)
          }}
          onKeyDown={handleSearchKey}
        />
        {query && <button onClick={() => { setQuery(''); search.current?.focus() }} aria-label="清空搜索"><X size={16} /></button>}
      </div>
      <div className="save-row">
        <FolderPicker names={folders.map(group => group.name)} value={folder} onChange={setFolder} />
        <button className="save-current" aria-pressed={!!favorite} aria-label={favorite ? '取消收藏当前页' : '收藏当前页'} onClick={toggleSave}>
          {favorite ? <><BookmarkCheck size={16} /> 已收藏</> : <><BookmarkIcon size={16} /> 收藏当前页</>}
        </button>
      </div>
      <div className="library-list" ref={list}>
        {keyword ? <>
          <p className="result-summary" role="status">{results.length ? `找到 ${results.length} 个书签` : '没有匹配的书签，试试 Figma'}</p>
          {results.map((link, index) => (
            <BookmarkLink key={link.url} link={link} shortcut={index < 9 ? index + 1 : undefined} />
          ))}
        </> : folders.map(group => {
          const open = expanded.includes(group.name)
          const FolderIcon = open ? FolderOpen : Folder
          return (
            <div className="library-folder" key={group.name}>
              <button
                aria-expanded={open}
                onClick={() => setExpanded(open ? expanded.filter(name => name !== group.name) : [...expanded, group.name])}
              >
                <ChevronRight size={15} animated={false} />
                <FolderIcon size={18} strokeWidth={1.7} />
                {group.name}
                <small>{group.links.length}</small>
              </button>
              {open && group.links.map(link => <BookmarkLink key={link.url} link={link} />)}
            </div>
          )
        })}
      </div>
    </aside>
  )
}

export function BrowserDemo({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [index, setIndex] = useState(0)
  const photo = photos[index]
  const page = { icon: 'unsplash', title: photo.name, url: `https://images.unsplash.com/photo-${photo.id}?w=1920` }
  const toggleLabel = open ? '收起书签侧栏' : '打开书签侧栏'

  return (
    <section id="demo" className="page-width" aria-label="在线体验">
      <div className="browser-frame">
        <div className="browser">
          <div className="browser-toolbar">
            <span className="window-dots" aria-hidden="true"><i /><i /><i /></span>
            <button aria-label="上一张照片" onClick={() => setIndex((index + photos.length - 1) % photos.length)}>
              <ChevronLeft size={18} />
            </button>
            <button aria-label="下一张照片" onClick={() => setIndex((index + 1) % photos.length)}>
              <ChevronRight size={18} />
            </button>
            <a className="address" href={page.url} target="_blank" rel="noreferrer">
              <LockKeyhole size={13} /> unsplash.com
            </a>
            <button aria-controls="demo-sidebar" aria-expanded={open} aria-label={toggleLabel} title={toggleLabel} onClick={() => onOpenChange(!open)}>
              <PanelRight size={19} />
            </button>
          </div>
          <div className="browser-viewport">
            <img className="wallpaper" key={photo.file} src={`/site/${photo.file}.webp`} alt={photo.name} fetchPriority="high" />
            <a className="photo-brand" href="https://unsplash.com/" target="_blank" rel="noreferrer">
              <img src="/site/icons/unsplash.png" width="24" height="24" alt="" />Unsplash
            </a>
            <p className="demo-hint">
              <MousePointerClick size={18} />
              {open ? '搜索「Figma」或收藏这张照片' : '点击右侧圆钮，打开书签侧栏'}
            </p>
            <div className="library-drawer" id="demo-sidebar" inert={!open}>
              <Library page={page} />
            </div>
            <button className="edge-toggle" aria-controls="demo-sidebar" aria-label={toggleLabel} aria-expanded={open} title={toggleLabel} onClick={() => onOpenChange(!open)}>
              <img src="/logo.webp" width="27" height="27" alt="" />
            </button>
          </div>
        </div>
      </div>
      <div id="features" className="features">
        <div>
          <h2><BookmarkIcon />随手收藏</h2>
          <p>浏览时打开侧边栏，选好文件夹，一键保存到本地或云端书签库。</p>
        </div>
        <div>
          <h2><Search />快速搜索</h2>
          <p>搜标题或网址，按回车打开首条结果。按 Alt + Shift + 数字键直达前九条书签。</p>
        </div>
        <div>
          <h2><ShieldCheck />私有同步</h2>
          <p>用一次性连接码接入自己的服务器。多台设备共用一份书签库，随时可以撤销访问。</p>
        </div>
      </div>
    </section>
  )
}
