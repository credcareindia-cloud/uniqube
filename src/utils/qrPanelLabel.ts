import { extractPanelMark } from './panelMark'

export interface QrLabelPanel {
  name?: string | null
  tag?: string | null
  objectType?: string | null
  metadata?: Record<string, unknown> | null
}

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * Revit/IFC element names look like "BIMSF-SSMA-S-3625162-54(58):1042546":
 * a family/type string ending in ":<Revit element id>". Those are internal codes,
 * not the panel name people read on site.
 */
export function isInternalElementCode(value: string | null | undefined): boolean {
  const v = clean(value)
  if (!v) return false
  return /:\s*\d+\s*$/.test(v) || /^BIMSF[-_]/i.test(v)
}

/**
 * Text printed next to the QR code on a panel sticker.
 * Prefers the real panel name (BIMSF panel mark such as LB1001, or a renamed
 * panel name). Falls back to the raw element name/tag only when the panel has
 * no real panel name.
 */
export function resolveQrPanelLabel(
  panel: QrLabelPanel | null | undefined,
  fallback?: QrLabelPanel | null,
  preferredMark?: string | null,
): string {
  const sources = [panel, fallback].filter(Boolean) as QrLabelPanel[]
  const names = sources.map((p) => clean(p.name)).filter(Boolean)
  const tags = sources.map((p) => clean(p.tag)).filter(Boolean)

  // A panel renamed by a user (or already collapsed to its BIMSF mark) keeps that name.
  const realName = names.find((n) => !isInternalElementCode(n))
  if (realName) return realName

  const preferred = clean(preferredMark)
  if (preferred && !isInternalElementCode(preferred)) return preferred

  for (const p of sources) {
    const mark = extractPanelMark(p)
    if (mark && !isInternalElementCode(mark)) return mark
  }

  for (const p of sources) {
    const meta = (p.metadata || {}) as Record<string, unknown>
    for (const raw of [meta.Label, meta.label, meta.Mark, meta.mark]) {
      const label = clean(raw)
      if (label && !isInternalElementCode(label) && !/^\d+$/.test(label)) return label
    }
  }

  const realTag = tags.find((t) => !isInternalElementCode(t) && !/^\d+$/.test(t))
  if (realTag) return realTag

  return names[0] || tags[0] || 'Unknown Panel'
}
