import { useEffect, useState } from 'react'
import { applyGeometryProposal } from '../lib/applyGeometryProposal'
import { loadEngineState } from '../lib/foundation/run'
import { currentRevision, readAttachedSelection, type GeometryProposal } from '../lib/geometrySelection'
import { loadSuperState } from '../lib/superstructure/run'
import { showInApp } from '../lib/aiDock'
import { useAppStore } from '../store'
import { readSession } from './OsChrome'

type CardState = 'open' | 'applied' | 'rejected' | 'error' | 'stale'

function decisionKey(projectId: string, proposal: GeometryProposal) {
  return `uq-geom-proposal:${projectId}:${proposal.selectionKey}:${proposal.revisionRanAt}:${proposal.summary}`
}

function readDecision(key: string): CardState | null {
  try {
    const value = localStorage.getItem(key)
    return value === 'applied' || value === 'rejected' ? value : null
  } catch {
    return null
  }
}

function writeDecision(key: string, value: 'applied' | 'rejected') {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private window */
  }
}

export function GeometryProposalCard({ proposal, selection }: { proposal: GeometryProposal; selection?: unknown }) {
  const projectId = useAppStore((s) => s.projectId)
  const attached = readAttachedSelection(proposal.selection ?? selection)
  const key = projectId ? decisionKey(projectId, proposal) : ''
  const [state, setState] = useState<CardState>(() => (key ? readDecision(key) ?? 'open' : 'open'))
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    if (!projectId || !attached || state !== 'open') return
    let alive = true
    void loadEngineState(projectId).then(async (foundation) => {
      const superState = await loadSuperState(projectId, foundation.inputs.storeyCount)
      if (!alive) return
      const current = currentRevision(attached, { foundation: foundation.result, superstructure: superState.result })
      if (current && current !== attached.revision.ranAt) {
        setState('stale')
        setNote('This proposal is from an earlier drawing. Select the area again and add it to the chat.')
      }
    }).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [attached?.revision.ranAt, attached?.region.id, attached?.stage, projectId, state])

  if (!attached || !projectId) return null
  return (
    <div className="fe__card ai-geom-proposal">
      <header>
        <b>{state === 'applied' ? 'Change applied' : state === 'rejected' ? 'Change rejected' : 'Proposed change, not applied yet'}</b>
        <span>{proposal.summary}</span>
      </header>
      <p>
        {attached.region.label} on {attached.stage === 'sub_structure' ? 'Sub structure' : 'Super structure'}, project {attached.projectNumber}. Review it before it changes the drawing.
      </p>
      {state === 'open' ? (
        <div className="agents-chat__actions">
          <button
            type="button"
            className="os-btn os-btn--primary"
            onClick={() => {
              void applyGeometryProposal(projectId, attached, proposal, readSession()?.name ?? 'Estimator').then((result) => {
                if ('error' in result) {
                  setState('error')
                  setNote(result.error)
                  return
                }
                writeDecision(key, 'applied')
                setState('applied')
                setNote(result.summary)
                showInApp({ page: attached.stage, itemIds: [attached.region.id] }, true)
              })
            }}
          >
            Apply to this area
          </button>
          <button
            type="button"
            className="os-btn"
            onClick={() => {
              writeDecision(key, 'rejected')
              setState('rejected')
            }}
          >
            Reject
          </button>
        </div>
      ) : (
        <p>{state === 'applied' ? `Applied: ${note ?? proposal.summary}` : state === 'rejected' ? 'Rejected. The drawing was not changed.' : note}</p>
      )}
    </div>
  )
}
