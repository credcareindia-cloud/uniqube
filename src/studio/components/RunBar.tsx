import { Check, RefreshCw, TriangleAlert } from 'lucide-react'
import { needsRerun, RUN_STEPS, runEstimate, useAutoRun } from '../lib/autoRun'
import { openSettings, settingsFieldFor } from '../lib/settingsDialog'
import { useAppStore } from '../store'

/** Says when the estimate is being worked out, and offers a rerun once a value has changed. */
export function RunBar({ projectId }: { projectId: string }) {
  const { status, step, problem } = useAutoRun()
  const changed = useAppStore((s) => needsRerun(s.projectContext))

  if (status === 'running') {
    return (
      <div className="runbar is-running" role="status">
        <RefreshCw size={16} className="runbar__spin" />
        <strong>Working out the estimate</strong>
        <ol>
          {RUN_STEPS.map((name, i) => (
            <li key={name} className={i < step ? 'is-done' : i === step ? 'is-now' : ''}>
              {i < step ? <Check size={12} /> : null}
              {name}
            </li>
          ))}
        </ol>
      </div>
    )
  }
  if (status === 'failed') {
    const field = settingsFieldFor(problem ?? '')
    return (
      <div className="runbar is-failed" role="alert">
        <TriangleAlert size={16} />
        <span>
          <strong>The estimate is not complete.</strong> {problem}
        </span>
        <span className="runbar__actions">
          {field ? (
            <button type="button" className="os-btn" onClick={() => openSettings(field)}>
              Open Settings
            </button>
          ) : null}
          <button type="button" className="os-btn os-btn--primary" onClick={() => void runEstimate(projectId)}>
            Try again
          </button>
        </span>
      </div>
    )
  }
  if (!changed) return null
  return (
    <div className="runbar is-changed" role="status">
      <span>
        <strong>Values changed.</strong> The figures below are from before your change.
      </span>
      <button type="button" className="os-btn os-btn--primary" onClick={() => void runEstimate(projectId)}>
        <RefreshCw size={14} /> Rerun
      </button>
    </div>
  )
}
