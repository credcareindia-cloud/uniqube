/**
 * Versioned commercial build-up. Percentages are project inputs, never approved policy.
 * Margin is a share of selling price (gross-up). Markup is a share of cost and is not the studio method.
 * Invalid inputs are rejected; they are never clamped into a different price.
 */
import type { Commercials } from '../types'
import { roundSell } from './units'

export type BuildUpMethod = 'studio-v1' | 'workbook-study'

export interface CommercialStack {
  method: BuildUpMethod
  version: string
  contingency: number
  design: number
  finance: number
  customs: number
  overhead: number
  costTotal: number
  margin: number
  commission: number
  sellTotal: number
  sellRounded: number
}

export class CommercialValidationError extends Error {
  readonly errors: string[]
  constructor(errors: string[]) {
    super(errors.join(' '))
    this.name = 'CommercialValidationError'
    this.errors = errors
  }
}

const PCT_FIELDS: Array<[keyof Commercials, string]> = [
  ['overheadPct', 'Overhead'],
  ['marginPct', 'Margin'],
  ['financePct', 'Finance'],
  ['contingencyPct', 'Contingency'],
  ['designPct', 'Design'],
  ['commissionPct', 'Commission'],
  ['customsPct', 'Customs'],
  ['corporateTaxPct', 'Corporate tax'],
  ['prelimsPct', 'Preliminaries'],
]

export function commercialInputErrors(c: Commercials): string[] {
  const errors: string[] = []
  for (const [field, label] of PCT_FIELDS) {
    const value = c[field]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      errors.push(`${label} percentage must be a finite number of 0 or more.`)
    }
  }
  if (Number.isFinite(c.marginPct) && c.marginPct > 90) {
    errors.push('Margin exceeds the calculation limit of 90% of selling price.')
  }
  if (Number.isFinite(c.commissionPct) && c.commissionPct > 95) {
    errors.push('Commission exceeds the calculation limit of 95% of selling price.')
  }
  if (Number.isFinite(c.marginPct) && Number.isFinite(c.commissionPct) && c.marginPct + c.commissionPct > 95) {
    errors.push('Margin and commission together exceed the calculation limit of 95% of selling price.')
  }
  if (c.importedMaterialPct != null && (!Number.isFinite(c.importedMaterialPct) || c.importedMaterialPct < 0 || c.importedMaterialPct > 100)) {
    errors.push('Imported material percentage must be a finite number between 0 and 100.')
  }
  return errors
}

export function assertCommercialInputs(c: Commercials): void {
  const errors = commercialInputErrors(c)
  if (errors.length) throw new CommercialValidationError(errors)
}

export function priceShares(c: Pick<Commercials, 'marginPct' | 'commissionPct'>): { marginShare: number; commissionShare: number } {
  const probe = {
    overheadPct: 0,
    marginPct: c.marginPct,
    financePct: 0,
    contingencyPct: 0,
    designPct: 0,
    commissionPct: c.commissionPct,
    customsPct: 0,
    corporateTaxPct: 0,
    prelimsPct: 0,
  } as Commercials
  assertCommercialInputs(probe)
  return { marginShare: c.marginPct / 100, commissionShare: c.commissionPct / 100 }
}

/** Selling price if margin were applied as a markup on cost. Kept for tests; the studio does not use this. */
export function markupSell(cost: number, markupPct: number): number {
  if (!Number.isFinite(cost) || !Number.isFinite(markupPct) || markupPct < 0) {
    throw new CommercialValidationError(['Markup inputs must be finite, and markup cannot be negative.'])
  }
  return cost * (1 + markupPct / 100)
}

/** Selling price when margin is a share of the selling price. */
export function marginGrossUp(cost: number, marginPct: number, commissionPct = 0): number {
  if (!Number.isFinite(cost)) throw new CommercialValidationError(['Cost must be a finite number.'])
  const { marginShare, commissionShare } = priceShares({ marginPct, commissionPct })
  return cost / (1 - marginShare - commissionShare)
}

export function methodOf(c: Pick<Commercials, 'buildUpMethod'>): BuildUpMethod {
  return c.buildUpMethod === 'workbook-study' ? 'workbook-study' : 'studio-v1'
}

export function buildCommercialStack(input: {
  directTotal: number
  material: number
  commercials: Commercials
}): CommercialStack {
  const c = input.commercials
  assertCommercialInputs(c)
  if (!Number.isFinite(input.directTotal) || !Number.isFinite(input.material)) {
    throw new CommercialValidationError(['Direct cost and material cost must be finite numbers.'])
  }
  const method = methodOf(c)
  const importedShare = (c.importedMaterialPct ?? 100) / 100
  const customs = input.material * importedShare * (c.customsPct / 100)
  const { marginShare, commissionShare } = priceShares(c)

  if (method === 'workbook-study') {
    // Incomplete study order: direct costs, overhead, margin gross-up, then finance/contingency, then design/commission.
    const afterCustoms = input.directTotal + customs
    const overhead = afterCustoms * (c.overheadPct / 100)
    const afterOverhead = afterCustoms + overhead
    const afterMargin = afterOverhead / (1 - marginShare)
    const finance = afterMargin * (c.financePct / 100)
    const contingency = afterMargin * (c.contingencyPct / 100)
    const afterRisk = afterMargin + finance + contingency
    const design = afterRisk * (c.designPct / 100)
    const afterDesign = afterRisk + design
    const sellTotal = afterDesign / (1 - commissionShare)
    const margin = afterMargin - afterOverhead
    const commission = sellTotal - afterDesign
    return {
      method,
      version: c.buildUpVersion || 'workbook-study',
      contingency,
      design,
      finance,
      customs,
      overhead,
      costTotal: afterOverhead,
      margin,
      commission,
      sellTotal,
      sellRounded: roundSell(sellTotal),
    }
  }

  const contingency = input.directTotal * (c.contingencyPct / 100)
  const design = input.directTotal * (c.designPct / 100)
  const finance = (input.directTotal + contingency + design) * (c.financePct / 100)
  const costBeforeOverhead = input.directTotal + contingency + design + finance + customs
  const overhead = costBeforeOverhead * (c.overheadPct / 100)
  const costTotal = costBeforeOverhead + overhead
  const sellTotal = costTotal / (1 - marginShare - commissionShare)
  return {
    method: 'studio-v1',
    version: c.buildUpVersion || 'studio-v1',
    contingency,
    design,
    finance,
    customs,
    overhead,
    costTotal,
    margin: sellTotal * marginShare,
    commission: sellTotal * commissionShare,
    sellTotal,
    sellRounded: roundSell(sellTotal),
  }
}

/** studio-v1 multiplier before customs, matching the existing sellMultiplier. */
export function studioMultiplier(c: Commercials): number {
  const stack = buildCommercialStack({ directTotal: 1, material: 0, commercials: { ...c, customsPct: 0, buildUpMethod: 'studio-v1' } })
  return stack.sellTotal
}
