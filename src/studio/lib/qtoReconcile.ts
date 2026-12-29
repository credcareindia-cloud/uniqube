/**
 * Quantity provenance and reconciliation. Sources are kept side by side; a mismatch is flagged,
 * never averaged or assumed equal. Fewer than two usable sources is not a confirmed match.
 */
import { roundQty } from './units'

export interface OpeningSource {
  id: string
  label: string
  areaM2: number
  provenance: string
}

export interface UnnamedQtoTerm {
  id: string
  label: string
  qty: number
  unit: string
  source: string
}

export interface OpeningReconciliation {
  sources: OpeningSource[]
  deltaM2: number
  matched: boolean
  flags: string[]
}

export interface QtoProvenance {
  measurementId: string
  source: string
  fileId?: string
  pageNumber?: number
}

const OPENING_TOLERANCE_M2 = 0.05

function sourceProblem(source: OpeningSource): string | null {
  if (!source.id?.trim()) return 'An opening-area source is missing an id.'
  if (!Number.isFinite(source.areaM2)) return `${source.label || source.id || 'Opening source'}: area is not a finite number.`
  if (source.areaM2 < 0) return `${source.label || source.id}: area cannot be negative.`
  return null
}

export function openingAreaM2(widthMm: number, heightMm: number, qty: number): number {
  if (![widthMm, heightMm, qty].every((value) => Number.isFinite(value) && value >= 0)) {
    throw new RangeError('Opening dimensions and quantity must be finite and non-negative.')
  }
  const area = (widthMm * heightMm * qty) / 1e6
  if (!Number.isFinite(area)) throw new RangeError('Opening area must be finite.')
  return roundQty(area, 3)
}

export function reconcileOpeningAreas(sources: OpeningSource[], toleranceM2 = OPENING_TOLERANCE_M2): OpeningReconciliation {
  const flags: string[] = []
  if (!Number.isFinite(toleranceM2) || toleranceM2 < 0) {
    flags.push('Opening-area tolerance must be a finite number of 0 or more.')
  }
  if (!sources.length) {
    return { sources, deltaM2: 0, matched: false, flags: ['No opening-area sources available; verify whether openings are in scope.'] }
  }

  const problems = sources.map(sourceProblem).filter((flag): flag is string => Boolean(flag))
  flags.push(...problems)
  const usable = sources.filter((source) => !sourceProblem(source))

  if (usable.length < 2) {
    flags.push(
      usable.length === 1
        ? 'Only one usable opening-area source is available. This is not a confirmed match.'
        : 'Fewer than two usable opening-area sources are available. This is not a confirmed match.',
    )
    return { sources, deltaM2: 0, matched: false, flags }
  }
  if (problems.length || flags.length) {
    flags.push('Invalid opening-area sources were kept for reconciliation and were not discarded.')
    return { sources, deltaM2: 0, matched: false, flags }
  }

  const areas = usable.map((source) => source.areaM2)
  const deltaM2 = roundQty(Math.max(...areas) - Math.min(...areas), 3)
  const matched = deltaM2 <= toleranceM2
  if (!matched) {
    flags.push(
      `Opening area differs across sources by ${deltaM2} m². Keep each source and reconcile; do not treat them as the same quantity.`,
      ...usable.map((source) => `${source.label}: ${source.areaM2} m² (${source.provenance})`),
    )
  }
  return { sources, deltaM2, matched, flags }
}

export function unnamedTermFlags(terms: UnnamedQtoTerm[]): string[] {
  return terms.flatMap((term) => {
    const flags: string[] = []
    if (!term.label.trim()) {
      flags.push(`Unnamed QTO term ${term.id}: ${term.qty} ${term.unit} from ${term.source}. Name and reconcile it before treating it as a known element.`)
    }
    if (!Number.isFinite(term.qty) || term.qty < 0) {
      flags.push(`QTO term ${term.id || '(missing id)'} has an invalid quantity and was kept for reconciliation.`)
    }
    if (!term.unit?.trim()) {
      flags.push(`QTO term ${term.id || '(missing id)'} has no unit and was kept for reconciliation.`)
    }
    return flags
  })
}
