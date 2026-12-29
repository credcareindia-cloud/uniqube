/** Dry cost rows with no I/O, so they can be tested. dryCost.ts loads, saves and feeds them. */
import type { TakeoffLine } from '../types'
import { DEFAULT_LABOUR_DAY_RATE, findNorm, labourFor } from './labourNorms'

export interface SourceLine {
  key: string
  source: string
  code: string
  description: string
  qty: number | null
  unit: string
  rate: number | null
  /** The rate already pays for the site labour, so no labour row is needed. */
  labourIn: boolean
}

export interface MaterialRow {
  id: string
  sourceKey: string | null
  source: string
  code: string
  description: string
  qty: number | null
  unit: string
  rate: number | null
  remarks: string
  /** A person or an agent typed this rate: refreshes keep it. Otherwise it follows Costing. */
  rateTyped?: boolean
}

export interface LabourRow {
  id: string
  sourceKey: string | null
  source: string
  code: string
  trade: string
  description: string
  gang: number | null
  qty: number | null
  unit: string
  rate: number | null
  remarks: string
  /** A person typed this rate: model refreshes keep it. */
  rateTyped?: boolean
  /** A person typed the gang-days: model refreshes keep them. */
  qtyTyped?: boolean
}

export interface DryCostSheet {
  material: MaterialRow[]
  labour: LabourRow[]
  dismissedMaterial: string[]
  dismissedLabour: string[]
  /** Which saved copy this came from. The server refuses a save based on an older one. */
  rev?: string | null
}

/** The sheet was saved by an agent or a colleague since this copy was loaded. */
export class DryCostConflict extends Error {}

export function emptyDryCost(): DryCostSheet {
  return { material: [], labour: [], dismissedMaterial: [], dismissedLabour: [] }
}

export function blankMaterial(): MaterialRow {
  return {
    id: crypto.randomUUID(),
    sourceKey: null,
    source: 'Manual',
    code: '',
    description: '',
    qty: null,
    unit: '',
    rate: null,
    remarks: '',
  }
}

export function blankLabour(): LabourRow {
  return {
    id: crypto.randomUUID(),
    sourceKey: null,
    source: 'Manual',
    code: '',
    trade: '',
    description: '',
    gang: null,
    qty: null,
    unit: 'day',
    rate: null,
    remarks: '',
  }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function keys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function asMaterial(value: unknown): MaterialRow | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<MaterialRow>
  if (typeof row.id !== 'string') return null
  return {
    id: row.id,
    sourceKey: typeof row.sourceKey === 'string' ? row.sourceKey : null,
    source: text(row.source) || 'Manual',
    code: text(row.code),
    description: text(row.description),
    qty: num(row.qty),
    unit: text(row.unit),
    rate: num(row.rate),
    remarks: text(row.remarks),
    // Older sheets did not say who set the rate; keep it.
    rateTyped: row.rateTyped ?? num(row.rate) != null,
  }
}

function asLabour(value: unknown): LabourRow | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<LabourRow>
  if (typeof row.id !== 'string') return null
  return {
    id: row.id,
    sourceKey: typeof row.sourceKey === 'string' ? row.sourceKey : null,
    source: text(row.source) || 'Manual',
    code: text(row.code),
    trade: text(row.trade),
    description: text(row.description),
    gang: num(row.gang),
    qty: num(row.qty),
    unit: text(row.unit),
    rate: num(row.rate),
    remarks: text(row.remarks),
    rateTyped: row.rateTyped === true,
    qtyTyped: row.qtyTyped === true,
  }
}

export function asDryCost(value: unknown): DryCostSheet | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Partial<DryCostSheet>
  return {
    material: Array.isArray(body.material) ? body.material.map(asMaterial).filter((row): row is MaterialRow => row !== null) : [],
    labour: Array.isArray(body.labour) ? body.labour.map(asLabour).filter((row): row is LabourRow => row !== null) : [],
    dismissedMaterial: keys(body.dismissedMaterial),
    dismissedLabour: keys(body.dismissedLabour),
    rev: typeof body.rev === 'string' ? body.rev : null,
  }
}

/** What a save would write, to tell a real change from a redraw. */
export function dryCostPrint(sheet: DryCostSheet | null): string {
  if (!sheet) return ''
  const { rev: _rev, ...content } = sheet
  return JSON.stringify(content)
}

/** Measured work whose labour the offer prices from the productivity model. */
export const LABOUR_IN_SCOPE = new Set(['Sub structure', 'Super structure', 'Architecture', 'MEP'])

const GONE = 'No longer on the bill'

/** Gang-days and rate for one source line, or a blank row asking for gang-days when no norm fits. */
function labourFields(source: SourceLine, dayRate: number): Pick<LabourRow, 'trade' | 'gang' | 'qty' | 'unit' | 'rate' | 'remarks'> {
  const norm = source.qty != null && source.qty > 0 ? findNorm(source) : null
  if (!norm || source.qty == null) {
    return { trade: source.source, gang: null, qty: null, unit: 'gang-day', rate: null, remarks: 'No productivity norm: enter gang-days and gang rate' }
  }
  const labour = labourFor(source.qty, norm, dayRate)
  return { trade: norm.trade, gang: labour.gang, qty: labour.gangDays, unit: 'gang-day', rate: labour.gangDayRate, remarks: labour.basis }
}

/**
 * Rows follow the bill: quantity, unit and rate refresh, new lines arrive, lines that left the bill
 * go. A rate or gang-days a person typed always stays, and a typed row that left the bill is kept
 * at zero with a remark. Labour rows are gang-days from the productivity norms.
 */
export function mergeDryCost(saved: DryCostSheet | null, sources: SourceLine[], dayRate: number = DEFAULT_LABOUR_DAY_RATE): DryCostSheet {
  const sheet = saved ?? emptyDryCost()
  const skipMaterial = new Set(sheet.dismissedMaterial)
  const skipLabour = new Set(sheet.dismissedLabour)
  const live = new Map(sources.map((source) => [source.key, source]))
  const keep = <T extends MaterialRow | LabourRow>(rows: T[], skip: Set<string>, wanted: (source: SourceLine) => boolean, typed: (row: T) => boolean): T[] =>
    rows.flatMap((row) => {
      if (!row.sourceKey) return [row]
      if (skip.has(row.sourceKey)) return []
      const source = live.get(row.sourceKey)
      if (source && wanted(source)) return [row.remarks === GONE ? { ...row, remarks: '' } : row]
      return typed(row) ? [{ ...row, qty: 0, remarks: GONE }] : []
    })
  const oldMaterial = new Map(keep(sheet.material, skipMaterial, () => true, (row) => row.rateTyped === true && row.rate != null).map((row) => [row.id, row]))
  const oldLabour = new Map(keep(sheet.labour, skipLabour, (source) => !source.labourIn, (row) => row.rateTyped === true || row.qtyTyped === true).map((row) => [row.id, row]))
  const materialByKey = new Map([...oldMaterial.values()].filter((row) => row.sourceKey).map((row) => [row.sourceKey as string, row]))
  const labourByKey = new Map([...oldLabour.values()].filter((row) => row.sourceKey).map((row) => [row.sourceKey as string, row]))
  const material: MaterialRow[] = []
  const labour: LabourRow[] = []
  // Bill order first, then the rows added by hand.
  for (const source of sources) {
    if (!skipMaterial.has(source.key)) {
      const old = materialByKey.get(source.key)
      if (old) oldMaterial.delete(old.id)
      const typed = Boolean(old?.rateTyped) && old?.rate !== source.rate
      material.push({
        id: old?.id ?? source.key,
        sourceKey: source.key,
        source: source.source,
        code: old?.code || source.code,
        description: old?.description || source.description,
        qty: source.qty,
        unit: source.unit,
        rate: typed ? old!.rate : source.rate,
        remarks: old?.remarks ?? '',
        rateTyped: typed,
      })
    }
    if (skipLabour.has(source.key) || source.labourIn) continue
    const fields = labourFields(source, dayRate)
    const old = labourByKey.get(source.key)
    if (old) oldLabour.delete(old.id)
    labour.push({
      id: old?.id ?? `${source.key}:labour`,
      sourceKey: source.key,
      source: source.source,
      code: old?.code || source.code,
      description: old?.description || source.description,
      ...fields,
      ...(old?.qtyTyped ? { qty: old.qty, gang: old.gang } : {}),
      ...(old?.rateTyped ? { rate: old.rate } : {}),
      rateTyped: old?.rateTyped === true,
      qtyTyped: old?.qtyTyped === true,
    })
  }
  return { material: [...material, ...oldMaterial.values()], labour: [...labour, ...oldLabour.values()], dismissedMaterial: sheet.dismissedMaterial, dismissedLabour: sheet.dismissedLabour, rev: sheet.rev ?? null }
}

/** Installation labour the offer uses: measured lines only (takeoff rates already carry labour). */
export function inScopeLabour(sheet: DryCostSheet): { amount: number; gangDays: number; unmatched: number } {
  const rows = sheet.labour.filter((row) => LABOUR_IN_SCOPE.has(row.source))
  return {
    amount: sheetTotal(rows),
    gangDays: Math.round(rows.reduce((sum, row) => sum + (row.unit === 'gang-day' ? row.qty ?? 0 : 0), 0) * 10) / 10,
    unmatched: rows.filter((row) => row.remarks !== GONE && (row.qty == null || row.rate == null)).length,
  }
}

export function lineAmount(qty: number | null, rate: number | null): number | null {
  if (qty == null || rate == null) return null
  return Math.round(qty * rate * 100) / 100
}

export function sheetTotal(rows: Array<{ qty: number | null; rate: number | null }>): number {
  return Math.round(rows.reduce((sum, row) => sum + (lineAmount(row.qty, row.rate) ?? 0), 0) * 100) / 100
}

const unitText = (unit: string) => (unit === 'm2' ? 'm²' : unit === 'm3' ? 'm³' : unit)
export function takeoffSources(lines: TakeoffLine[]): SourceLine[] {
  return lines
    .filter((line) => line.quantity > 0)
    .map((line) => ({
      key: `takeoff:${line.id}`,
      source: 'Takeoff',
      code: line.tag || line.element || '',
      description: [line.system, line.type, line.notes].filter(Boolean).join(' · '),
      qty: line.quantity,
      unit: unitText(line.unit),
      rate: line.unitPrice > 0 ? line.unitPrice : null,
      labourIn: true,
    }))
}
