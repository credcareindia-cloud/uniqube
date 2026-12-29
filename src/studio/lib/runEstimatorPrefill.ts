/**
 * Read drawing sheets and project metadata, then prefill empty estimator fields.
 * Does not overwrite typed values or treat usual defaults as verified.
 */
import { useEffect } from 'react'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { useAppStore } from '../store'
import type { ClientDocument } from '../types'
import { readSchedule } from './architecture/openings'
import { sheetSummary } from './geometryCore'
import {
  applyEstimatorPrefill,
  fillAssumedInputs,
  mergeSheetFacts,
  type DrawingFacts,
  type ProjectPrefillMeta,
  type SheetFact,
} from './estimatorPrefill'

async function projectMeta(studioId: string): Promise<ProjectPrefillMeta> {
  const projectNumber = Number(/^p(\d+)$/.exec(studioId)?.[1])
  if (!projectNumber) return {}
  try {
    const response = await authenticatedFetch(`projects/${projectNumber}`)
    if (!response.ok) return {}
    const project = (await response.json()) as { metadata?: { client?: unknown; location?: unknown }; name?: unknown }
    return {
      client: typeof project.metadata?.client === 'string' ? project.metadata.client : null,
      location: typeof project.metadata?.location === 'string' ? project.metadata.location : null,
      name: typeof project.name === 'string' ? project.name : null,
    }
  } catch {
    return {}
  }
}

export async function collectDrawingFacts(documents = useAppStore.getState().documents): Promise<DrawingFacts> {
  const { getPageGeometry } = await import('./geometry')
  const units = useAppStore.getState().projectContext.units
  const sheets: SheetFact[] = []
  for (const doc of documents.filter((item): item is ClientDocument => item.status === 'ready' && !!item.analysis)) {
    for (let pageNumber = 1; pageNumber <= (doc.analysis?.pageCount ?? 0); pageNumber++) {
      const geo = await getPageGeometry(doc, pageNumber, units).catch(() => null)
      if (!geo) {
        const text = doc.analysis?.pages.find((page) => page.pageNumber === pageNumber)?.ocrText
        if (text) {
          sheets.push({
            drawingNo: null,
            title: null,
            project: [],
            levels: [],
            statedAreas: [],
            texts: text.split(/\n+/).map((line) => ({ text: line })),
            schedule: [],
            pageNumber,
            fileName: doc.name,
          })
        }
        continue
      }
      const sheet = sheetSummary(geo)
      sheets.push({
        drawingNo: sheet.drawingNo,
        title: sheet.title,
        project: sheet.project,
        levels: sheet.levels,
        statedAreas: sheet.statedAreas,
        texts: geo.texts,
        schedule: readSchedule(geo.texts),
        pageNumber,
        fileName: doc.name,
        scaleNotes: sheet.scaleNotes,
      })
    }
  }
  return mergeSheetFacts(sheets)
}

let running: Promise<void> | null = null

export async function runEstimatorPrefill(projectId: string) {
  if (running) return running
  running = (async () => {
    const store = useAppStore.getState()
    if (store.projectId !== projectId) return
    const ready = store.documents.some((doc) => doc.status === 'ready' && doc.analysis)
    const facts = ready ? await collectDrawingFacts(store.documents) : store.projectContext.drawingFacts ?? null
    if (useAppStore.getState().projectId !== projectId) return
    const meta = await projectMeta(projectId)
    if (useAppStore.getState().projectId !== projectId) return
    const before = useAppStore.getState().projectContext
    const prefilled = applyEstimatorPrefill(before, facts, meta)
    const filled = fillAssumedInputs(prefilled)
    const heightChanged = before.floors.some((floor, i) => floor.heightMm !== filled.ctx.floors[i]?.heightMm)
    const inputsChanged = JSON.stringify(before.jobInputs) !== JSON.stringify(filled.ctx.jobInputs)
    const identityChanged = before.client !== filled.ctx.client || before.location !== filled.ctx.location || before.description !== filled.ctx.description
    const factsChanged = JSON.stringify(before.drawingFacts ?? null) !== JSON.stringify(filled.ctx.drawingFacts ?? null)
    const sourcesChanged = JSON.stringify(before.inputSources ?? {}) !== JSON.stringify(filled.ctx.inputSources ?? {})
    const assumedChanged = JSON.stringify(before.measured?.assumed ?? []) !== JSON.stringify(filled.assumed)
    if (!heightChanged && !inputsChanged && !identityChanged && !factsChanged && !sourcesChanged && !assumedChanged) return
    useAppStore.getState().setProjectContext({
      client: filled.ctx.client,
      location: filled.ctx.location,
      description: filled.ctx.description,
      floors: filled.ctx.floors,
      jobInputs: filled.ctx.jobInputs,
      inputSources: filled.ctx.inputSources,
      drawingFacts: filled.ctx.drawingFacts,
      measured: filled.ctx.measured
        ? { ...filled.ctx.measured, assumed: filled.assumed }
        : before.measured
          ? { ...before.measured, assumed: filled.assumed }
          : before.measured,
    })
    if ((heightChanged || inputsChanged) && before.measured?.rulesVersion && !before.rerun) {
      useAppStore.getState().setProjectContext({ rerun: true })
    }
  })().finally(() => {
    running = null
  })
  return running
}

export function useEstimatorPrefill(projectId: string | null) {
  const documents = useAppStore((s) => s.documents)
  const ready = documents.filter((doc) => doc.status === 'ready' && doc.analysis).map((doc) => doc.id).sort().join()
  const reading = documents.some((doc) => doc.status === 'reading')
  useEffect(() => {
    if (!projectId || reading) return
    void runEstimatorPrefill(projectId)
  }, [projectId, ready, reading])
}
