export type MepModule = 'wall' | 'ceiling' | 'underground' | 'mechanical' | 'plumbing' | 'fire'

export interface MepDrawing {
  id: string
  name: string
  title: string
  number: string
  floor: string
  module: MepModule | 'unknown'
  pageNumber: number
  pageWidth: number
  pageHeight: number
}

export interface SheetMark {
  id: string
  drawingId: string
  code: string
  room?: string
  x: number
  y: number
}

export interface LegendEntry {
  id: string
  code: string
  description: string
  module: MepModule
}

export interface FixtureRow {
  id: string
  drawingId: string
  code: string
  description: string
  module: MepModule
  floor: string
  /** Fixtures read from the sheet or typed by the engineer. */
  count: number
  /** Fixtures that share one back box. 1 means one box per fixture. */
  gang: number
  source: 'counted' | 'manual'
  /** What the plan layout gave, so a typed count can scale the pipes and conduits that serve it. */
  planCount?: number
}

export type MepRouteKind =
  | 'lighting'
  | 'switch'
  | 'power'
  | 'ac-supply'
  | 'feeder'
  | 'data'
  | 'refrigerant'
  | 'condensate'
  | 'duct'
  | 'flexible'
  | 'extract'
  | 'cold'
  | 'hot'
  | 'soil'
  | 'waste'
  | 'drain'
  | 'fire-loop'

/** One run of conduit, pipe or duct, in plan millimetres. */
export interface MepRoute {
  id: string
  drawingId: string
  kind: MepRouteKind
  points: Array<{ x: number; y: number }>
  lengthM: number
  /** Vertical metres that belong to this run: down to a socket, up from a board. */
  dropM: number
  bends: number
  circuit: string | null
  size: string
  /** Copper size in mm², for electrical runs. */
  wire?: string
  /** Metres of data cable back to the cabinet for the outlet at the end of this run. */
  cableM?: number
  flowLs?: number
  deviceCode?: string
}

export interface MepCircuit {
  id: string
  drawingId: string
  breakerA: number
  wire: string
  conduit: string
  points: number
  watts: number
}

export interface MepUnit {
  id: string
  room: string
  loadKw: number
  sizeKw: number
  ducted: boolean
}

export interface SanitaryCounts {
  wc: number | null
  basin: number | null
  shower: number | null
  sink: number | null
}

export interface MepSettings {
  conduitMaterial: 'PVC' | 'EMT' | 'GI'
  boxMaterial: 'plastic' | 'metal'
  wallConduitMm: number
  ceilingConduitMm: number
  /** Vertical drop per in-wall fixture. 3 m is the configured assumption. */
  wallDropM: number
  /** Horizontal run per ceiling fixture when the route is not measured. */
  ceilingRunM: number
  allowancePct: number
  undergroundInScope: boolean
  undergroundLengthM: number | null
  undergroundConduitMm: number
  mechanicalInScope: boolean
  /** Cooling watts per square metre of occupied floor. Empty until the engineer sets it. */
  coolingWm2: number | null
  occupancy: number | null
  freshAirLsPerPerson: number | null
  wetAirChanges: number | null
  plumbingInScope: boolean
  sanitary: SanitaryCounts
  /** Waste run per sanitary fitting when the pipe route is not measured. */
  wasteRunM: number | null
  fireInScope: boolean
  dataInScope: boolean
}

/** Areas taken from the approved architecture bill. Null means that measure does not exist yet. */
export interface MepBuilding {
  occupiedM2: number | null
  wetM2: number | null
  storeys: number | null
  meanWallHeightM: number | null
  /** People the rooms are sized for, from the room types. */
  people?: number
}

export type QtyBasis = 'counted' | 'measured' | 'estimated' | 'calculated' | 'manual'

export type MepSection =
  | 'Lighting'
  | 'Power'
  | 'Boards and main cables'
  | 'Data'
  | 'Air conditioning'
  | 'Ventilation'
  | 'Water supply'
  | 'Drainage'
  | 'Fire alarm'

export interface MepBoqLine {
  code: string
  module: MepSection
  description: string
  base: number
  extra: number
  final: number
  unit: 'nr' | 'm' | 'm²' | 'm³'
  kind: 'fixture' | 'material'
  basis: QtyBasis
  rateKey: string
  /** How the quantity was reached, in one sentence. */
  note: string
}

export interface MepFlag {
  id: string
  level: 'red' | 'amber'
  text: string
}

export interface MepResult {
  boq: MepBoqLine[]
  flags: MepFlag[]
  /** Headline design figures for the panel. */
  design: { coolingKw: number; loadKw: number; mainA: number; circuits: number; freshAirLs: number; people: number }
  ranAt: string
}

export interface MepInputs {
  drawings: MepDrawing[]
  legend: LegendEntry[]
  fixtures: FixtureRow[]
  marks: SheetMark[]
  routes: MepRoute[]
  circuits: MepCircuit[]
  units: MepUnit[]
  settings: MepSettings
  building: MepBuilding | null
}

export interface MepState {
  /** Rules version the saved figures were made with. */
  version?: number
  inputs: MepInputs
  result: MepResult | null
}
