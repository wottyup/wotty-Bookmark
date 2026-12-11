import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconMotionContext, AlertCircle, AlertTriangle, CheckCircle2, Info, RotateCcw, X } from './icons'
import { loadPreferences, shouldConfirmDangerousActions } from './preferences'
import { translateInterfaceText } from './i18n'
import { useModalDialog } from './use-modal-dialog'

const TOAST_LIFETIME_MS = 6_500

type Prompt = {
  title: string
  message: string
  confirmation?: boolean
  danger?: boolean
  actionLabel?: string
  cancelLabel?: string
  onAction?: () => void | Promise<void>
  onClose?: () => void
}

type FloatingToast = {
  title?: string
  tone: 'success' | 'error' | 'warning' | 'info'
  onUndo?: () => void | Promise<void>
}

let promptRoot: Root | null = null
let activePrompt: Prompt | null = null
let promptSequence = 0
let toastStackElement: HTMLDivElement | null = null
let toastImperativeSlot: HTMLDivElement | null = null
let toastRoot: Root | null = null
let toastDismiss: (() => void) | null = null
let toastSequence = 0

function ensureToastStackContainer() {
  if (toastStackElement && document.body.contains(toastStackElement)) return toastStackElement
  const stack = document.createElement('div')
  stack.className = 'admin-floating-toast-host'
  document.body.appendChild(stack)
  toastStackElement = stack
  return stack
}

function ensurePromptRoot() {
  if (promptRoot) return promptRoot
  const promptHost = document.createElement('div')
  promptHost.className = 'admin-prompt-host'
  document.body.appendChild(promptHost)
  promptRoot = createRoot(promptHost)
  window.addEventListener('pagehide', () => {
    if (activePrompt) dismissPrompt(activePrompt)
  })
  return promptRoot
}

export function dismissAdminConfirmation() {
  if (activePrompt?.confirmation) dismissPrompt(activePrompt)
}

function dismissPrompt(prompt: Prompt) {
  if (activePrompt !== prompt) return
  activePrompt = null
  promptRoot?.render(null)
  prompt.onClose?.()
}

function showPrompt(prompt: Prompt) {
  if (activePrompt) dismissPrompt(activePrompt)
  activePrompt = prompt
  ensurePromptRoot().render(<IconMotionContext.Provider value={!loadPreferences().reduceMotion}><AdminPrompt key={++promptSequence} prompt={prompt} onClose={() => dismissPrompt(prompt)} /></IconMotionContext.Provider>)
}

export function showAdminToast(message: string, options: FloatingToast = { tone: 'success' }) {
  const stack = ensureToastStackContainer()
  if (!toastImperativeSlot || !stack.contains(toastImperativeSlot)) {
    toastImperativeSlot = document.createElement('div')
    toastImperativeSlot.className = 'admin-toast-slot'
    stack.appendChild(toastImperativeSlot)
    toastRoot = createRoot(toastImperativeSlot)
  }
  toastDismiss?.()
  const dismiss = () => {
    if (toastDismiss !== dismiss) return
    toastRoot?.render(null)
    if (toastDismiss === dismiss) toastDismiss = null
  }
  toastDismiss = dismiss
  const language = loadPreferences().language
  const localizedMessage = translateInterfaceText(message, language)
  const localizedTitle = options.title ? translateInterfaceText(options.title, language) : undefined
  toastRoot?.render(
    <IconMotionContext.Provider value={!loadPreferences().reduceMotion}><AdminToastBody
      key={++toastSequence}
      onDismiss={dismiss}
      onUndo={options.onUndo}
      title={localizedTitle}
      tone={options.tone}
    >
      {localizedMessage}
    </AdminToastBody></IconMotionContext.Provider>,
  )
}

export function dismissAdminToast() { toastDismiss?.() }

function ToastToneIcon({ tone }: { tone: 'success' | 'error' | 'warning' | 'info' }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 size={17} strokeWidth={2} />
    case 'error':
      return <AlertCircle size={17} strokeWidth={2} />
    case 'warning':
      return <AlertTriangle size={17} strokeWidth={2} />
    default:
      return <Info size={17} strokeWidth={2} />
  }
}

function AdminToastBody({ children, tone, title, onUndo, onDismiss }: {
  children: ReactNode
  tone: 'success' | 'error' | 'warning' | 'info'
  title?: string
  onUndo?: () => void | Promise<void>
  onDismiss: () => void
}) {
  const undoStarted = useRef(false)
  const [paused, setPaused] = useState(false)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  useEffect(() => {
    if (paused || onUndo || tone === 'error') return
    const timer = window.setTimeout(() => dismissRef.current(), TOAST_LIFETIME_MS)
    return () => window.clearTimeout(timer)
  }, [paused, onUndo, tone])
  const language = loadPreferences().language
  const undoLabel = language === 'en' ? 'Undo' : '撤回'
  const closeLabel = language === 'en' ? 'Close notification' : '关闭提示'
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false) }}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={`admin-toast page-alert ${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <span className="admin-toast-icon" aria-hidden="true"><ToastToneIcon tone={tone} /></span>
      <div className="admin-toast-copy">
        {title && <strong>{title}</strong>}
        <span>{children}</span>
      </div>
      {onUndo && (
        <button
          className="admin-toast-undo"
          onClick={() => {
            if (undoStarted.current) return
            undoStarted.current = true
            onDismiss()
            void Promise.resolve().then(onUndo).catch((error) => notifyAdminError(error, language === 'en' ? 'Undo failed' : '撤回失败，请重试'))
          }}
          type="button"
        >
          <RotateCcw size={13} />
          {undoLabel}
        </button>
      )}
      <button aria-label={closeLabel} className="admin-toast-close" onClick={onDismiss} type="button">
        <X size={14} />
      </button>
    </div>
  )
}

export function notifyAdminError(error: unknown, fallback: string) {
  showAdminToast(error instanceof Error ? error.message : fallback, { tone: 'error', title: '操作失败' })
}

function AdminPrompt({ prompt, onClose }: { prompt: Prompt; onClose: () => void }) {
  const dialogRef = useModalDialog<HTMLDivElement>(true, onClose)

  return (
    <div
      className="admin-confirm-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        aria-describedby="admin-confirm-message"
        aria-labelledby="admin-confirm-title"
        aria-modal="true"
        className={`admin-prompt-card admin-confirm-modal ${prompt.confirmation ? 'is-confirmation' : ''} ${prompt.danger ? 'is-danger' : ''}`}
        role="alertdialog"
      >
        <div className="admin-prompt-header">
          <span className={`admin-prompt-badge ${prompt.danger ? 'is-danger' : ''}`} aria-hidden="true">
            {prompt.danger ? <AlertTriangle size={18} /> : <Info size={18} />}
          </span>
          <div className="admin-prompt-heading">
            <strong id="admin-confirm-title">{prompt.title}</strong>
            <button aria-label={loadPreferences().language === 'en' ? 'Close confirmation' : '关闭确认'} onClick={onClose} type="button">
              <X size={16} />
            </button>
          </div>
        </div>
        <p id="admin-confirm-message" className="admin-prompt-message">{prompt.message}</p>
        {prompt.onAction && (
          <div className="admin-prompt-actions">
            {prompt.confirmation && (
              <button className="admin-prompt-cancel" onClick={onClose} data-autofocus type="button">
                {prompt.cancelLabel ?? '取消'}
              </button>
            )}
            <button
              className={`admin-prompt-action ${prompt.danger ? 'is-danger' : ''}`}
              onClick={() => { void prompt.onAction?.() }}
              type="button"
            >
              {prompt.actionLabel ?? '确定'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function AdminToast({ children, tone = 'success', title, onUndo }: {
  children: ReactNode
  tone?: 'success' | 'error' | 'warning' | 'info'
  title?: string
  onUndo?: () => void | Promise<void>
}) {
  const [visible, setVisible] = useState(true)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setVisible(true)
    setPortalTarget(ensureToastStackContainer())
  }, [children, tone, title])

  if (!visible || !portalTarget) return null
  const language = loadPreferences().language
  const localizedTitle = title ? translateInterfaceText(title, language) : undefined
  const localizedChildren = typeof children === 'string' ? translateInterfaceText(children, language) : children

  return createPortal(
    <AdminToastBody onDismiss={() => setVisible(false)} onUndo={onUndo} title={localizedTitle} tone={tone}>
      {localizedChildren}
    </AdminToastBody>,
    portalTarget,
  )
}

export function confirmAdminAction(message: string, options?: { title?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean> {
  if (!shouldConfirmDangerousActions()) return Promise.resolve(true)
  const language = loadPreferences().language
  const localizedMessage = translateInterfaceText(message, language)
  const isDanger = options?.danger ?? /删除|清空|撤销|覆盖|重建|移除|解散|还原|移入.*回收站/.test(message)
  return new Promise((resolve) => {
    let settled = false
    let prompt: Prompt
    const finish = (accepted: boolean) => {
      if (settled) return
      settled = true
      resolve(accepted)
      if (activePrompt === prompt) dismissPrompt(prompt)
    }
    prompt = {
      title: translateInterfaceText(options?.title ?? '确认操作', language),
      message: localizedMessage,
      confirmation: true,
      danger: isDanger,
      actionLabel: translateInterfaceText(options?.confirmLabel ?? '确定', language),
      cancelLabel: language === 'en' ? 'Cancel' : '取消',
      onAction: () => finish(true),
      onClose: () => finish(false),
    }
    showPrompt(prompt)
  })
}
