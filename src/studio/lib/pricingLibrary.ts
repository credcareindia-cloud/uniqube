/**
 * Pricing Library helpers. Missing amounts stay missing. Catalog and historical
 * figures stay provisional until a person verifies them against a named source.
 */
import type { PriceSheetRow } from '../types'
import { isFreeRate, isUnpriced } from './rateCard'
import { checkRate } from './rateStatus'
import type {
  Assembly,
  CostCategory,
  LabourRate,
  LibraryItem,
  PackageRegister,
  SubcontractRate,
  WorkPackage,
} from './packageRegisterModel'

export type { CostCategory }

export type LibraryVerification = 'unpriced' | 'provisional' | 'unreviewed' | 'verified' | 'stale' | 'free'

export interface RateTrace {
  unit: string
  currency: string
  scope: string
  source: string
  rateDate: string
  status: LibraryVerification
}

export const COST_CATEGORIES: Array<{ id: CostCategory; label: string }> = [
  { id: 'materials', label: 'Materials' },
  { id: 'fabrication-labour', label: 'Fabrication & labour' },
  { id: 'installation', label: 'Installation' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'logistics', label: 'Logistics' },
  { id: 'subcontract', label: 'Subcontract' },
  { id: 'commercial-allowances', label: 'Commercial allowances' },
]

const EQUIPMENT = /\b(crane|hoist|scaffold|plant|equipment|generator|forklift|telehandler|compressor)\b/i
const LOGISTICS = /\b(logistic|freight|container|trailer|pallet|haulage|shipping|delivery|transport)\b/i
const INSTALL = /\b(install|installation|erect|erection|fixing|site labour|site labor)\b/i
const FABRICATION = /\b(fabricat|labour|labor|weld|shop)\b/i
const ALLOWANCE = /\b(contingen|overhead|margin|prelim|allowance|provisional sum|commercial)\b/i

export function missingAmount(value: number | null | undefined): boolean {
  return value == null || !Number.isFinite(value)
}

/** Empty string when the amount is missing, so the UI never shows a blank as zero. */
export function showAmount(value: number | null | undefined): string {
  return missingAmount(value) ? '' : String(value)
}

export function inferPriceCategory(row: Pick<PriceSheetRow, 'costCategory' | 'componentLabel' | 'materialLabel' | 'variantLabel' | 'notes' | 'fabCost' | 'installCost' | 'labourCost' | 'scopeBasis'>): CostCategory {
  if (row.costCategory && COST_CATEGORIES.some((item) => item.id === row.costCategory)) return row.costCategory
  const text = `${row.componentLabel} ${row.materialLabel} ${row.variantLabel} ${row.notes} ${row.scopeBasis ?? ''}`
  if (ALLOWANCE.test(text)) return 'commercial-allowances'
  if (EQUIPMENT.test(text)) return 'equipment'
  if (LOGISTICS.test(text)) return 'logistics'
  if (INSTALL.test(text) && !(row.fabCost != null && row.fabCost > 0)) return 'installation'
  if ((row.labourCost != null && row.labourCost > 0) || (row.fabCost != null && row.fabCost > 0) || FABRICATION.test(text)) {
    if (INSTALL.test(text)) return 'installation'
    return 'fabrication-labour'
  }
  return 'materials'
}

export function inferLibraryCategory(row: Pick<LibraryItem, 'group' | 'description' | 'notes' | 'category'>): CostCategory {
  if (row.category && COST_CATEGORIES.some((item) => item.id === row.category)) return row.category
  const text = `${row.group} ${row.description} ${row.notes}`
  if (ALLOWANCE.test(text)) return 'commercial-allowances'
  if (EQUIPMENT.test(text)) return 'equipment'
  if (LOGISTICS.test(text)) return 'logistics'
  if (INSTALL.test(text)) return 'installation'
  if (FABRICATION.test(text)) return 'fabrication-labour'
  return 'materials'
}

export function inferLabourCategory(row: Pick<LabourRate, 'description' | 'basis' | 'category'>): CostCategory {
  if (row.category && COST_CATEGORIES.some((item) => item.id === row.category)) return row.category
  const text = `${row.description} ${row.basis}`
  if (INSTALL.test(text)) return 'installation'
  return 'fabrication-labour'
}

export function inferSubcontractCategory(row: Pick<SubcontractRate, 'trade' | 'description' | 'basis' | 'category'>): CostCategory {
  if (row.category && COST_CATEGORIES.some((item) => item.id === row.category)) return row.category
  const text = `${row.trade} ${row.description} ${row.basis}`
  if (INSTALL.test(text)) return 'installation'
  if (LOGISTICS.test(text)) return 'logistics'
  if (EQUIPMENT.test(text)) return 'equipment'
  return 'subcontract'
}

export function priceTrace(row: PriceSheetRow, today: Date = new Date()): RateTrace {
  const check = checkRate(row, today)
  let status: LibraryVerification = 'unreviewed'
  if (isUnpriced(row)) status = 'unpriced'
  else if (check.label === 'free') status = 'free'
  else if (check.label === 'current') status = 'verified'
  else if (check.label === 'stale') status = 'stale'
  else if (row.status === 'seed' || row.status === 'listed' || !row.status) status = 'provisional'
  return {
    unit: row.unit || '',
    currency: row.currency || 'AED',
    scope: row.scopeBasis || '',
    source: row.rateSource || row.supplier || '',
    rateDate: row.rateDate || '',
    status,
  }
}

export function registerTrace(
  row: {
    unit?: string
    currency?: string
    scope?: string
    source?: string
    rateDate?: string
    status?: 'provisional' | 'unreviewed' | 'verified'
    amount: number | null | undefined
  },
  fallbackSource: string,
  fallbackCurrency: string,
): RateTrace {
  const unpriced = missingAmount(row.amount)
  let status: LibraryVerification = 'provisional'
  if (unpriced) status = 'unpriced'
  else if (row.status === 'verified' && row.rateDate) status = 'verified'
  else if (row.status === 'unreviewed') status = 'unreviewed'
  return {
    unit: row.unit || '',
    currency: row.currency || fallbackCurrency || 'AED',
    scope: row.scope || '',
    source: row.source || fallbackSource || '',
    rateDate: row.rateDate || '',
    status,
  }
}

export function statusLabel(status: LibraryVerification, rateDate?: string): string {
  if (status === 'unpriced') return 'Unpriced'
  if (status === 'free') return rateDate ? `Free · checked ${rateDate}` : 'Free of charge'
  if (status === 'verified') return rateDate ? `Reviewed ${rateDate}` : 'Reviewed'
  if (status === 'stale') return rateDate ? `Stale: ${rateDate}` : 'Stale'
  if (status === 'unreviewed') return 'Unreviewed'
  return 'Provisional / unreviewed'
}

export function matchesLibraryQuery(query: string, parts: Array<string | number | null | undefined>): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return parts.some((part) => String(part ?? '').toLowerCase().includes(needle))
}

export interface LibraryOverview {
  records: number
  unpriced: number
  provisional: number
  verified: number
  stale: number
}

export function priceSheetOverview(rows: PriceSheetRow[], today: Date = new Date()): LibraryOverview {
  const overview: LibraryOverview = { records: rows.length, unpriced: 0, provisional: 0, verified: 0, stale: 0 }
  for (const row of rows) {
    const status = priceTrace(row, today).status
    if (status === 'unpriced') overview.unpriced += 1
    else if (status === 'verified' || status === 'free') overview.verified += 1
    else if (status === 'stale') overview.stale += 1
    else overview.provisional += 1
  }
  return overview
}

function countRegisterAmounts(
  items: Array<{ amount: number | null | undefined; status?: string; rateDate?: string }>,
  overview: LibraryOverview,
) {
  for (const item of items) {
    overview.records += 1
    if (missingAmount(item.amount)) overview.unpriced += 1
    else if (item.status === 'verified' && item.rateDate) overview.verified += 1
    else overview.provisional += 1
  }
}

export function registerOverview(register: PackageRegister): LibraryOverview {
  const overview: LibraryOverview = { records: 0, unpriced: 0, provisional: 0, verified: 0, stale: 0 }
  countRegisterAmounts(register.packages.map((row) => ({ amount: row.costAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts(register.library.map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts(register.labour.map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts(register.subcontract.map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts((register.equipment ?? []).map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts((register.logistics ?? []).map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts((register.installation ?? []).map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts((register.allowances ?? []).map((row) => ({ amount: row.rateAed, status: row.status, rateDate: row.rateDate })), overview)
  countRegisterAmounts(
    register.assemblies.map((row) => ({ amount: assemblyAmount(row), status: row.status, rateDate: row.rateDate })),
    overview,
  )
  return overview
}

export function assemblyAmount(row: Pick<Assembly, 'parts' | 'totalAed'>): number | null {
  if (!row.parts.length) return missingAmount(row.totalAed) ? null : row.totalAed
  if (row.parts.some((part) => missingAmount(part.amountAed))) return null
  return row.parts.reduce((sum, part) => sum + (part.amountAed as number), 0)
}

export function packageTrace(row: WorkPackage, register: PackageRegister): RateTrace {
  return registerTrace(
    { unit: row.unit, currency: row.currency, scope: row.scope || row.description, source: row.source, rateDate: row.rateDate, status: row.status, amount: row.costAed },
    register.source,
    register.currency,
  )
}

/** Changing a priced field drops a verified row back to unreviewed until a person checks it again. */
export function markRegisterEdited<T extends { status?: 'provisional' | 'unreviewed' | 'verified' }>(row: T): T {
  if (row.status === 'verified') return { ...row, status: 'unreviewed' }
  if (!row.status) return { ...row, status: 'provisional' }
  return row
}

export function verifyRegisterRows<T extends { id: string; status?: 'provisional' | 'unreviewed' | 'verified'; rateDate?: string; source?: string }>(
  rows: T[],
  ids: string[],
  source: string,
  today: Date = new Date(),
): T[] {
  const pick = new Set(ids)
  const stamp = today.toISOString().slice(0, 10)
  const named = source.trim()
  if (!named) return rows
  return rows.map((row) => (pick.has(row.id) ? { ...row, status: 'verified' as const, rateDate: stamp, source: named } : row))
}
