/** Project memory, team questions, kept files, offer drafts and the activity trail, shared with AI agents. */
import { apiFetch, apiJson } from './api'
import type { OfferDraftContent } from './quotation'

export type MemoryKind = 'fact' | 'decision' | 'assumption' | 'risk' | 'client_input' | 'instruction' | 'question'
export type Importance = 'low' | 'normal' | 'high' | 'critical'
export type Via = 'app' | 'mcp'

export const MEMORY_KIND_LABEL: Record<MemoryKind, string> = {
  fact: 'Fact',
  decision: 'Decision',
  assumption: 'Assumption',
  risk: 'Risk',
  client_input: 'Client input',
  instruction: 'Instruction',
  question: 'Question',
}

export interface MemoryItem {
  id: string
  kind: MemoryKind
  title: string
  body: string
  importance: Importance
  pinned: boolean
  status: 'open' | 'resolved'
  answer: string | null
  answeredBy: string | null
  answeredAt: string | null
  author: string
  via: Via
  archived: boolean
  createdAt: string
  updatedAt: string
}

export const ATTACHMENT_CATEGORY_LABEL = {
  drawing: 'Drawing',
  specification: 'Specification',
  supplier_quote: 'Supplier quote',
  calculation: 'Calculation',
  correspondence: 'Correspondence',
  site: 'Site',
  other: 'Other',
} as const

export type AttachmentCategory = keyof typeof ATTACHMENT_CATEGORY_LABEL

export interface Attachment {
  id: string
  name: string
  mimeType: string
  size: number
  category: AttachmentCategory
  remarks: string
  author: string
  via: Via
  createdAt: string
}

export interface OfferDraft {
  id: string
  label: string
  status: 'draft' | 'issued' | 'superseded'
  content: OfferDraftContent & { notes?: string }
  totals: { currency?: string; sellRounded?: number | null; gateReady?: boolean | null } | null
  snapshotVersion: number | null
  /** Revision saved when the offer was issued, e.g. R2. */
  revisionLabel: string | null
  author: string
  via: Via
  issuedBy: string | null
  issuedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ActivityItem {
  id: number
  actor: string
  via: Via
  action: string
  summary: string
  at: string
}

const base = (projectId: string) => `/api/projects/${projectId}`

export const listMemory = (projectId: string) => apiJson<MemoryItem[]>(`${base(projectId)}/memory`)

export const addMemory = (projectId: string, input: { kind: MemoryKind; title: string; body?: string; importance?: Importance; pinned?: boolean }) =>
  apiJson<MemoryItem>(`${base(projectId)}/memory`, { method: 'POST', body: JSON.stringify(input) })

export const updateMemory = (
  projectId: string,
  id: string,
  patch: Partial<Pick<MemoryItem, 'title' | 'body' | 'importance' | 'pinned' | 'archived' | 'status'>> & { answer?: string },
) => apiJson<MemoryItem>(`${base(projectId)}/memory/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })

export const listAttachments = (projectId: string) => apiJson<Attachment[]>(`${base(projectId)}/attachments`)

export async function uploadAttachment(projectId: string, file: File, category: AttachmentCategory, remarks: string): Promise<Attachment> {
  const query = new URLSearchParams({ name: file.name, category, remarks })
  const res = await apiFetch(`${base(projectId)}/attachments?${query}`, {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  })
  const body = (await res.json().catch(() => null)) as (Attachment & { error?: string }) | null
  if (!res.ok || !body) throw new Error(body?.error || 'Could not store the file')
  return body
}

export async function openAttachment(projectId: string, file: Attachment) {
  const res = await apiFetch(`${base(projectId)}/attachments/${file.id}`)
  if (!res.ok) throw new Error('Could not open the file')
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export const deleteAttachment = (projectId: string, id: string) => apiJson(`${base(projectId)}/attachments/${id}`, { method: 'DELETE' })

export const listOffers = (projectId: string) => apiJson<OfferDraft[]>(`${base(projectId)}/offers`)

export const updateOffer = (projectId: string, id: string, patch: { status?: OfferDraft['status']; refreshTotals?: boolean }) =>
  apiJson<OfferDraft>(`${base(projectId)}/offers/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })

export const deleteOffer = (projectId: string, id: string) => apiJson(`${base(projectId)}/offers/${id}`, { method: 'DELETE' })

export const listActivity = (projectId: string, limit = 60) => apiJson<ActivityItem[]>(`${base(projectId)}/activity?limit=${limit}`)

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(ms)) return ''
  const min = Math.round(ms / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} d ago`
  return new Date(iso).toLocaleDateString()
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
