/**
 * Browser-side runner: picks the plan sheet(s), resolves the scale, runs the engine and persists
 * inputs, engineer overrides and the last result per project.
 */
import { pageScaleKey, useAppStore } from '../../store'
import { apiJson } from '../api'
import type { ClientDocument } from '../../types'
import { sheetSummary, type PageGeometry, type ScaleCandidate } from '../geometryCore'
import { findOpenings, wallsWithOpenings, type TextPage } from '../architecture/openings.ts'
import { DEFAULT_INPUTS, EMPTY_OVERRIDES, runFoundationEngine } from './engine.ts'
import type { EngineInputs, EngineResult, EngineerOverrides, LevelInfo } from './types.ts'

/** Raise this when a rule changes, so saved plans are measured again. */
export const FOUNDATION_RUN_VERSION = 4

export interface EngineState {
  inputs: EngineInputs
  overrides: EngineerOverrides
  /** fileId:pageNumber chosen as the ground-floor plan; null = auto. */
  planKey: string | null
  result: EngineResult | null
  /** What the result was measured with. See foundationRunKey. */
  runKey?: string
}

/** Everything that can change the foundation result. Same key, same result. */
export function foundationRunKey(state: EngineState): string {
  const { changeLog: _log, ...overrides } = state.overrides
  const sorted = (_key: string, value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value)
  const scales = Object.entries(useAppStore.getState().pageScales).map(([page, scale]) => [page, scale.mmPerPt])
  return JSON.stringify([FOUNDATION_RUN_VERSION, state.inputs, overrides, state.planKey, scales.sort()], sorted)
}

export const engineStorageKey = (projectId: string) => `uniqube-foundation-engine-${projectId}`

function freshEngineState(): EngineState {
  const floors = useAppStore.getState().projectContext.floors
  return { inputs: { ...DEFAULT_INPUTS, storeyCount: Math.max(1, floors.filter((f) => f.level >= 0).length || 1) }, overrides: { ...EMPTY_OVERRIDES }, planKey: null, result: null }
}

function withDefaults(parsed: Partial<EngineState>): EngineState {
  return {
    inputs: { ...DEFAULT_INPUTS, ...(parsed.inputs ?? {}) },
    overrides: { ...EMPTY_OVERRIDES, ...(parsed.overrides ?? {}) },
    planKey: parsed.planKey ?? null,
    result: parsed.result ?? null,
    runKey: parsed.runKey,
  }
}

export async function loadEngineState(projectId: string): Promise<EngineState> {
  // A failed read must not look like an empty project: the next run would save over real inputs.
  const remote = await apiJson<Partial<EngineState> | null>(`/api/projects/${projectId}/engine`)
  if (remote?.inputs) return withDefaults(remote)
  try {
    const raw = localStorage.getItem(engineStorageKey(projectId))
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EngineState>
      const state = withDefaults(parsed)
      void saveEngineState(projectId, state).then(() => localStorage.removeItem(engineStorageKey(projectId)))
      return state
    }
  } catch {
    /* ignore a broken local copy */
  }
  return freshEngineState()
}

export async function saveEngineState(projectId: string, state: EngineState) {
  await apiJson(`/api/projects/${projectId}/engine`, { method: 'PUT', body: JSON.stringify(state) })
  const { bumpSidebarMarks } = await import('../sidebarMarks')
  bumpSidebarMarks()
}

export interface PlanCandidate {
  key: string
  fileId: string
  fileName: string
  pageNumber: number
  drawingNo: string | null
  title: string | null
  kind: string
  dimensionCount: number
  autoScale: ScaleCandidate | null
}

/** Every plan-like sheet across the ready PDFs, best first. */
export async function listPlanCandidates(): Promise<PlanCandidate[]> {
  const projectId = useAppStore.getState().projectId
  if (projectId) {
    const { restoreMissingDrawings } = await import('../restoreDrawing')
    await restoreMissingDrawings(projectId)
  }
  const s = useAppStore.getState()
  const { getPageGeometry } = await import('../geometry')
  const out: PlanCandidate[] = []
  for (const doc of s.documents.filter((d): d is ClientDocument => d.status === 'ready' && !!d.analysis && !(/MEP/i.test(d.name) && !/ARCH/i.test(d.name)))) {
    for (let pageNumber = 1; pageNumber <= (doc.analysis?.pageCount ?? 0); pageNumber++) {
      const geo = await getPageGeometry(doc, pageNumber, s.projectContext.units)
      const sheet = sheetSummary(geo)
      if (sheet.kind !== 'plan' || !sheet.hasPlanRegion) continue
      out.push({
        key: `${doc.id}:${pageNumber}`,
        fileId: doc.id,
        fileName: doc.name,
        pageNumber,
        drawingNo: sheet.drawingNo,
        title: sheet.title,
        kind: sheet.kind,
        dimensionCount: sheet.dimensionCount,
        autoScale: geo.scaleCandidates.find((c) => c.method === 'auto') ?? null,
      })
    }
  }
  const groundish = (c: PlanCandidate) => /GROUND|LEVEL\s*0|\bGF\b|FOUNDATION/i.test(`${c.title ?? ''} ${c.drawingNo ?? ''}`)
  // A set can hold several ground-floor plans. The first sheet in the drawing set is the main building.
  return out.sort((a, b) => Number(groundish(b)) - Number(groundish(a)) || a.pageNumber - b.pageNumber || b.dimensionCount - a.dimensionCount)
}

/**
 * Scale for the plan itself. A sheet with inset details splits the vote, so the plan cluster can
 * sit under 0.6 confidence even when dozens of dimension strings agree. The cluster with the most
 * samples is the plan; a tight little cluster is a detail.
 */
function planScale(geo: PageGeometry): ScaleCandidate | null {
  const autos = geo.scaleCandidates.filter((c) => c.method === 'auto')
  if (!autos.length) return null
  const best = [...autos].sort((a, b) => b.samples - a.samples || b.confidence - a.confidence)[0]
  if (best.confidence >= 0.6) return best
  if (best.samples >= 12 && best.confidence >= 0.4) return best
  const agree = geo.dimensions.filter((d) => d.segment && d.valueMm > 0 && Math.abs(d.segment.len * best.mmPerPt - d.valueMm) / d.valueMm <= 0.05).length
  if (agree >= 8) return best
  return null
}

/** The written text of every sheet, to look for a door and window schedule. */
async function textPages(): Promise<TextPage[]> {
  const s = useAppStore.getState()
  const { getPageGeometry } = await import('../geometry')
  const pages: TextPage[] = []
  for (const doc of s.documents.filter((item) => item.status === 'ready' && item.analysis && !(/MEP/i.test(item.name) && !/ARCH/i.test(item.name)))) {
    for (let pageNumber = 1; pageNumber <= (doc.analysis?.pageCount ?? 0); pageNumber++) {
      const geo = await getPageGeometry(doc, pageNumber, s.projectContext.units).catch(() => null)
      if (geo) pages.push({ key: `${doc.id}:${pageNumber}`, sheet: sheetSummary(geo).drawingNo ?? `${doc.name}, page ${pageNumber}`, texts: geo.texts })
    }
  }
  return pages
}

export interface RunOutcome {
  result: EngineResult
  geo: PageGeometry
  plan: PlanCandidate
  planCount: number
}

export async function runEngineForProject(state: EngineState): Promise<RunOutcome> {
  const s = useAppStore.getState()
  const candidates = await listPlanCandidates()
  if (!candidates.length) {
    const docs = s.documents.filter((doc) => doc.status === 'ready' && doc.analysis)
    const scannedPages = docs.reduce((sum, doc) => sum + (doc.analysis?.scannedCount ?? 0) + (doc.analysis?.poorCount ?? 0), 0)
    const normalPages = docs.reduce((sum, doc) => sum + (doc.analysis?.normalCount ?? 0), 0)
    const imageOnly = docs.length > 0 && docs.every((doc) => (doc.analysis?.pageCount ?? 0) > 0 && (doc.analysis?.normalCount ?? 0) === 0)
    throw new Error(
      imageOnly || scannedPages > normalPages
        ? 'These PDFs are scanned images. Add a vector PDF exported from CAD, with selectable dimensions.'
        : 'No floor plan was found in the PDFs. Add a drawing with a dimensioned floor plan.',
    )
  }
  const plan = (state.planKey && candidates.find((c) => c.key === state.planKey)) || candidates[0]
  const doc = s.documents.find((d) => d.id === plan.fileId)
  if (!doc) throw new Error('The plan PDF is no longer in the project.')
  const { getPageGeometry } = await import('../geometry')
  const geo = await getPageGeometry(doc, plan.pageNumber, s.projectContext.units)
  const set = s.pageScales[pageScaleKey(doc.id, plan.pageNumber)]
  const scale: ScaleCandidate | null = set
    ? { mmPerPt: set.mmPerPt, label: set.label, method: set.method === 'stated' ? 'stated' : 'auto', confidence: set.confidence, samples: set.samples }
    : planScale(geo)
  if (!scale) throw new Error(`The scale could not be read on ${plan.drawingNo ?? plan.fileName} p${plan.pageNumber}. Open the drawing and set its scale.`)
  const sheet = sheetSummary(geo)
  const level: LevelInfo = {
    id: (sheet.drawingNo ?? `P${plan.pageNumber}`).replace(/[^A-Z0-9]/gi, ''),
    name: sheet.title ?? `Page ${plan.pageNumber}`,
    elevationMm: sheet.levels.find((l) => /GROUND|GF|FFL/i.test(l.label))?.mm ?? null,
    sourcePage: plan.pageNumber,
    fileId: doc.id,
    drawingNo: sheet.drawingNo,
  }
  const result = runFoundationEngine({ geo, scale, level, inputs: state.inputs, overrides: state.overrides, hasUpperLevels: candidates.length > 1 })
  const openings = findOpenings(result, await textPages())
  return { result: { ...result, openings, walls: wallsWithOpenings(result.walls, openings) }, geo, plan, planCount: candidates.length }
}
