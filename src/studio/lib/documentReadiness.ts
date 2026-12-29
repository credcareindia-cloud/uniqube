import type { ClientDocument } from '../types'

export type DocumentReadiness = 'missing' | 'reading' | 'error' | 'read' | 'reviewed'

type ReadinessDoc = Pick<ClientDocument, 'status' | 'category'> & { analysis?: ClientDocument['analysis'] }

function isDrawing(doc: ReadinessDoc): boolean {
  return doc.category === 'drawing' || !doc.category
}

function isIncomplete(doc: ReadinessDoc): boolean {
  if (doc.status !== 'ready') return doc.status !== 'error'
  return doc.analysis == null
}

export function documentReadiness(docs: ReadinessDoc[], reviewed = false): {
  status: DocumentReadiness
  drawings: number
  read: number
  label: string
} {
  const drawings = docs.filter(isDrawing)
  const read = docs.filter((doc) => doc.status === 'ready' && !isIncomplete(doc)).length
  if (!docs.length) return { status: 'missing', drawings: 0, read: 0, label: 'No documents attached' }
  if (!drawings.length) return { status: 'missing', drawings: 0, read, label: 'No drawings attached' }
  if (docs.some((doc) => doc.status !== 'ready' && doc.status !== 'error') || docs.some(isIncomplete)) {
    return { status: 'reading', drawings: drawings.length, read, label: 'Documents still reading or incomplete' }
  }
  if (docs.some((doc) => doc.status === 'error')) {
    return { status: 'error', drawings: drawings.length, read, label: 'A document failed to read' }
  }
  if (reviewed && read === docs.length && drawings.every((doc) => doc.status === 'ready' && !isIncomplete(doc))) {
    return { status: 'reviewed', drawings: drawings.length, read, label: 'Documents read and reviewed' }
  }
  return { status: 'read', drawings: drawings.length, read, label: `${read} document${read === 1 ? '' : 's'} read, not yet reviewed` }
}

export function documentsReadyForOffer(docs: ReadinessDoc[]): boolean {
  const status = documentReadiness(docs).status
  return status === 'read' || status === 'reviewed'
}

export function requestStamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
