import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import { AI_MIN_WIDTH, setAiOpen, setAiWidth, useAiDock, wideScreen } from '../lib/aiDock'
import { AiChat } from './AiChat'
import { AiMark } from './AiMark'

/**
 * The slider on the right that holds the AI chat. On a wide screen it takes its own column and is
 * dragged by its edge; on a phone or tablet it is a sheet, so the page being filled stays visible above.
 */
export function AiDock({ projectId, screen }: { projectId: string; screen: string }) {
  const open = useAiDock((s) => s.open)
  const full = useAiDock((s) => s.full)
  const width = useAiDock((s) => s.width)
  const working = useAiDock((s) => s.working)
  const root = useRef<HTMLDivElement>(null)
  const [used, setUsed] = useState(open)
  const [dragging, setDragging] = useState(false)
  const [sheet, setSheet] = useState<number | null>(null)

  useEffect(() => {
    if (open) setUsed(true)
  }, [open])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = root.current?.parentElement?.getBoundingClientRect()
    if (!box) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const wide = wideScreen()
    const from = wide ? event.clientX : event.clientY
    const handle = event.currentTarget
    let size = 0
    setDragging(true)
    const move = (e: PointerEvent) => {
      if (wide) {
        size = box.right - e.clientX
        setAiWidth(Math.min(Math.max(size, AI_MIN_WIDTH), box.width * 0.65))
        useAiDock.setState({ full: false })
      } else {
        size = Math.min(Math.max(box.bottom - e.clientY, 60), box.height)
        setSheet(size)
      }
    }
    const end = (e: PointerEvent) => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      setDragging(false)
      setSheet(null)
      const moved = Math.abs((wide ? e.clientX : e.clientY) - from) > 4
      if (wide) {
        if (moved && size < 240) setAiOpen(false)
        setAiWidth(useAiDock.getState().width, true)
      } else if (!moved) useAiDock.setState((s) => ({ full: !s.full }))
      else if (size < box.height * 0.28) setAiOpen(false)
      else useAiDock.setState({ full: size > box.height * 0.74 })
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }

  return (
    <div
      ref={root}
      className={clsx('ai-dock', open && 'is-open', full && 'is-full', dragging && 'is-dragging')}
      style={{ '--ai-width': `${width}px`, ...(sheet != null ? { '--ai-sheet-now': `${sheet}px` } : {}) } as CSSProperties}
    >
      <button type="button" className="ai-dock__tab" aria-expanded={open} aria-label={open ? 'Close UniQube AI' : 'Open UniQube AI'} onClick={() => setAiOpen(!open)}>
        {open ? <ChevronRight size={16} /> : <AiMark live={working} size={18} />}
        {!open && <span>AI</span>}
      </button>
      {used && (
        <aside className="ai-panel" aria-label="UniQube AI" aria-hidden={!open} inert={!open}>
          <div
            className="ai-panel__grip"
            role="separator"
            aria-label="Resize the AI panel"
            aria-orientation="vertical"
            tabIndex={0}
            onPointerDown={startResize}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setAiWidth(Math.min(width + 24, 900), true)
              if (event.key === 'ArrowRight') setAiWidth(Math.max(width - 24, AI_MIN_WIDTH), true)
            }}
          />
          <AiChat projectId={projectId} screen={screen} />
        </aside>
      )}
    </div>
  )
}

/** The border around the app, and the way to stop, while the agent is changing the estimate. */
export function AiWorkingFrame() {
  const editing = useAiDock((s) => s.working && s.editing)
  const activity = useAiDock((s) => s.activity)
  const stop = useAiDock((s) => s.stop)
  if (!editing) return null
  return (
    <div className="ai-frame">
      <div className="ai-frame__pill" role="status">
        <AiMark live />
        <span>{activity ?? 'UniQube AI is editing'}</span>
        <button type="button" onClick={() => stop?.()}>
          Stop
        </button>
      </div>
    </div>
  )
}
