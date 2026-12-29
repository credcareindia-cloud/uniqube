/**
 * Estimate revisions (R0, R1 …), kept on the server like commits. The live estimate is the working
 * copy; a revision freezes its lines, rates, measurements, engine results, totals and drawings.
 */
import { useEffect, useState } from 'react'
import { apiFetch, apiJson } from './api'
import { onSaved } from './projectLibrary'

export type RevisionReason = 'new_drawings' | 'client_change' | 'engineering' | 'pricing' | 'offer_issued' | 'checkpoint' | 'auto' | 'fresh_start'

/** Reasons a person picks when saving. The others are set by UniQube. */
export const SAVE_REASONS: Array<{ id: RevisionReason; label: string }> = [
  { id: 'new_drawings', label: 'New drawings or revision from client' },
  { id: 'client_change', label: 'Client change of scope' },
  { id: 'engineering', label: 'Engineering change' },
  { id: 'pricing', label: 'Pricing update' },
  { id: 'checkpoint', label: 'Checkpoint' },
]

export interface RevisionTotals {
  currency: string
  calculated: boolean
  calculatedForThisVersion: boolean
  sell: number | null
  direct: number | null
  perSqft: number | null
  gfaM2: number | null
  boq: Array<{ system: string; label: string; amount: number | null }>
  offerReady: boolean | null
  blockers: number | null
  client: string | null
  lines: number
  unconfirmedLines: number
  unpricedLines: number
  measurements: number
  documents: Array<{ id: string; name: string; category: string | null; pages: number | null }>
  engines: Record<string, { ran: boolean; approved?: boolean }>
}

export interface Revision {
  id: string
  number: number
  label: string
  title: string
  reason: RevisionReason
  reasonLabel: string
  notes: string
  parentId: string | null
  author: string
  via: 'app' | 'mcp'
  createdAt: string
  summary: RevisionTotals
  offers: Array<{ id: string; label: string; status: string }>
}

export interface WorkingStatus {
  baseRevisionId: string | null
  baseLabel: string | null
  changed: boolean
  documentsAdded: Array<{ id: string; name: string }>
  documentsRemoved: Array<{ id: string; name: string }>
  summary: RevisionTotals
}

export interface RevisionDetail extends Revision {
  projectContext: Record<string, unknown>
  lines: Array<{ id: string; tag: string; system: string; type: string; floor: number | null; quantity: number | null; unit: string; unitPrice: number | null; amount: number | null; confirmed: boolean; source: string }>
  fileIds: string[]
}

type Delta = { from: number | null; to: number | null; change: number | null }
type Capped<T> = { count: number; items: T[] }
type DiffLine = { id: string; tag: string; system: string; type: string; quantity: number | null; unit: string; unitPrice: number | null; amount: number | null }

export interface RevisionDiff {
  from: string
  to: string
  currency: string
  totals: Record<'sell' | 'direct' | 'perSqft' | 'gfaM2' | 'lines' | 'measurements', Delta>
  figuresComparable: boolean
  boq: Array<{ system: string; label: string } & Delta>
  lines: {
    added: Capped<DiffLine>
    removed: Capped<DiffLine>
    changed: Capped<{ id: string; tag: string; system: string; type: string; changes: Record<string, { from: unknown; to: unknown }> } & Delta>
  }
  rates: Capped<{ id: string; name: string; unit: string; from: number | null; to: number | null; status?: string | null; statusFrom?: string | null }>
  documents: { added: Array<{ id: string; name: string }>; removed: Array<{ id: string; name: string }> }
  projectInfo: Capped<{ field: string; from: unknown; to: unknown }>
  engines: Array<{ engine: string; before: { ranAt: string | null; approvedAt: string | null } | null; after: { ranAt: string | null; approvedAt: string | null } | null }>
}

const base = (projectId: string) => `/api/projects/${projectId}/revisions`

export const listRevisions = (projectId: string) => apiJson<{ working: WorkingStatus | null; revisions: Revision[] }>(base(projectId))

export const saveRevision = (projectId: string, input: { title: string; reason: RevisionReason; notes: string }) =>
  apiJson<Revision>(base(projectId), { method: 'POST', body: JSON.stringify(input) })

export const revisionDetail = (projectId: string, id: string) => apiJson<RevisionDetail>(`${base(projectId)}/${id}`)

export const compareRevisions = (projectId: string, from: string, to: string) =>
  apiJson<RevisionDiff>(`${base(projectId)}/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)

export const restoreRevision = (projectId: string, id: string) =>
  apiJson<{ version: number; restored: Revision; checkpoint: Revision | null }>(`${base(projectId)}/${id}/restore`, { method: 'POST' })

export const startFreshEstimate = (projectId: string, keepDocuments: boolean) =>
  apiJson<{ version: number; checkpoint: Revision | null }>(`${base(projectId)}/fresh`, { method: 'POST', body: JSON.stringify({ keepDocuments }) })

export async function openRevisionDrawing(projectId: string, revisionId: string, docId: string) {
  const tab = window.open('', '_blank')
  const res = await apiFetch(`${base(projectId)}/${revisionId}/files/${docId}`)
  if (!res.ok) {
    tab?.close()
    throw new Error('This drawing was not kept with the revision.')
  }
  const url = URL.createObjectURL(new Blob([await res.blob()], { type: 'application/pdf' }))
  if (tab) tab.location.href = url
  else window.location.assign(url)
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function money(value: number | null | undefined, currency = 'AED'): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${currency} ${Math.round(value).toLocaleString()}`
}

export function signed(value: number | null | undefined, currency?: string): string {
  if (value == null || !Number.isFinite(value) || value === 0) return value === 0 ? '0' : '—'
  const text = currency ? money(Math.abs(value), currency) : Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 2 })
  return `${value > 0 ? '+' : '−'}${text}`
}

// ——— shared working-copy status for the header badge, the rail tick and the page ———

type Status = { projectId: string; working: WorkingStatus | null; count: number } | null

let current: Status = null
let loading: string | null = null
const listeners = new Set<(status: Status) => void>()

export async function refreshRevisionStatus(projectId: string) {
  if (loading === projectId) return
  loading = projectId
  try {
    const data = await listRevisions(projectId)
    current = { projectId, working: data.working, count: data.revisions.length }
    for (const listener of listeners) listener(current)
  } catch {
    /* keep the last known status */
  } finally {
    loading = null
  }
}

export function useRevisionStatus(projectId: string | null): Status {
  const [status, setStatus] = useState<Status>(current?.projectId === projectId ? current : null)
  useEffect(() => {
    if (!projectId) return
    const listener = (next: Status) => setStatus(next?.projectId === projectId ? next : null)
    listeners.add(listener)
    void refreshRevisionStatus(projectId)
    let timer: number | null = null
    const offSaved = onSaved(() => {
      if (timer != null) window.clearTimeout(timer)
      timer = window.setTimeout(() => void refreshRevisionStatus(projectId), 2500)
    })
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshRevisionStatus(projectId)
    }, 30_000)
    return () => {
      listeners.delete(listener)
      offSaved()
      window.clearInterval(poll)
      if (timer != null) window.clearTimeout(timer)
    }
  }, [projectId])
  return status
}
