import { ChevronDown } from './icons'
import { useEffect, useState, type ReactNode } from 'react'

/** Keep less common tools in the current workspace and load them when opened. */
export function WorkspaceDisclosure({ panel, title, description, reveal = false, revealKey, children }: {
  panel: string
  title: string
  description: string
  reveal?: boolean
  revealKey?: object
  children: ReactNode
}) {
  const [open, setOpen] = useState(reveal)
  const [activated, setActivated] = useState(reveal)
  useEffect(() => { if (reveal) { setOpen(true); setActivated(true) } }, [reveal, revealKey])
  return <details className="workspace-disclosure" data-workspace-panel={panel} open={open} onToggle={(event) => {
    setOpen(event.currentTarget.open)
    if (event.currentTarget.open) setActivated(true)
  }} tabIndex={-1}>
    <summary><span><strong>{title}</strong><small>{description}</small></span><ChevronDown size={17} /></summary>
    {activated && <div className="workspace-disclosure-content">{children}</div>}
  </details>
}
