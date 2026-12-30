import { readDesign, type Design } from './model'

/** Designs are kept in this browser. Use the design file or a project to move one elsewhere. */
const PREFIX = 'uq-design:'

export type DesignSummary = { id: string; name: string; product: Design['product']; items: number; levels: number; updatedAt: number }

export function saveDesign(design: Design): boolean {
  try {
    localStorage.setItem(PREFIX + design.id, JSON.stringify(design))
    return true
  } catch {
    return false
  }
}

export function openDesign(id: string): Design | null {
  try {
    const raw = localStorage.getItem(PREFIX + id)
    return raw ? readDesign(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function deleteDesign(id: string) {
  const drawings = openDesign(id)?.drawings ?? []
  localStorage.removeItem(PREFIX + id)
  localStorage.removeItem(CHAT + id)
  if (drawings.length) void import('./pdf/files').then((files) => files.forgetFiles(drawings.map((row) => row.id)))
}

/* The talk with UniQube AI about a design, kept beside it. */

const CHAT = 'uq-design-chat:'
export function readChat<T>(id: string): T[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(CHAT + id) ?? '[]')
    return Array.isArray(rows) ? (rows as T[]) : []
  } catch {
    return []
  }
}
export function saveChat(id: string, messages: unknown[]) {
  try {
    if (messages.length) localStorage.setItem(CHAT + id, JSON.stringify(messages))
    else localStorage.removeItem(CHAT + id)
  } catch {
    // The design matters more than its chat: leave the room to it.
    localStorage.removeItem(CHAT + id)
  }
}

export function listDesigns(): DesignSummary[] {
  const rows: DesignSummary[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key?.startsWith(PREFIX)) continue
    const design = openDesign(key.slice(PREFIX.length))
    if (design) rows.push({ id: design.id, name: design.name, product: design.product, items: design.items.length, levels: design.levels.length, updatedAt: design.updatedAt })
  }
  return rows.sort((x, y) => y.updatedAt - x.updatedAt)
}

export function download(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const fileName = (name: string) => name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Design'
