import type { Estimate } from './estimate'
import { billTotals } from './engineBill'

export interface CostBridge {
  boqMaterial: number
  boqOffer: number
  dryMaterial: number | null
  dryLabour: number | null
  revisionDirect: number
  selling: number
  installation: number
  logistics: number
  steelAllowance: number
  notes: string[]
}

/** Explain the different totals. Different figures are not treated as a math error by themselves. */
export function costBridge(estimate: Estimate, dry?: { material: number; labour: number } | null): CostBridge {
  const totals = billTotals(estimate.bill)
  const installation = estimate.allowances.find((row) => row.id === 'installation')?.direct ?? 0
  const logistics = estimate.allowances.find((row) => row.id === 'logistics')?.direct ?? 0
  const steelAllowance = estimate.allowances.filter((row) => row.id === 'lgs' || row.id === 'hrs' || row.id === 'screws' || row.id === 'anchors' || row.id === 'connectors').reduce((sum, row) => sum + row.direct, 0)
  const notes = [
    'BOQ cost is the priced bill before installation, logistics, preliminaries, overhead and margin.',
    'Dry cost is the material and labour sheet. It is not the selling price.',
    'Revision direct cost is estimate.direct.total: bill lines plus allowances, with steel taken from the allowance path so commercial steel rows are not counted twice.',
    'Selling price applies the commercial build-up to direct cost.',
  ]
  if (estimate.bill.some((line) => line.viaAllowance)) {
    notes.push('Steel lines on the BOQ are marked as priced through the steel allowance. They are not added again in direct cost.')
  }
  if (installation > 0) notes.push(`Installation allowance ${Math.round(installation)} is in direct cost. Composite bill rates that already include labour should not also carry a second installation amount on the same line.`)
  if (logistics > 0) notes.push(`Logistics allowance ${Math.round(logistics)} is a separate direct-cost item, not part of the BOQ material total.`)
  return {
    boqMaterial: totals.offer,
    boqOffer: totals.offer,
    dryMaterial: dry?.material ?? null,
    dryLabour: dry?.labour ?? null,
    revisionDirect: estimate.direct.total,
    selling: estimate.sellTotal,
    installation,
    logistics,
    steelAllowance,
    notes,
  }
}
