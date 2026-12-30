import { loadPdf } from '@/studio/lib/pdfAnalyze'
import type { Drawing } from '../model'

/** The PDF behind each drawing stays in this browser. The design itself only remembers which page it was. */
export type PdfDoc = Awaited<ReturnType<typeof loadPdf>>

const NAME = 'uq-design-pdf'
const STORE = 'files'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

/** False when the browser has no room or no storage. The model still works, only the drawing under it is missing later. */
export async function keepFile(drawing: string, file: File): Promise<boolean> {
  documents.set(drawing, loadPdf(file).catch(() => null))
  try {
    await run('readwrite', (store) => store.put(file, drawing))
    return true
  } catch {
    return false
  }
}

export async function forgetFiles(drawings: string[]) {
  for (const id of drawings) {
    documents.delete(id)
    images.delete(id)
    await run('readwrite', (store) => store.delete(id)).catch(() => undefined)
  }
}

const documents = new Map<string, Promise<PdfDoc | null>>()
export function openDrawing(drawing: Drawing): Promise<PdfDoc | null> {
  let known = documents.get(drawing.id)
  if (!known) {
    known = run<File | undefined>('readonly', (store) => store.get(drawing.id) as IDBRequest<File | undefined>)
      .then((file) => (file ? loadPdf(file) : null))
      .catch(() => null)
    documents.set(drawing.id, known)
    // A file that is not there yet may arrive later, so only a found one is remembered.
    void known.then((found) => {
      if (!found) documents.delete(drawing.id)
    })
  }
  return known
}

/** Draws part of a page. `area` is in page points; the whole page when left out. */
export async function drawPage(pdf: PdfDoc, page: number, scale: number, area?: { x: number; y: number; width: number; height: number }): Promise<HTMLCanvasElement> {
  const sheet = await pdf.getPage(page)
  const whole = sheet.getViewport({ scale: 1 })
  const part = area ?? { x: 0, y: 0, width: whole.width, height: whole.height }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(part.width * scale))
  canvas.height = Math.max(1, Math.round(part.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser could not draw the page.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await sheet.render({ canvas, canvasContext: context, viewport: sheet.getViewport({ scale, offsetX: -part.x * scale, offsetY: -part.y * scale }) }).promise
  return canvas
}

const images = new Map<string, Promise<string | null>>()
/** The whole page as a picture to lay under the plan. */
export function drawingImage(drawing: Drawing): Promise<string | null> {
  let known = images.get(drawing.id)
  if (!known) {
    known = openDrawing(drawing)
      .then(async (pdf) => {
        if (!pdf) return null
        const canvas = await drawPage(pdf, drawing.page, Math.min(6, 4600 / Math.max(drawing.width, drawing.height)))
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        canvas.width = 0
        return blob ? URL.createObjectURL(blob) : null
      })
      .catch(() => null)
    images.set(drawing.id, known)
    void known.then((found) => {
      if (!found) images.delete(drawing.id)
    })
  }
  return known
}
