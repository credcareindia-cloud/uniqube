import { useState } from 'react'
import { Check, X } from 'lucide-react'
import clsx from 'clsx'
import { showInApp, useAiDock, type AiPage } from '../lib/aiDock'
import { AiMark } from './AiMark'

/** Sits on top of a page the agent fills: what it is doing now, then what it changed. */
export function AiArtifactBar({ page }: { page: AiPage }) {
  const working = useAiDock((s) => s.working && s.editing && s.activityPage === page)
  const activity = useAiDock((s) => s.activity)
  const target = useAiDock((s) => (s.target?.page === page && s.target.itemIds.length ? s.target : null))
  const [closed, setClosed] = useState(0)
  if (!working && (!target || closed === target.seq)) return null
  return (
    <div className={clsx('ai-bar', working && 'is-live')} role="status">
      {working ? <AiMark live /> : <Check size={15} aria-hidden />}
      <span className="ai-bar__text">{working ? activity ?? 'UniQube AI is filling this page' : 'Changed by UniQube AI. Check it before it goes out.'}</span>
      {!working && target && (
        <>
          <button type="button" onClick={() => showInApp({ page, itemIds: target.itemIds }, true)}>
            Show
          </button>
          <button type="button" className="ai-bar__close" aria-label="Dismiss" onClick={() => setClosed(target.seq)}>
            <X size={14} />
          </button>
        </>
      )}
    </div>
  )
}
