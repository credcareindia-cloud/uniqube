import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { apiFetch } from '@/studio/lib/api'
import type { Project } from '@/services/api'
import { ESTIMATION_SYSTEMS, type EstimationSystemId } from '@/estimation/systems'
import {
  estimationSystemsForProduct,
  productById,
  productNeedsEngineerInput,
  type ProductId,
} from '@/products'

const REQUEST_CTX_KEY = 'uq-estimate-request-id'

export type SystemSellSummary = {
  sellTotal: number | null
  updatedAt: string | null
  saved: boolean
  draft: boolean
  supported: boolean
  revisionLabel: string | null
}

export type ProjectEstimationSnapshot = {
  systems: EstimationSystemId[]
  bySystem: Partial<Record<EstimationSystemId, SystemSellSummary>>
  studioActive: boolean
  quoteRequestId: string | null
}

export function estimationSystemIds(value: unknown): EstimationSystemId[] {
  if (!Array.isArray(value)) return []
  const allowed = new Set(ESTIMATION_SYSTEMS.map((s) => s.id))
  return value.filter((id): id is EstimationSystemId => typeof id === 'string' && allowed.has(id as EstimationSystemId))
}

export function readRequestEstimateContext(): string | null {
  if (typeof window === 'undefined') return null
  const fromUrl = new URLSearchParams(window.location.search).get('request')
  if (fromUrl && fromUrl.length > 0) return fromUrl
  const id = sessionStorage.getItem(REQUEST_CTX_KEY)
  return id && id.length > 0 ? id : null
}

export function setRequestEstimateContext(quoteId: string) {
  sessionStorage.setItem(REQUEST_CTX_KEY, quoteId)
}

export function clearRequestEstimateContext() {
  sessionStorage.removeItem(REQUEST_CTX_KEY)
}

export function withRequestQuery(path: string, quoteId?: string | null): string {
  const id = quoteId ?? readRequestEstimateContext()
  if (!id) return path
  const join = path.includes('?') ? '&' : '?'
  return `${path}${join}request=${encodeURIComponent(id)}`
}

/** Paths into an estimate for this system. */
export function openEstimatePath(projectId: string | number, system: EstimationSystemId, quoteId?: string | null): string {
  const card = ESTIMATION_SYSTEMS.find((s) => s.id === system)
  const path = card ? card.estimatePath(String(projectId)) : `/projects/${projectId}/estimate`
  return withRequestQuery(path, quoteId)
}

export function requestEstimateHubPath(quoteId: string) {
  return `/estimation/requests/${quoteId}`
}

/** Next estimate screen after a request already has a product and a project. */
export function estimateEntryPath(input: {
  projectId: string | number
  product?: string | null
  quoteId?: string | null
}): string {
  const projectId = String(input.projectId)
  const product = productById(input.product)?.id ?? null
  const quoteId = input.quoteId ?? null
  if (!product) return quoteId ? requestEstimateHubPath(quoteId) : `/projects/${projectId}`
  if (productNeedsEngineerInput(product)) {
    return withRequestQuery(`/projects/${projectId}/estimate/offering`, quoteId)
  }
  const systems = estimationSystemsForProduct(product)
  if (systems.length === 1) return openEstimatePath(projectId, systems[0], quoteId)
  return quoteId ? requestEstimateHubPath(quoteId) : `/projects/${projectId}`
}

export function productHasSingleEstimatePath(product: ProductId | null): boolean {
  return Boolean(product && estimationSystemsForProduct(product).length === 1)
}

export function systemShortLabel(system: EstimationSystemId): string {
  const row = ESTIMATION_SYSTEMS.find((s) => s.id === system)
  if (!row) return system
  if (system === 'hybrid') return 'Hybrid'
  if (system === 'pods') return 'Pods'
  if (system === 'precast') return 'Precast'
  return 'LGS'
}

export function systemStatusLabel(summary: SystemSellSummary | undefined, system: EstimationSystemId): string {
  if (!summary) return 'Not started'
  if (system === 'lgs') {
    if (summary.revisionLabel) return summary.draft ? `${summary.revisionLabel} · edited` : summary.revisionLabel
    return 'Unsaved draft'
  }
  if (summary.saved && summary.supported) return 'Saved'
  if (summary.saved) return 'Saved draft'
  return 'Unsaved draft'
}

function quoteIdFromMeta(meta: Record<string, unknown>): string | null {
  return typeof meta.quoteRequestId === 'string' && meta.quoteRequestId ? meta.quoteRequestId : null
}

function supportedSell(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export async function registerEstimationSystem(projectId: string | number, system: EstimationSystemId) {
  const id = String(projectId)
  const response = await authenticatedFetch(`projects/${id}`)
  if (!response.ok) throw new Error('Could not load the project')
  const project = (await response.json()) as Project
  const meta = project.metadata && typeof project.metadata === 'object' ? project.metadata : {}
  const current = estimationSystemIds(meta.estimationSystems)
  if (current.includes(system)) return
  const estimationSystems = [...current, system]
  const existingPrimary = estimationSystemIds(meta.primaryEstimationSystem ? [meta.primaryEstimationSystem] : [])[0]
  const primary = existingPrimary ?? system
  const put = await authenticatedFetch(`projects/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ metadata: { ...meta, estimationSystems, primaryEstimationSystem: primary } }),
  })
  if (!put.ok) {
    const body = await put.json().catch(() => ({}))
    throw new Error(typeof body.message === 'string' ? body.message : 'Could not register this estimate system')
  }
}

export async function loadProjectEstimationSnapshot(projectId: string | number): Promise<ProjectEstimationSnapshot> {
  const id = String(projectId)
  const ws = `p${id}`
  const [projectRes, versionRes, systemsRes, snapshotRes, revisionsRes] = await Promise.all([
    authenticatedFetch(`projects/${id}`),
    apiFetch(`/api/projects/${ws}/version`).catch(() => null),
    apiFetch(`/api/projects/${ws}/system-estimates`).catch(() => null),
    apiFetch(`/api/projects/${ws}/snapshot`).catch(() => null),
    apiFetch(`/api/projects/${ws}/revisions`).catch(() => null),
  ])

  let metaSystems: EstimationSystemId[] = []
  let quoteRequestId: string | null = null
  if (projectRes.ok) {
    const project = (await projectRes.json()) as Project
    const meta = project.metadata && typeof project.metadata === 'object' ? (project.metadata as Record<string, unknown>) : {}
    metaSystems = estimationSystemIds(meta.estimationSystems)
    quoteRequestId = quoteIdFromMeta(meta)
  }

  let studioActive = false
  if (versionRes?.ok) {
    const version = (await versionRes.json()) as { version?: number }
    studioActive = Number(version.version) > 0
  }

  let lgsSell: number | null = null
  let lgsUpdatedAt: string | null = null
  if (snapshotRes?.ok) {
    const snapshot = (await snapshotRes.json()) as {
      computedAt?: string
      data?: { estimate?: { sellRounded?: number; sellTotal?: number } }
    } | null
    lgsSell = supportedSell(snapshot?.data?.estimate?.sellTotal ?? snapshot?.data?.estimate?.sellRounded)
    lgsUpdatedAt = snapshot?.computedAt ?? null
  }

  let revisionLabel: string | null = null
  let revisionEdited = false
  if (revisionsRes?.ok) {
    const revisions = (await revisionsRes.json()) as { working?: { baseLabel?: string | null; changed?: boolean } | null }
    revisionLabel = revisions.working?.baseLabel ?? null
    revisionEdited = Boolean(revisions.working?.changed)
  }

  const bySystem: ProjectEstimationSnapshot['bySystem'] = {}
  if (systemsRes?.ok) {
    const payload = (await systemsRes.json()) as {
      estimates?: Array<{
        system: EstimationSystemId
        saved: boolean
        supported?: boolean
        result?: { sellTotal?: number } | null
        updatedAt?: string | null
      }>
    }
    for (const row of payload.estimates ?? []) {
      if (!row.system || row.system === 'lgs') continue
      const sellTotal = row.saved && row.supported !== false ? supportedSell(row.result?.sellTotal) : null
      bySystem[row.system] = {
        saved: Boolean(row.saved),
        draft: !row.saved,
        supported: sellTotal != null,
        sellTotal,
        updatedAt: row.updatedAt ?? null,
        revisionLabel: null,
      }
    }
  }

  if (studioActive || lgsSell != null || metaSystems.includes('lgs')) {
    bySystem.lgs = {
      saved: Boolean(revisionLabel),
      draft: !revisionLabel || revisionEdited,
      supported: lgsSell != null,
      sellTotal: lgsSell,
      updatedAt: lgsUpdatedAt,
      revisionLabel,
    }
  }

  const systems = new Set<EstimationSystemId>(metaSystems)
  if (studioActive) systems.add('lgs')
  for (const key of Object.keys(bySystem) as EstimationSystemId[]) {
    if (bySystem[key]?.saved) systems.add(key)
  }

  for (const system of systems) {
    if (bySystem[system]) continue
    bySystem[system] = {
      saved: false,
      draft: true,
      supported: false,
      sellTotal: null,
      updatedAt: null,
      revisionLabel: null,
    }
  }

  return { systems: [...systems], bySystem, studioActive, quoteRequestId }
}

export function projectOnSystemList(snapshot: ProjectEstimationSnapshot, system: EstimationSystemId): boolean {
  return snapshot.systems.includes(system)
}
