/**
 * Rate-card helpers. Historical or catalog figures stay evidence until a person reviews them.
 * Unpriced (no rate) is distinct from a reviewed zero / free rate.
 */
import type { PriceSheetRow } from '../types'
import { canonicalUnit, convertQty, sameUnit } from './units'

export type RateKind = 'unpriced' | 'free' | 'priced'

export interface RateVersion {
  version: number
  at: string
  unitPrice: number
  status?: PriceSheetRow['status']
  source?: string
  note?: string
}

export function rateKind(row: Pick<PriceSheetRow, 'unitPrice' | 'zeroRated'> | null | undefined): RateKind {
  if (!row) return 'unpriced'
  if (row.zeroRated && Number(row.unitPrice) === 0) return 'free'
  if (!Number.isFinite(Number(row.unitPrice)) || !(Number(row.unitPrice) > 0)) return 'unpriced'
  return 'priced'
}

export function isUnpriced(row: Pick<PriceSheetRow, 'unitPrice' | 'zeroRated'> | null | undefined): boolean {
  return rateKind(row) === 'unpriced'
}

export function isFreeRate(row: Pick<PriceSheetRow, 'unitPrice' | 'zeroRated'> | null | undefined): boolean {
  return rateKind(row) === 'free'
}

export function rateAmount(row: Pick<PriceSheetRow, 'unitPrice' | 'zeroRated'> | null | undefined): number | null {
  const kind = rateKind(row)
  if (kind === 'unpriced') return null
  return Number(row?.unitPrice) || 0
}

export function rateVersionId(row: Pick<PriceSheetRow, 'id' | 'version'>): string {
  return `${row.id}@v${row.version ?? 1}`
}

export function bumpRateVersion(row: PriceSheetRow, patch: Partial<PriceSheetRow>, at = new Date().toISOString()): PriceSheetRow {
  const next: PriceSheetRow = { ...row, ...patch, unit: canonicalUnit(patch.unit ?? row.unit) || row.unit }
  const changed =
    patch.unitPrice != null ||
    patch.zeroRated != null ||
    patch.specification != null ||
    patch.rateSource != null ||
    patch.validUntil != null ||
    patch.taxBasis != null ||
    patch.deliveryBasis != null ||
    patch.scopeBasis != null ||
    patch.qtyMin != null ||
    patch.qtyMax != null ||
    patch.labourCost != null ||
    patch.procurementAllowance != null ||
    patch.materialCost != null ||
    patch.fabCost != null ||
    patch.installCost != null ||
    patch.conversionFactor != null ||
    patch.fromUnit != null ||
    patch.supplier != null ||
    patch.evidence != null ||
    patch.costCategory != null ||
    patch.currency != null
  if (!changed) return next
  const version = (row.version ?? 1) + 1
  const history = [...(row.history ?? []), { version: row.version ?? 1, at, unitPrice: row.unitPrice, status: row.status, source: row.rateSource, note: row.notes }]
  return { ...next, version, history }
}

export function quantityInTier(qty: number, row: Pick<PriceSheetRow, 'qtyMin' | 'qtyMax'>): boolean {
  if (row.qtyMin != null && qty < row.qtyMin) return false
  if (row.qtyMax != null && qty > row.qtyMax) return false
  return true
}

export function rateExpired(row: Pick<PriceSheetRow, 'validUntil'>, today: Date = new Date()): boolean {
  if (!row.validUntil) return false
  const t = Date.parse(row.validUntil)
  if (!Number.isFinite(t)) return false
  return t < Date.parse(today.toISOString().slice(0, 10))
}

export function componentDirect(row: Pick<PriceSheetRow, 'materialCost' | 'fabCost' | 'installCost' | 'labourCost' | 'procurementAllowance' | 'unitPrice' | 'zeroRated'>): {
  material: number
  fab: number
  install: number
  labour: number
  procurement: number
  total: number | null
} {
  const material = Math.max(0, row.materialCost ?? 0)
  const fab = Math.max(0, row.fabCost ?? 0)
  const install = Math.max(0, row.installCost ?? 0)
  const labour = Math.max(0, row.labourCost ?? 0)
  const procurement = Math.max(0, row.procurementAllowance ?? 0)
  const split = material + fab + install + labour + procurement
  const amount = rateAmount(row)
  return { material, fab, install, labour, procurement, total: amount == null ? null : split > 0 ? split : amount }
}

/** Quantity in the rate's unit. Null when the units cannot be converted without inventing a factor. */
export function quantityForRate(qty: number, fromUnit: string, row: Pick<PriceSheetRow, 'unit' | 'fromUnit' | 'conversionFactor'>): number | null {
  if (!Number.isFinite(qty)) return null
  if (sameUnit(fromUnit, row.unit)) return qty
  if (row.fromUnit && sameUnit(fromUnit, row.fromUnit) && row.conversionFactor != null) {
    return convertQty(qty, fromUnit, row.unit, row.conversionFactor)
  }
  return convertQty(qty, fromUnit, row.unit, row.conversionFactor)
}

export function rateAppliesToQuantity(qty: number, fromUnit: string, row: Pick<PriceSheetRow, 'unit' | 'fromUnit' | 'conversionFactor' | 'qtyMin' | 'qtyMax'>): {
  qty: number | null
  inTier: boolean
  reason: string | null
} {
  const converted = quantityForRate(qty, fromUnit, row)
  if (converted == null) {
    return { qty: null, inTier: false, reason: `Cannot convert ${qty} ${fromUnit || '—'} to ${row.unit || 'the rate unit'} without a stated factor.` }
  }
  if (!quantityInTier(converted, row)) {
    return { qty: converted, inTier: false, reason: `Quantity ${converted} ${canonicalUnit(row.unit) || row.unit} is outside the rate tier ${row.qtyMin ?? '—'}–${row.qtyMax ?? '—'}.` }
  }
  return { qty: converted, inTier: true, reason: null }
}

export function splitDirectAmount(
  row: Pick<PriceSheetRow, 'materialCost' | 'fabCost' | 'installCost' | 'labourCost' | 'procurementAllowance' | 'unitPrice' | 'zeroRated'> | null | undefined,
  amount: number,
): { material: number; fab: number; install: number } {
  if (!row) return { material: amount, fab: 0, install: 0 }
  const split = componentDirect(row)
  const parts = split.material + split.fab + split.install + split.labour + split.procurement
  if (!(parts > 0) || rateAmount(row) == null) return { material: amount, fab: 0, install: 0 }
  return {
    material: (amount * (split.material + split.procurement)) / parts,
    fab: (amount * split.fab) / parts,
    install: (amount * (split.install + split.labour)) / parts,
  }
}
