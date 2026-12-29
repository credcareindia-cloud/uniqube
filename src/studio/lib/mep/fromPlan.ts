import { buildNetwork, sheetId, type MepPlanLayout } from './network'
import type { FixtureRow, LegendEntry, MepBuilding, MepCircuit, MepDrawing, MepModule, MepRoute, MepSettings, MepUnit, SheetMark } from './types'

export type { MepPlanLayout } from './network'

interface Symbol {
  description: string
  module: MepModule
  /** Rate for one of these. Null when another line carries the cost. */
  rateKey: string | null
  /** False for items that follow from the design, such as the board or a stack. */
  countable: boolean
}

/** Every symbol the plan layout can place. */
export const CATALOG: Record<string, Symbol> = {
  LP: { description: 'LED panel 600 × 600, 40 W', module: 'ceiling', rateKey: 'led-panel', countable: true },
  DL: { description: 'LED downlight 12 W', module: 'ceiling', rateKey: 'downlight', countable: true },
  BL: { description: 'Moisture-proof bulkhead 18 W', module: 'ceiling', rateKey: 'bulkhead', countable: true },
  EL: { description: 'Emergency light', module: 'ceiling', rateKey: 'emergency-light', countable: true },
  EX: { description: 'Exit sign', module: 'ceiling', rateKey: 'exit-sign', countable: true },
  SW: { description: 'Light switch', module: 'ceiling', rateKey: 'light-switch', countable: true },
  SO: { description: 'Twin socket outlet', module: 'wall', rateKey: 'socket', countable: true },
  SP: { description: 'Water heater switch', module: 'wall', rateKey: 'spur', countable: true },
  IS: { description: 'AC isolator at the outdoor unit', module: 'wall', rateKey: 'isolator-ip65', countable: true },
  DB: { description: 'Distribution board', module: 'wall', rateKey: null, countable: false },
  EP: { description: 'Earth pit and incoming supply', module: 'wall', rateKey: null, countable: false },
  DO: { description: 'Twin data outlet', module: 'wall', rateKey: 'data-outlet', countable: true },
  AP: { description: 'Wireless access point', module: 'wall', rateKey: 'wifi-point', countable: true },
  RK: { description: 'Data cabinet', module: 'wall', rateKey: null, countable: false },
  AC: { description: 'Wall split AC, indoor unit', module: 'mechanical', rateKey: null, countable: true },
  DU: { description: 'Ducted AC, indoor unit', module: 'mechanical', rateKey: null, countable: true },
  OU: { description: 'AC outdoor unit', module: 'mechanical', rateKey: null, countable: false },
  SD: { description: 'Supply air diffuser', module: 'mechanical', rateKey: 'diffuser', countable: true },
  RG: { description: 'Return air grille', module: 'mechanical', rateKey: 'return-grille', countable: true },
  EF: { description: 'Extract fan', module: 'mechanical', rateKey: 'extract-fan', countable: true },
  WC: { description: 'WC suite', module: 'plumbing', rateKey: 'wc', countable: true },
  UR: { description: 'Urinal', module: 'plumbing', rateKey: 'urinal', countable: true },
  BAS: { description: 'Wash basin', module: 'plumbing', rateKey: 'basin', countable: true },
  SHW: { description: 'Shower', module: 'plumbing', rateKey: 'shower', countable: true },
  SNK: { description: 'Sink', module: 'plumbing', rateKey: 'kitchen-sink', countable: true },
  FD: { description: 'Floor drain', module: 'plumbing', rateKey: 'floor-drain', countable: true },
  WH: { description: 'Water heater 50 L', module: 'plumbing', rateKey: 'water-heater', countable: true },
  SV: { description: 'Isolating valve', module: 'plumbing', rateKey: 'stop-valve', countable: true },
  RS: { description: 'Water riser', module: 'plumbing', rateKey: null, countable: false },
  ST: { description: 'Soil and vent stack', module: 'plumbing', rateKey: null, countable: false },
  IC: { description: 'Inspection chamber', module: 'plumbing', rateKey: null, countable: false },
  SM: { description: 'Smoke detector', module: 'fire', rateKey: 'smoke-detector', countable: true },
  HD: { description: 'Heat detector', module: 'fire', rateKey: 'heat-detector', countable: true },
  SR: { description: 'Sounder with strobe', module: 'fire', rateKey: 'sounder', countable: true },
  CP: { description: 'Manual call point', module: 'fire', rateKey: 'call-point', countable: true },
  FE: { description: 'Fire extinguisher', module: 'fire', rateKey: 'extinguisher', countable: true },
  FP: { description: 'Fire alarm panel', module: 'fire', rateKey: null, countable: false },
}

const SHEETS: Array<{ id: string; title: string; module: MepModule }> = [
  { id: sheetId('lighting'), title: 'Lighting', module: 'ceiling' },
  { id: sheetId('power'), title: 'Power', module: 'wall' },
  { id: sheetId('data'), title: 'Data', module: 'wall' },
  { id: sheetId('mechanical'), title: 'Air conditioning and ventilation', module: 'mechanical' },
  { id: sheetId('plumbing'), title: 'Plumbing and drainage', module: 'plumbing' },
  { id: sheetId('fire'), title: 'Fire alarm', module: 'fire' },
]

export interface PlanMep {
  drawings: MepDrawing[]
  legend: LegendEntry[]
  fixtures: FixtureRow[]
  marks: SheetMark[]
  routes: MepRoute[]
  circuits: MepCircuit[]
  units: MepUnit[]
  building: MepBuilding
}

export interface PlanLevels {
  /** Floor to floor, metres. */
  heightM: number
  storeys: number
}

export function mepFromPlan(layout: MepPlanLayout, settings: MepSettings, levels: PlanLevels): PlanMep {
  const net = buildNetwork(layout, settings, levels.heightM)
  const used = SHEETS.filter((sheet) => net.marks.some((mark) => mark.drawingId === sheet.id))
  const drawings: MepDrawing[] = used.map((sheet) => ({
    id: sheet.id,
    name: 'Sub structure plan',
    title: sheet.title,
    number: '',
    floor: levels.storeys > 1 ? `Typical floor × ${levels.storeys}` : 'Ground floor',
    module: sheet.module,
    pageNumber: 1,
    pageWidth: 0,
    pageHeight: 0,
  }))
  const legend: LegendEntry[] = []
  const fixtures: FixtureRow[] = []
  for (const drawing of drawings) {
    const counts = new Map<string, number>()
    for (const mark of net.marks) if (mark.drawingId === drawing.id) counts.set(mark.code, (counts.get(mark.code) ?? 0) + 1)
    for (const [code, spec] of Object.entries(CATALOG)) {
      const count = counts.get(code) ?? 0
      if (!count) continue
      const id = `${drawing.id}-${code}`
      legend.push({ id, code, description: spec.description, module: drawing.module as MepModule })
      if (!spec.countable) continue
      fixtures.push({ id, drawingId: drawing.id, code, description: spec.description, module: drawing.module as MepModule, floor: drawing.floor, count, planCount: count, gang: 1, source: 'counted' })
    }
  }
  return {
    drawings,
    legend,
    fixtures,
    marks: net.marks,
    routes: net.routes,
    circuits: net.circuits,
    units: net.units,
    building: { ...net.building, storeys: levels.storeys, meanWallHeightM: levels.heightM },
  }
}

export function planDrawings(drawings: MepDrawing[]) {
  if (!drawings.length) return true
  return drawings.every((drawing) => drawing.id.startsWith('plan:') || (/MEP/i.test(drawing.name) && !/ARCH/i.test(drawing.name)))
}

const ELECTRICAL_SHEETS = new Set([sheetId('lighting'), sheetId('power')])
/** Supplies that no lighting or power sheet shows, so they come from the layout either way. */
const ALWAYS = new Set(['ac-supply', 'feeder'])

/** Fresh layout, with every count someone typed put back on top. */
function keepTyped(built: FixtureRow[], current: FixtureRow[]): FixtureRow[] {
  const typed = new Map(current.filter((row) => row.source === 'manual' && row.drawingId.startsWith('plan:')).map((row) => [row.id, row]))
  return built.map((row) => {
    const own = typed.get(row.id)
    return own ? { ...row, count: own.count, description: own.description, source: 'manual' as const } : row
  })
}

export function mergePlanTrades(
  current: { drawings: MepDrawing[]; legend: LegendEntry[]; fixtures: FixtureRow[]; marks: SheetMark[] },
  built: PlanMep,
): PlanMep {
  const isReal = (id: string) => !id.startsWith('plan:')
  const real = current.drawings.filter((drawing) => isReal(drawing.id) && (drawing.module === 'wall' || drawing.module === 'ceiling' || drawing.module === 'underground'))
  const realIds = new Set(real.map((drawing) => drawing.id))
  const hasFixtures = current.fixtures.some((row) => realIds.has(row.drawingId) && row.count > 0)
  if (!hasFixtures) return { ...built, fixtures: keepTyped(built.fixtures, current.fixtures) }
  // The client's own lighting and power sheets win over the layout. Everything else still comes from it.
  const keep = (id: string) => !ELECTRICAL_SHEETS.has(id)
  return {
    ...built,
    drawings: [...real, ...built.drawings.filter((drawing) => keep(drawing.id))],
    legend: [...current.legend.filter((entry) => !entry.id.startsWith('plan:')), ...built.legend.filter((entry) => keep(entry.id.slice(0, entry.id.lastIndexOf('-'))))],
    fixtures: [
      ...current.fixtures.filter((row) => realIds.has(row.drawingId)),
      ...keepTyped(built.fixtures.filter((row) => keep(row.drawingId) || row.code === 'IS' || row.code === 'SP'), current.fixtures),
    ],
    marks: [...current.marks.filter((mark) => realIds.has(mark.drawingId)), ...built.marks.filter((mark) => keep(mark.drawingId))],
    routes: built.routes.filter((route) => keep(route.drawingId) || ALWAYS.has(route.kind)),
    circuits: built.circuits.filter((circuit) => circuit.id.startsWith('A') || circuit.id.startsWith('W')),
  }
}
