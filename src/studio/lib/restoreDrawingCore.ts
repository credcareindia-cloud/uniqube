type RestoreDoc = { name?: string; sourceName?: string; file?: { name?: string; size?: number } | null }

export function drawingNameKey(name: string | null | undefined): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\.pdf$/i, '')
}

export function studioHasDrawing(docs: RestoreDoc[], name: string): boolean {
  const key = drawingNameKey(name)
  if (!key) return false
  return docs.some((doc) => {
    const names = [doc.name, doc.sourceName, doc.file?.name]
    return names.some((value) => drawingNameKey(value) === key) && (doc.file?.size ?? 0) > 0
  })
}
