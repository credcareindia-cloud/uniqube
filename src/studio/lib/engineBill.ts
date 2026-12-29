/**
 * The whole bill in one list. The four engines measure, this names a rate for every line, and the
 * BOQ, the dry cost, the costing and the offer all read the same lines. No I/O, so it can be tested.
 */
import type { BillLine, BillScope, Commercials, PriceSheetRow, ProjectContext, TakeoffLine } from '../types'
import type { ArchResult } from './architecture/types'
import { labourIncluded, rateFor } from './engineRates'
import { rateAmount, rateAppliesToQuantity, splitDirectAmount } from './rateCard'
import { roundedBoq } from './foundation/engine'
import type { EngineResult, QuantityLine } from './foundation/types'
import type { MepResult } from './mep/types'
import type { SuperResult } from './superstructure/types'
import type { SystemId } from './elements'

export const BILL_SECTIONS = ['Sub structure', 'Super structure', 'Architecture', 'MEP'] as const

export const DEFAULT_BILL_SCOPE: BillScope = { sub: false, finishes: false, mep: false }

export const billScopeOf = (ctx: Pick<ProjectContext, 'billScope'>): BillScope => ({ ...DEFAULT_BILL_SCOPE, ...(ctx.billScope ?? {}) })

/** Takeoff elements that measure the same foundation work. */
const FOUNDATION_ELEMENT: Record<string, string> = {
  strip_footing: 'strip-footing',
  isolated_footing: 'iso-footing',
  ground_beam: 'ground-beam',
  slab_on_grade: 'ground-slab',
}

/** Rate for one foundation line. Every code the foundation engine writes must land on a key. */
export function foundationRateKey(row: Pick<QuantityLine, 'section' | 'description' | 'elementType' | 'unit'>): string | null {
  const text = row.description.toLowerCase()
  if (row.unit === 'kg') return 'rebar'
  if (row.section === 'Formwork' || text.includes('formwork')) return 'formwork'
  if (text.startsWith('excavation')) return 'excavation'
  if (text.startsWith('backfill')) return 'backfill'
  if (text.startsWith('plinth fill')) return 'plinth-fill'
  if (text.includes('sub-base')) return 'sub-base'
  if (text.includes('anti-termite')) return 'anti-termite'
  if (text.includes('damp-proof')) return 'dpm'
  if (text.includes('waterproofing')) return 'tanking'
  if (text.includes('blinding')) return 'pcc-blinding'
  if (row.unit === 'm3') {
    if (text.includes('slab')) return row.elementType === 'ground_beam' ? 'rcc-frame' : 'rcc-slab'
    if (text.includes('wall')) return 'rcc-wall'
    if (text.includes('column') || text.includes('beam')) return 'rcc-frame'
    return 'rcc-footing'
  }
  return null
}

const unitText = (unit: string) => (unit === 'm2' ? 'm²' : unit === 'm3' ? 'm³' : unit)

const ARCH_SYSTEM: Record<string, SystemId> = {
  'External walls': 'wall',
  Partitions: 'wall',
  'Wet rooms': 'wall',
  Ceilings: 'ceiling',
  Roof: 'roof',
  'Upper floors': 'floor',
  'Doors and windows': 'openings',
  Finishes: 'additional',
}

export interface EngineResults {
  foundation: EngineResult | null
  structure: SuperResult | null
  architecture: ArchResult | null
  mep: MepResult | null
}

const BASIS_WORDS: Array<[RegExp, string]> = [
  [/area\(E\)/g, 'dig area'],
  [/area\(F\)/g, 'footing area'],
  [/area\(S\)/g, 'slab area'],
  [/area\(WL\)/g, 'wall area on plan'],
  [/perimeter\(F\)/g, 'footing edges'],
  [/perimeter\(WL\)/g, 'wall edges'],
  [/T1-01(?= [\d.])/g, 'digging'],
  [/T1-02(?= [\d.])/g, 'blinding'],
  [/T1-03(?= [\d.])/g, 'footing'],
  [/external LB length/g, 'outside wall length'],
]

/** The foundation formula in words, with its numbers. */
export function plainBasis(basis: string): string {
  if (!basis || /NaN/.test(basis)) return ''
  const text = BASIS_WORDS.reduce((out, [from, to]) => out.replace(from, to), basis)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function collectEngineBill(results: EngineResults): BillLine[] {
  const out: BillLine[] = []
  for (const row of results.foundation ? roundedBoq(results.foundation) : []) {
    if (!(row.grossQty > 0)) continue
    out.push({
      key: `foundation:${row.id}`,
      section: 'Sub structure',
      group: row.section,
      system: 'foundation',
      scope: 'sub',
      code: row.boqCode,
      description: row.description,
      unit: unitText(row.unit),
      net: row.netQty,
      qty: row.grossQty,
      waste: row.wastePct || 0,
      rateKey: foundationRateKey(row),
      elementId: FOUNDATION_ELEMENT[row.elementType] ?? null,
      note: plainBasis(row.basis),
    })
  }

  const totals = results.structure && !results.structure.blocked ? results.structure.totals : null
  if (totals) {
    const add = (code: string, group: string, description: string, unit: string, net: number, qty: number, rateKey: string, note: string) => {
      if (!(qty > 0)) return
      out.push({ key: `structure:${code}`, section: 'Super structure', group, system: 'steel', scope: 'shell', code, description, unit, net, qty, waste: net > 0 && qty > net ? Math.round((qty / net - 1) * 1000) / 10 : 0, rateKey, elementId: null, note })
    }
    add('ST-LGS', 'Steel', 'Light gauge steel frames (LGS), made and delivered', 'kg', Math.round(totals.netLgsKg), Math.round(totals.grossLgsKg), 'commercial:lgs', 'Walls, floors and roof from the super structure, with cutting waste.')
    add('ST-HRS', 'Steel', 'Hot rolled steel (HRS), made and installed', 'kg', Math.round(totals.hrsKg), Math.round(totals.hrsKg), 'commercial:hrs', 'Beams and columns accepted in the super structure.')
    add('ST-SCR', 'Fixings', 'Self-drilling screws', 'nr', Math.round(totals.screws), Math.round(totals.screws), 'commercial:screw', 'From the weight of LGS.')
    add('ST-CON', 'Fixings', 'LGS connectors and brackets', 'AED', Math.round(totals.connectorsAed), Math.round(totals.connectorsAed), 'commercial:one', 'An amount in AED, from the weight of LGS.')
    const anchors = Math.round((totals.anchorsM10 ?? 0) + (totals.anchorsM8 ?? 0))
    add('ST-ANC', 'Fixings', 'Anchor bolts to the slab', 'nr', anchors, anchors, 'commercial:anchor', `${Math.round(totals.anchorsM10 ?? 0)} M10 and ${Math.round(totals.anchorsM8 ?? 0)} M8.`)
    add('ST-ROD', 'Fixings', 'Tie rods between floors', 'nr', totals.rodsCount, totals.rodsCount, 'tie-rod', 'Through each upper floor.')
  }

  for (const line of results.architecture?.lines ?? []) {
    if (line.group !== 'bill' || !(line.qty > 0)) continue
    out.push({
      key: `architecture:${line.code}`,
      section: 'Architecture',
      group: line.section,
      system: ARCH_SYSTEM[line.section] ?? 'additional',
      scope: line.scope,
      code: line.code,
      description: line.description,
      unit: unitText(line.unit),
      net: line.netQty,
      qty: line.qty,
      waste: line.wastePct,
      rateKey: line.rateKey,
      elementId: line.elementId,
      note: line.note,
    })
  }

  for (const line of results.mep?.boq ?? []) {
    if (!(line.final > 0)) continue
    out.push({
      key: `mep:${line.code}`,
      section: 'MEP',
      group: line.module,
      system: 'mep',
      scope: 'mep',
      code: line.code,
      description: line.description,
      unit: line.unit,
      net: line.base,
      qty: line.final,
      waste: line.extra > 0 && line.base > 0 ? Math.round((line.extra / line.base) * 1000) / 10 : 0,
      rateKey: line.rateKey,
      elementId: null,
      note: line.note,
    })
  }
  return out
}

export interface PricedBillLine extends BillLine {
  rate: number | null
  amount: number
  /** Price sheet row behind the rate, when it can be edited there. */
  rowId: string | null
  /** Commercials field behind the rate, for steel. */
  commercial: keyof Commercials | null
  material: number
  fab: number
  install: number
  /** Whether the rate already pays for the site labour. */
  labourIn: boolean
  /** Priced through the steel allowance in the costing, so it is not added again. */
  viaAllowance: boolean
  inOffer: boolean
  /** Why a line is not in the offer total. */
  leftOut: 'takeoff' | 'scope' | null
}

const COMMERCIAL: Record<string, keyof Commercials | null> = {
  'commercial:lgs': 'lgsRatePerKg',
  'commercial:hrs': 'hrsRatePerKg',
  'commercial:screw': 'screwRate',
  'commercial:anchor': 'anchorRate',
  'commercial:one': null,
}

export function priceBill(lines: BillLine[], input: { priceSheet: PriceSheetRow[]; commercials: Commercials; scope: BillScope; takeoff: TakeoffLine[] }): PricedBillLine[] {
  const sheet = new Map(input.priceSheet.map((row) => [row.id, row]))
  const drawn = new Set(input.takeoff.filter((line) => line.quantity > 0 && line.element).map((line) => line.element as string))
  const allowed = (scope: BillLine['scope']) => scope === 'shell' || (scope === 'sub' && input.scope.sub) || (scope === 'finish' && input.scope.finishes) || (scope === 'mep' && input.scope.mep)
  return lines.map((line) => {
    const key = line.rateKey ?? ''
    const leftOut = line.elementId && drawn.has(line.elementId) ? ('takeoff' as const) : allowed(line.scope) ? null : ('scope' as const)
    if (key.startsWith('commercial:')) {
      const field = COMMERCIAL[key] ?? null
      const rate = field ? Number(input.commercials[field]) || 0 : 1
      const amount = line.qty * rate
      const made = key === 'commercial:lgs' ? 3.5 / 5.9 : 1
      return { ...line, rate, amount, rowId: null, commercial: field, material: amount * made, fab: amount * (1 - made), install: 0, labourIn: key !== 'commercial:lgs', viaAllowance: true, inOffer: !leftOut, leftOut }
    }
    const row = rateFor(sheet, key)
    const applied = row ? rateAppliesToQuantity(line.qty, line.unit, row) : { qty: line.qty, inTier: true, reason: null }
    const convertible = applied.qty != null
    const rate = row && convertible ? rateAmount(row) : null
    const amount = (applied.qty ?? 0) * (rate ?? 0)
    const split = splitDirectAmount(row, amount)
    const note = [line.note, applied.reason].filter(Boolean).join(' ')
    return { ...line, note, rate, amount, rowId: row?.id ?? null, commercial: null, material: split.material, fab: split.fab, install: split.install, labourIn: labourIncluded(key), viaAllowance: false, inOffer: !leftOut, leftOut }
  })
}

export const billTotal = (lines: PricedBillLine[]) => lines.reduce((sum, line) => sum + line.amount, 0)

/** Direct cost of everything measured, and of what the offer covers. */
export function billTotals(lines: PricedBillLine[]) {
  const own = lines.filter((line) => line.leftOut !== 'takeoff')
  return { whole: billTotal(own), offer: billTotal(own.filter((line) => line.inOffer)), unpriced: own.filter((line) => line.rate == null) }
}
