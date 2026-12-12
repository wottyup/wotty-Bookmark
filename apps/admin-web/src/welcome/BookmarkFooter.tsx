import { useRef, useState, type KeyboardEvent } from 'react'
import { FolderClosed } from 'pulsoicon-react/icons/folder-closed'
import { Search } from '../icons'

function sites(...domains: string[]) {
  return domains.map(label => ({ label, href: `https://${label}` }))
}

// Keep the Bookmark layout from unified-footer available in standalone builds.
export function BookmarkFooter({ repository }: { repository: string }) {
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const keyword = query.trim().toLowerCase()
  const groups = [
    {
      title: '使用与帮助',
      columns: [[
        { label: '浏览器扩展', href: `${repository}/releases` },
        { label: '使用说明', href: `${repository}#readme` },
      ]],
    },
    { title: '关于', columns: [sites('sevencn.com', 'wotty.app', 'wotty.org')] },
    {
      title: '构建',
      columns: [
        sites('k.wotty.app', 's.wotty.app', 'w.wotty.app'),
        sites('b.wotty.org', 'd.wotty.org', 'f.wotty.org', 'g.wotty.org'),
      ],
    },
  ]

  function handleShortcut(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === '/' && event.target !== search.current) {
      event.preventDefault()
      search.current?.focus()
    }
    if (event.key === 'Escape') setQuery('')
  }

  const matches = groups.map(({ title, columns }) => ({
    title,
    columns: columns.map(links => links.filter(link =>
      title.includes(keyword) || link.label.toLowerCase().includes(keyword),
    )),
  })).filter(group => group.columns.some(links => links.length))

  return (
    <footer id="footer" className="bookmark-footer" onKeyDown={handleShortcut}>
      <div className="footer-content">
        <div className="footer-head">
          <div>
            <a className="footer-brand" href="#top">
              <img src="/logo.webp" width="32" height="32" alt="" />
              Wotty Bookmark
            </a>
            <p>在浏览器侧栏收藏、整理和查找书签。</p>
          </div>
          <label className="footer-search">
            <Search size={18} strokeWidth={1.7} animated={false} />
            <input
              ref={search}
              type="search"
              aria-label="搜索页脚链接"
              placeholder="搜索页脚链接"
              autoComplete="off"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
            <kbd>/</kbd>
          </label>
        </div>
        <div className="footer-tree">
          {matches.map(({ title, columns }) => (
            <nav key={title} aria-label={title} className={columns.length > 1 ? 'footer-domains' : undefined}>
              <h2><FolderClosed size={18} strokeWidth={1.7} animated={false} />{title}</h2>
              {columns.map((links, index) => links.length > 0 && (
                <ul key={index}>
                  {links.map(({ label, href }) => (
                    <li key={href}><a href={href} target="_blank" rel="noreferrer">{label}</a></li>
                  ))}
                </ul>
              ))}
            </nav>
          ))}
          {matches.length === 0 && <p role="status">没有匹配的链接</p>}
        </div>
        <div className="footer-credits">
          <span>© {new Date().getFullYear()} Wotty Bookmark</span>
          <a href={repository} target="_blank" rel="noreferrer" aria-label="GitHub">
            <img src="/site/icons/github.png" width="18" height="18" alt="" />
            <span>GitHub</span><span aria-hidden="true">↗</span>
          </a>
          <a href="#top" aria-label="返回顶部"><span>返回顶部</span><b aria-hidden="true">↑</b></a>
        </div>
      </div>
    </footer>
  )
}
