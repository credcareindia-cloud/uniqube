/**
 * Offer checks with no I/O, so they can be tested. offerGate.ts loads the engine states and calls this.
 */
import type { PriceSheetRow, ProjectContext, TakeoffLine } from '../types'
import { commercialInputErrors } from './commercialBuildUp'
import type { Estimate } from './estimate'
import { scopeConflicts } from './quotation'
import { isFreeRate, isUnpriced, rateAppliesToQuantity } from './rateCard'
import { VOLATILE_MAX_AGE_DAYS, checkRate, daysSince } from './rateStatus'

export interface StageState {
  /** A result exists. */
  ran: boolean
  /** It could not be calculated. */
  blocked: boolean
}

export interface GateInput {
  estimate: Estimate
  lines: TakeoffLine[]
  priceSheet: PriceSheetRow[]
  context: ProjectContext
  foundation: StageState
  structure: StageState
  architecture: StageState
  mep: StageState
  /** The scale was read from too few written dimensions and nobody has confirmed it. */
  scaleUnsure?: boolean
  today?: Date
  /** False when drawings are missing, still reading, or failed. */
  documentsReady?: boolean
}

export interface OfferGate {
  ready: boolean
  /** Each one stops the offer. */
  blockers: string[]
  /** Shown on the page; the offer can still go. */
  warnings: string[]
}

function listed(items: string[], max = 4): string {
  return items.length <= max ? items.join('; ') : `${items.slice(0, max).join('; ')} and ${items.length - max} more`
}

export function evaluateOfferGate(input: GateInput): OfferGate {
  const { estimate, lines, priceSheet, context: ctx } = input
  const today = input.today ?? new Date()
  const c = ctx.commercials
  const blockers: string[] = []
  const warnings: string[] = []
  blockers.push(...commercialInputErrors(c))
  if (!Number.isFinite(estimate.sellTotal) || !Number.isFinite(estimate.sellRounded)) blockers.push('Calculated total is not finite.')

  if (!(estimate.sellTotal > 0)) blockers.push('Nothing is priced yet.')
  if (!ctx.client.trim()) blockers.push('Client is missing.')
  if (input.documentsReady === false) blockers.push('Drawings are not ready. Attach and read the documents before an offer can look ready.')

  // An engine that could not finish leaves its lines out of the price.
  const stages: Array<[string, StageState]> = [['Sub structure', input.foundation], ['Super structure', input.structure], ['Architecture', input.architecture], ['MEP', input.mep]]
  for (const [name, stage] of stages) if (stage.ran && stage.blocked) blockers.push(`${name} could not be calculated. Open it to see what is missing.`)
  if (input.scaleUnsure) blockers.push('The drawing scale is not certain. Confirm it on the Sub structure page.')

  const lgs = estimate.allowances.find((row) => row.id === 'lgs')
  if (c.includeSteelAllowance && lgs && !lgs.basis.startsWith('measured')) warnings.push('Steel is priced from the kg/m² ratio, because no plan has been measured.')

  // Every line on the offer needs a rate.
  const live = lines.filter((line) => line.quantity > 0)
  const unpriced = [
    ...live.filter((line) => isUnpriced({ unitPrice: line.unitPrice, zeroRated: (line as TakeoffLine & { zeroRated?: boolean }).zeroRated })).map((line) => line.type || line.tag),
    ...estimate.bill.filter((line) => line.inOffer && line.rate == null).map((line) => line.description),
  ]
  if (unpriced.length) blockers.push(`${unpriced.length} bill line${unpriced.length === 1 ? ' has' : 's have'} a quantity but no rate: ${listed(unpriced)}.`)
  const free = [
    ...live.filter((line) => isFreeRate({ unitPrice: line.unitPrice, zeroRated: (line as TakeoffLine & { zeroRated?: boolean }).zeroRated })).map((line) => line.type || line.tag),
    ...estimate.bill.filter((line) => line.inOffer && line.rate === 0).map((line) => line.description),
  ]
  if (free.length) warnings.push(`${free.length} line${free.length === 1 ? ' is' : 's are'} free of charge, not unpriced: ${listed(free)}.`)
  const unconfirmed = live.filter((line) => !line.confirmed)
  if (unconfirmed.length) warnings.push(`${unconfirmed.length} takeoff line${unconfirmed.length === 1 ? ' is' : 's are'} not checked by a person yet.`)

  // Rates nobody has confirmed with a supplier stop the offer.
  const rows = new Map(priceSheet.map((row) => [row.id, row]))
  const ids = new Set([...live.map((line) => line.rateRowId), ...estimate.bill.filter((line) => line.inOffer).map((line) => line.rowId)])
  let market = 0
  const old = new Set<string>()
  for (const id of ids) {
    const row = id ? rows.get(id) : undefined
    if (!row) continue
    const check = checkRate(row, today)
    if (check.ok) continue
    if (row.status === 'listed' || check.label === 'unreviewed') market += 1
    else if (check.reason) old.add(check.reason)
  }
  if (market) blockers.push(`${market} rate${market === 1 ? ' is an' : 's are'} available default or unreviewed figure${market === 1 ? '' : 's'}. Confirm ${market === 1 ? 'it' : 'them'} with a supplier, then press Confirm on the BOQ.`)
  if (old.size) blockers.push(`Rates to check: ${listed([...old])}.`)
  const unitOrTier: string[] = []
  for (const link of estimate.rateLinks) {
    const row = rows.get(link.rateRowId)
    if (!row) {
      unitOrTier.push(`${link.rateRowId}: linked rate is missing`)
      continue
    }
    const applied = rateAppliesToQuantity(link.quantity, link.unit, row)
    if (applied.reason) unitOrTier.push(`${row.variantLabel || row.materialLabel || row.id}: ${applied.reason}`)
  }
  if (unitOrTier.length) blockers.push(`Rate units or quantity tiers need reconciliation: ${listed(unitOrTier)}.`)

  if (!estimate.qto.openingReconciliation.matched) {
    const flags = estimate.qto.openingReconciliation.flags
    if (estimate.qto.openingReconciliation.sources.length) blockers.push(...flags)
    else warnings.push(...flags)
  }
  if (estimate.qto.unnamed.length) blockers.push(`${estimate.qto.unnamed.length} unnamed QTO term${estimate.qto.unnamed.length === 1 ? '' : 's'} still need a name and reconciliation.`)

  // Steel, site and logistics rates on the commercials sheet.
  if (c.includeSteelAllowance || lgs || c.includeInstallation || c.includeLogistics) {
    const age = daysSince(c.ratesReviewedAt, today)
    if (age == null) blockers.push('Steel, site and logistics rates have never been reviewed. Check them in the Pricing Library.')
    else if (age > VOLATILE_MAX_AGE_DAYS) blockers.push(`Steel, site and logistics rates were reviewed ${age} days ago (limit ${VOLATILE_MAX_AGE_DAYS}).`)
  }
  if (!c.commercialsReviewedAt) blockers.push('Commercial method and percentages are still provisional. Review them in Settings before the offer can look ready.')

  // The offer's exclusion list must not contradict what the bill prices.
  blockers.push(...scopeConflicts(ctx, lines))

  // Not blocking, but the estimator should see them.
  const install = estimate.allowances.find((row) => row.id === 'installation')
  if (install && !install.basis.startsWith('labour model')) warnings.push('Installation is a per-m² allowance, not built from productivity norms.')
  if (!ctx.jobInputs?.quoteValidUntil) warnings.push('No validity date set: the offer states 30 days.')
  const assumed = ctx.measured?.assumed ?? []
  if (assumed.length) warnings.push('Usual door, window, plinth, soil, load or cooling values are still assumed, not verified project data.')
  const stated = ctx.drawingFacts?.statedGfaM2 ?? 0
  const measured = (ctx.measured?.footprintM2 ?? 0) * Math.max(1, ctx.measured?.storeys ?? 1)
  if (stated > 0 && measured > 0 && Math.abs(stated - measured) > 0.5 && !ctx.gfaChoice) {
    warnings.push(`Stated built-up area ${stated} m² and measured footprint ${Math.round(measured * 100) / 100} m² are both kept until one is chosen.`)
  }
  if (ctx.drawingFacts?.statedGfaUncertain && !ctx.gfaChoice) {
    warnings.push('The drawings state more than one built-up area. Choose which figure to use before treating GFA as settled.')
  }
  const sourceFloors = ctx.drawingFacts?.storeys ?? 0
  const estimateFloors = Math.max(1, ctx.floors.filter((floor) => floor.level >= 1).length)
  const measuredFloors = ctx.measured?.storeys ?? estimateFloors
  if (sourceFloors > 0 && !ctx.floorScope) {
    blockers.push(`The drawings show ${sourceFloors} occupied floor plan${sourceFloors === 1 ? '' : 's'}. Reconcile that source scope with the estimate before an offer can look ready.`)
  } else if (sourceFloors > 0 && ctx.floorScope !== 'limited' && (estimateFloors !== sourceFloors || measuredFloors !== sourceFloors)) {
    blockers.push(`The drawings show ${sourceFloors} occupied floor plan${sourceFloors === 1 ? '' : 's'}, but this estimate currently measures ${measuredFloors} floor${measuredFloors === 1 ? '' : 's'}.`)
  }
  if (ctx.floorScope === 'limited') {
    warnings.push('This estimate is limited scope, not a whole-building result.')
  } else if (sourceFloors > 0 && measuredFloors !== sourceFloors) {
    warnings.push('A one-floor or partial result is not the whole building until the drawing floor plans and estimate scope are reconciled.')
  }
  for (const check of estimate.benchmarks) {
    if (check.status === 'low' || check.status === 'high') warnings.push(`${check.label} is ${check.status}: ${check.value} ${check.unit} against ${check.low}–${check.high}.`)
  }
  return { ready: blockers.length === 0, blockers, warnings }
}

