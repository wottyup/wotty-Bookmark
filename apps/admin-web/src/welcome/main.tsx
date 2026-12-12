import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpenText } from 'pulsoicon-react/icons/book-open-text'
import { CirclePlay } from 'pulsoicon-react/icons/circle-play'
import { Download } from 'pulsoicon-react/icons/download'
import { Server } from 'pulsoicon-react/icons/server'
import { ArrowUpRight, ChevronRight, Link2, Menu, Plus, X } from '../icons'
import { BrowserDemo } from './BrowserDemo'
import './welcome.css'
import './demo.css'

const repository = 'https://github.com/wottyup/wotty-Bookmark'
const releases = `${repository}/releases`
// The extension ZIP is published separately from the web build.
const extensionVersion = '0.24.6'
const extensionUrl = `${releases}/download/v${extensionVersion}/wotty-bookmark-chrome-edge-${extensionVersion}.zip`
const deploymentGuide = `${repository}/blob/main/infra/docs/deployment-recovery.md`

function Wordmark() {
  return (
    <a className="wordmark" href="#top">
      <img src="/logo.webp" alt="" width="36" height="34" />
      Wotty Bookmark
    </a>
  )
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const header = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    if (menuButton.current?.matches(':focus-visible')) {
      header.current?.querySelector<HTMLAnchorElement>('nav a')?.focus()
    }
    function closeOutside(event: PointerEvent) {
      if (!header.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButton.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', escape)
    }
  }, [menuOpen])

  return (
    <header
      className="site-header"
      ref={header}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
      }}
      onClick={event => {
        if ((event.target as Element).closest('a')) setMenuOpen(false)
      }}
    >
      <Wordmark />
      <nav id="navigation" className={menuOpen ? 'is-open' : ''} aria-label="主导航">
        <a href="#features">功能亮点</a>
        <a href="#guide">安装指南</a>
        <a href="#faq">常见问题</a>
        <a href={releases} target="_blank" rel="noreferrer">更新日志 <ArrowUpRight size={15} /></a>
      </nav>
      <div className="header-actions">
        <a className="github" href={repository} aria-label="GitHub 项目主页" target="_blank" rel="noreferrer">
          <img src="/site/icons/github.png" width="22" height="22" alt="" />
        </a>
        <a className="console-link" href="/login">管理后台 <ArrowUpRight size={16} /></a>
        <button
          ref={menuButton}
          className="menu-toggle"
          aria-label={menuOpen ? '收起导航' : '展开导航'}
          aria-controls="navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  )
}

function DownloadLink() {
  return (
    <a className="action action-primary" href={extensionUrl} title="下载 Chrome 与 Edge 桌面版扩展（ZIP）">
      <Download size={20} /> 下载扩展
    </a>
  )
}

const steps = [
  { title: '安装扩展', icon: BookOpenText },
  { title: '自托管部署', icon: Server },
  { title: '连接设备', icon: Link2 },
]

function Guide() {
  const [step, setStep] = useState(0)
  return (
    <section id="guide" className="guide page-width" aria-labelledby="guide-heading">
      <div>
        <h2 id="guide-heading">安装指南</h2>
        <p>从本地书签开始，按需连接自己的服务器。</p>
        <div className="step-picker" role="group" aria-label="使用步骤">
          {steps.map(({ title, icon: Icon }, index) => (
            <button key={title} aria-pressed={step === index} onClick={() => setStep(index)}>
              <Icon size={20} />{title}<ChevronRight size={16} />
            </button>
          ))}
        </div>
      </div>
      <div className="instructions" aria-live="polite">
        {step === 0 && <>
          <div className="browser-marks">
            <img src="/site/icons/chrome.png" alt="" width="35" height="35" />
            <img src="/site/icons/edge.png" alt="" width="35" height="35" />
          </div>
          <h3>Chrome 与 Edge 桌面版</h3>
          <ol>
            <li>下载并解压扩展压缩包。</li>
            <li>打开浏览器的「管理扩展」页面，开启「开发者模式」。</li>
            <li>点击「加载已解压的扩展」，选择包含 manifest.json 的目录。</li>
          </ol>
          <div className="instruction-actions">
            <DownloadLink />
            <a href={releases} target="_blank" rel="noreferrer">v{extensionVersion} · 其他版本 <ArrowUpRight size={14} /></a>
          </div>
        </>}
        {step === 1 && <>
          <Server size={32} />
          <h3>用 Docker 部署书签库</h3>
          <ol>
            <li>准备好域名和已安装 Docker Compose 的服务器，下载项目源码。</li>
            <li>将 <code>infra/.env.example</code> 复制为 <code>infra/.env</code>，按指南配置域名、跨域来源和镜像命名空间。</li>
            <li>拉取并启动服务。打开配置好的域名，注册管理账号。</li>
          </ol>
          <a className="action action-primary" href={deploymentGuide} target="_blank" rel="noreferrer">
            查看部署命令 <ArrowUpRight size={17} />
          </a>
        </>}
        {step === 2 && <>
          <Link2 size={32} />
          <h3>让浏览器共用一份书签库</h3>
          <ol>
            <li>进入管理后台的「浏览器与设备」，填写浏览器名称，生成侧边栏连接码。</li>
            <li>打开侧边栏，选择「云端」，输入 API 地址和一次性设备码。</li>
            <li>为其他浏览器分别生成新码。连接后即可访问同一份云端书签。</li>
          </ol>
          <a className="action action-primary" href="/connections">连接浏览器 <ArrowUpRight size={17} /></a>
        </>}
      </div>
    </section>
  )
}

const questions = [
  ['使用前需要部署服务器吗？', '选择「本地」就能直接管理浏览器已有的书签。需要多台设备共用书签时，再部署服务并切换到「云端」。'],
  ['手机上也能用吗？', '安卓 Edge Canary 支持通过开发者菜单加载自行打包的 CRX 扩展。安装后，在普通网页点右侧的悬浮按钮即可打开书签面板。桌面版 ZIP 适用于 Chrome 和 Edge。'],
  ['如何导入已有的浏览器书签？', '在浏览器的书签管理器中将书签导出为 HTML 文件，再进入管理后台的「数据与备份」，将文件导入服务器书签库。'],
  ['书签数据保存在哪里？', '本地书签由浏览器保管。云端书签保存在你部署的服务器上，侧边栏会在浏览器中缓存最近读取的书签。你可以在后台导出书签、备份数据，或撤销某台设备的访问权限。'],
]

function Questions() {
  return (
    <section id="faq" className="questions page-width" aria-labelledby="faq-heading">
      <div>
        <h2 id="faq-heading">常见问题</h2>
        <a className="text-link" href={`${repository}/issues`} target="_blank" rel="noreferrer">
          在 GitHub 提问 <ArrowUpRight size={16} />
        </a>
      </div>
      <div>
        {questions.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}<Plus size={21} animated={false} /></summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

function Welcome() {
  const [sidebarOpen, setSidebarOpen] = useState(true)

  // The landing page can finish loading after the browser's initial fragment scroll.
  useLayoutEffect(() => {
    const fragment = window.location.hash.slice(1)
    if (fragment) document.getElementById(fragment)?.scrollIntoView({ behavior: 'instant' })
  }, [])

  return (
    <div id="top">
      <div className="sky" aria-hidden="true" />
      <Header />
      <main>
        <section className="intro" aria-labelledby="headline">
          <div className="flight flight-left" aria-hidden="true">
            <div className="plane"><i /><i /><i /></div>
          </div>
          <div className="flight flight-right" aria-hidden="true">
            <div className="plane"><i /><i /><i /></div>
          </div>
          <h1 id="headline">你的书签，<span>触手可及</span></h1>
          <p>在侧边栏一键收藏、快速搜索，跨设备共享你的自托管书签库。</p>
          <div className="hero-actions">
            <DownloadLink />
            <a className="action action-preview" href="#demo" onClick={() => setSidebarOpen(true)}>
              <CirclePlay size={20} strokeWidth={1.8} /> 在线体验
            </a>
          </div>
        </section>
        <BrowserDemo open={sidebarOpen} onOpenChange={setSidebarOpen} />
        <Guide />
        <Questions />
      </main>
      <footer>
        <div className="page-width">
          <Wordmark />
          <a href={`${repository}/blob/main/apps/sidebar-extension/PRIVACY.md`} target="_blank" rel="noreferrer">隐私说明</a>
          <a href={repository} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={15} /></a>
        </div>
      </footer>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Welcome /></StrictMode>)
