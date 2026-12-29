import { useEffect, useState } from 'react'
import { apiJson } from './api'
import type { ArchState } from './architecture/types'
import { loadDryCost, sheetTotal } from './dryCost'
import { loadPackageRegister } from './packageRegister'
import { loadEngineState } from './foundation/run'
import { loadMepState } from './mep/run'
import { loadSuperState } from './superstructure/run'
import { useAppStore } from '../store'
import { useRevisionStatus } from './revisions'

export interface SidebarMarks {
  documents: boolean
  setup: boolean
  costing: boolean
  packages: boolean
  rules: boolean
  foundation: boolean
  structure: boolean
  mep: boolean
  architecture: boolean
  boq: boolean
  dryCost: boolean
  memory: boolean
  share: boolean
  revisions: boolean
}

const EMPTY: SidebarMarks = {
  documents: false,
  setup: false,
  costing: false,
  packages: false,
  rules: false,
  foundation: false,
  structure: false,
  mep: false,
  architecture: false,
  boq: false,
  dryCost: false,
  memory: false,
  share: false,
  revisions: false,
}

type AgentMarks = {
  foundation: boolean
  structure: boolean
  mep: boolean
  architecture: boolean
  dryCost: boolean
  packages: boolean
  openQuestions: number
}

const EMPTY_AGENTS: AgentMarks = {
  foundation: false,
  structure: false,
  mep: false,
  architecture: false,
  dryCost: false,
  packages: false,
  openQuestions: 0,
}

const listeners = new Set<() => void>()
let bumpTimer: ReturnType<typeof setTimeout> | null = null

/** Call after any estimate step save so the rail ticks refresh without a page reload. */
export function bumpSidebarMarks() {
  if (bumpTimer) clearTimeout(bumpTimer)
  bumpTimer = setTimeout(() => {
    bumpTimer = null
    for (const listener of listeners) listener()
  }, 150)
}

function subscribeSidebarMarks(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** A tick means the step has been run. BOQ and Offer are ticked once all four have figures. */
export function useSidebarMarks(projectId: string | null): SidebarMarks {
  const documents = useAppStore((s) => s.documents)
  const client = useAppStore((s) => s.projectContext.client)
  const location = useAppStore((s) => s.projectContext.location)
  const buildingType = useAppStore((s) => s.projectContext.buildingType)
  const scopeNotes = useAppStore((s) => s.projectContext.scopeNotes)
  const lines = useAppStore((s) => s.lines)
  const [agents, setAgents] = useState<AgentMarks>(EMPTY_AGENTS)
  const [epoch, setEpoch] = useState(0)
  const revision = useRevisionStatus(projectId)

  useEffect(() => subscribeSidebarMarks(() => setEpoch((value) => value + 1)), [])

  useEffect(() => {
    setAgents(EMPTY_AGENTS)
    if (!projectId) {
      return
    }
    let cancelled = false
    Promise.all([
      loadEngineState(projectId),
      loadSuperState(projectId, 1),
      loadMepState(projectId),
      apiJson<Partial<ArchState> | null>(`/api/projects/${projectId}/architecture`).catch(() => null),
      loadDryCost(projectId).catch(() => null),
      loadPackageRegister().catch(() => null),
      apiJson<Array<{ kind: string; status: string }>>(`/api/projects/${projectId}/memory`).catch(() => []),
    ])
      .then(([engine, superState, mepState, archState, dryCost, packages, memory]) => {
        if (cancelled) return
        setAgents({
          foundation: Boolean(engine.result),
          structure: Boolean(superState.result),
          mep: Boolean(mepState.result?.boq?.length),
          architecture: Boolean(archState?.result?.lines?.length),
          dryCost: Boolean(dryCost && sheetTotal(dryCost.material) > 0 && sheetTotal(dryCost.labour) > 0),
          packages: Boolean(packages && packages.library.length > 0 && packages.packages.length > 0),
          openQuestions: memory.filter((item) => item.kind === 'question' && item.status === 'open').length,
        })
      })
      .catch(() => {
        if (!cancelled) setAgents(EMPTY_AGENTS)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, epoch])

  if (!projectId) return EMPTY

  const boq = agents.foundation && agents.structure && agents.mep && agents.architecture

  return {
    documents: documents.some((doc) => doc.status === 'ready'),
    setup: Boolean(client.trim() && (location.trim() || buildingType.trim() || scopeNotes.trim())),
    costing: lines.some((line) => line.quantity > 0 && line.unitPrice > 0),
    packages: agents.packages,
    rules: false,
    foundation: agents.foundation,
    structure: agents.structure,
    mep: agents.mep,
    architecture: agents.architecture,
    boq,
    dryCost: agents.dryCost,
    memory: false,
    share: false,
    revisions: Boolean(revision?.working?.baseRevisionId && !revision.working.changed),
  }
}
