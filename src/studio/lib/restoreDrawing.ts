import { studioAuthHeaders } from './api'
import { flushPersist } from './projectLibrary'
import { drawingNameKey, studioHasDrawing } from './restoreDrawingCore'
import { useAppStore } from '../store'

export { drawingNameKey, studioHasDrawing } from './restoreDrawingCore'

async function addPdfIfMissing(name: string, blob: Blob) {
  const docs = useAppStore.getState().documents
  if (studioHasDrawing(docs, name)) return
  const match = docs.find((doc) => [doc.name, doc.sourceName, doc.file?.name].some((value) => drawingNameKey(value) === drawingNameKey(name)))
  const file = new File([blob], name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`, { type: 'application/pdf' })
  if (match) useAppStore.getState().replaceDocumentFile(match.id, file)
  else await useAppStore.getState().addClientFiles([file], [{ name: name.replace(/\.pdf$/i, ''), category: 'drawing' }], { waitForRead: false })
}

async function restoreQuoteDrawing(projectNumber: number, headers: Record<string, string>) {
  const listRes = await fetch('/api/quotes', { headers })
  if (!listRes.ok) return
  const rows = (await listRes.json()) as Array<{
    id: string
    projectId: number | null
    drawingName: string | null
    hasDrawing: boolean
  }>
  const quote = rows.find((row) => row.projectId === projectNumber && row.hasDrawing && row.drawingName)
  const name = quote?.drawingName
  if (!quote || !name || !name.toLowerCase().endsWith('.pdf')) return
  if (studioHasDrawing(useAppStore.getState().documents, name)) return
  const fileRes = await fetch(`/api/quotes/${quote.id}/files/drawing`, { headers })
  if (!fileRes.ok) return
  await addPdfIfMissing(name, await fileRes.blob())
}

async function restoreProjectDrawings(projectNumber: number, headers: Record<string, string>) {
  const listRes = await fetch(`/api/documents/${projectNumber}?category=DRAWINGS`, { headers })
  if (!listRes.ok) return
  const body = (await listRes.json()) as { documents?: Array<{ id: string; name?: string; originalFilename?: string; mimeType?: string }> }
  for (const doc of body.documents ?? []) {
    const name = doc.originalFilename || doc.name || ''
    const pdf = doc.mimeType === 'application/pdf' || name.toLowerCase().endsWith('.pdf')
    if (!pdf || !name) continue
    if (studioHasDrawing(useAppStore.getState().documents, name)) continue
    const metaRes = await fetch(`/api/documents/${projectNumber}/${doc.id}/download`, { headers })
    if (!metaRes.ok) continue
    const meta = (await metaRes.json()) as { url?: string }
    if (!meta.url) continue
    const fileRes = await fetch(meta.url)
    if (!fileRes.ok) {
      useAppStore.setState({ drawingsRestoreError: `Could not load the stored drawing “${name}”.` })
      continue
    }
    await addPdfIfMissing(name, await fileRes.blob())
  }
}

/** Put stored request or project drawing PDFs back into Documents without adding a second copy. */
export async function restoreMissingDrawings(studioId: string) {
  const projectNumber = Number(/^p(\d+)$/.exec(studioId)?.[1])
  if (!projectNumber) return
  const headers = studioAuthHeaders()
  useAppStore.setState({ drawingsRestoreError: null })
  await restoreQuoteDrawing(projectNumber, headers)
  await restoreProjectDrawings(projectNumber, headers)
  if (!useAppStore.getState().documents.some((doc) => (doc.file?.size ?? 0) > 0)) {
    await restoreQuoteDrawing(projectNumber, headers)
    await restoreProjectDrawings(projectNumber, headers)
  }
  if (!useAppStore.getState().documents.some((doc) => (doc.file?.size ?? 0) > 0) && !useAppStore.getState().drawingsRestoreError) {
    const listRes = await fetch(`/api/documents/${projectNumber}?category=DRAWINGS`, { headers }).catch(() => null)
    const body = listRes?.ok ? ((await listRes.json()) as { documents?: unknown[] }) : null
    if ((body?.documents?.length ?? 0) > 0) {
      useAppStore.setState({ drawingsRestoreError: 'A drawing is stored on this project, but it is not in Documents yet.' })
    }
  }
  await flushPersist().catch(() => undefined)
}
