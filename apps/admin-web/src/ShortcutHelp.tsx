import { createPortal } from 'react-dom'
import { Keyboard, X } from './icons'
import type { Locale } from './i18n'
import { useModalDialog } from './use-modal-dialog'

export function ShortcutHelp({ open, language, onClose }: { open: boolean; language: Locale; onClose: () => void }) {
  const ref = useModalDialog(open, onClose)
  const en = language === 'en'
  if (!open) return null
  return createPortal(<div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); onClose() } }}>
    <section aria-labelledby="shortcut-title" aria-modal="true" className="admin-modal shortcut-modal" ref={ref} role="dialog" tabIndex={-1}>
      <div className="modal-heading"><h2 id="shortcut-title"><Keyboard size={19} />{en ? 'Keyboard shortcuts' : '键盘快捷键'}</h2><button aria-label={en ? 'Close' : '关闭'} className="icon-button" onClick={onClose} type="button"><X size={18} /></button></div>
      <p className="modal-description">{en ? 'A quicker way around your workspace.' : '用键盘，让整理更顺手。'}</p>
      <dl className="shortcut-list">
        {[[en ? 'Search everywhere' : '全局搜索与命令', 'Ctrl / ⌘ K'], [en ? 'Open search' : '打开搜索', '/'], [en ? 'New bookmark' : '新建书签', 'N'], [en ? 'Show shortcuts' : '查看快捷键', '?'], [en ? 'Select a search result' : '选择搜索结果', '↑ ↓'], [en ? 'Run selected command' : '执行所选命令', 'Enter'], [en ? 'Close dialog' : '关闭弹窗', 'Esc']].map(([label, key]) => <div key={key}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}
      </dl>
      <p className="form-hint left">{en ? 'Single-key shortcuts are paused while typing or using a dialog.' : '输入文字或打开弹窗时，单键快捷操作会自动暂停。'}</p>
    </section>
  </div>, document.body)
}
