import type { OpeningList, OpeningRow } from '../foundation/types'

export interface ArchOpening {
  id: string
  type: 'door' | 'window' | 'gap'
  widthMm: number
  /** Start along the wall axis, plan millimetres. */
  position: number
  /** Null uses the height in Settings. */
  heightMm: number | null
  tag: string
  name: string
}

export interface ArchWall {
  id: string
  external: boolean
  lengthMm: number
  axis: 'h' | 'v'
  pos: number
  a: number
  b: number
  thickness: number
  openings: ArchOpening[]
}

export interface ArchRoom {
  id: string
  label: string
  category: string
  areaM2: number
  bbox: { x0: number; y0: number; x1: number; y1: number }
}

export interface ArchLevel {
  id: string
  name: string
  /** Floor to floor. */
  heightMm: number | null
  /** Floor to the underside of the framing above: the height that is boarded inside. */
  clearMm: number | null
}

export interface ArchParapet {
  lengthMm: number
  heightMm: number
}

export interface ArchRoof {
  kind: 'flat' | 'pitched'
  /** Area to cover, on the slope. */
  areaM2: number
  planM2: number
  eavesM: number
  flashingM: number
}

export interface ArchPoint {
  x: number
  y: number
}

/** What architecture is allowed to measure. Lengths are millimetres from the plan. */
export interface ArchSource {
  foundationReady: boolean
  footprintM2: number
  perimeterM: number
  footprint: ArchPoint[]
  walls: ArchWall[]
  rooms: ArchRoom[]
  levels: ArchLevel[]
  parapet: ArchParapet | null
  roof: ArchRoof | null
  openings: OpeningList
}

export interface ArchSettings {
  doorHeightMm: number | null
  windowHeightMm: number | null
  /** The team's corrected door and window list, and the drawing list it was made from. */
  openings?: { base: string; rows: OpeningRow[] } | null
}

export type ArchSection =
  | 'External walls'
  | 'Partitions'
  | 'Wet rooms'
  | 'Ceilings'
  | 'Roof'
  | 'Upper floors'
  | 'Doors and windows'
  | 'Finishes'

export interface ArchLine {
  code: string
  description: string
  /** Quantity to buy, waste included. */
  qty: number
  netQty: number
  wastePct: number
  unit: 'm2' | 'm3' | 'm' | 'nr' | 'kg'
  basis: 'calculated' | 'counted'
  /** `measured` lines are areas for information. `bill` lines are priced. */
  group: 'measured' | 'bill'
  section: ArchSection | 'Areas'
  /** Shell is in the standard UNIQUBE offer. Finish is normally by others. */
  scope: 'shell' | 'finish'
  rateKey: string | null
  /** The takeoff element this belongs to, so a line drawn on the canvas is not billed twice. */
  elementId: string | null
  note: string
}

export interface ArchFlag {
  id: string
  level: 'red' | 'amber'
  text: string
}

export interface ArchSummary {
  storeys: number
  occupiedM2: number | null
  wetM2: number | null
  dryM2: number | null
  meanWallHeightM: number | null
  doors: number
  windows: number
}

export interface ArchResult {
  lines: ArchLine[]
  flags: ArchFlag[]
  summary: ArchSummary
  ranAt: string
}

export interface ArchState {
  version?: number
  settings: ArchSettings
  result: ArchResult | null
}
