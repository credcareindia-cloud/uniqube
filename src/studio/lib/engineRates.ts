/**
 * One rate for every line the four engines can bill. Each engine line names its rate by key, so a
 * rate is never guessed from the wording of a description.
 *
 * Boards, insulation, steel and aluminium keep the UNIQUBE data sheet row. The rest are typical UAE
 * supply-and-install figures the team is expected to edit: they are saved as "listed", not
 * "verified", until someone checks them.
 */
import type { DisciplineId, PriceSheetRow } from '../types'
import { ELEMENT_RATE_SEEDS } from './elements'

export const MARKET_RATE_SOURCE = 'Typical UAE market figure, to confirm with a supplier'

/** Keys that point at a row of the UNIQUBE data sheet. */
const LIBRARY: Record<string, string> = {
  'cement-board-12': 'uniqube-boards__cement-board__cb-12',
  'gypsum-12-fr': 'uniqube-boards__gypsum__gy-12.5-fr',
  'gypsum-15-fr': 'uniqube-boards__gypsum__gy-15-fr',
  'gypsum-12-mr': 'uniqube-boards__gypsum__gy-12-mr',
  'rockwool-150-foil': 'uniqube-insulation__rockwool__rw-150-45-foil',
  'rockwool-150': 'uniqube-insulation__rockwool__rw-150-45',
  'vapour-barrier': 'uniqube-finishes__vapour-barrier__vb-ext',
  'external-render': 'uniqube-finishes__render__terraco',
  'emulsion-paint': 'uniqube-finishes__paint__emulsion',
  'wall-tile': 'uniqube-finishes__tiles__t-300',
  'floor-tile': 'uniqube-finishes__tiles__t-600',
  'wet-waterproofing': 'uniqube-finishes__moisture__wet-wp',
  'roof-panel-100': 'uniqube-roofing__sandwich-panel__sp-100',
  'metal-deck': 'uniqube-roofing__metal-deck__deck-mesh',
  'door-glazed': 'uniqube-openings__door__d-glazed',
  'door-panelled': 'uniqube-openings__door__d-panelled',
  'door-double': 'uniqube-openings__door__d-double',
  'window-hinged': 'uniqube-openings__window__w-hinged',
  'window-sliding': 'uniqube-openings__window__w-sliding',
}

type Group = { id: string; label: string; discipline: DisciplineId }

const SUB: Group = { id: 'bill-substructure', label: 'Bill: sub structure', discipline: 'struct' }
const ARCH: Group = { id: 'bill-architecture', label: 'Bill: architecture', discipline: 'arch' }
const ELEC: Group = { id: 'bill-electrical', label: 'Bill: electrical', discipline: 'mep' }
const HVAC: Group = { id: 'bill-hvac', label: 'Bill: air conditioning and ventilation', discipline: 'mep' }
const PLUMB: Group = { id: 'bill-plumbing', label: 'Bill: plumbing and drainage', discipline: 'mep' }
const FIRE: Group = { id: 'bill-fire', label: 'Bill: fire alarm', discipline: 'mep' }

/** key, name, unit, material, labour (AED per unit, before markups). */
type Market = [key: string, label: string, unit: string, material: number, labour: number]

const MARKET: Array<[Group, Market[]]> = [
  [
    SUB,
    [
      ['excavation', 'Excavation incl. disposal on site', 'm³', 0, 26],
      ['backfill', 'Backfill with excavated material, compacted', 'm³', 0, 16],
      ['plinth-fill', 'Imported plinth fill, compacted in layers', 'm³', 32, 14],
      ['sub-base', 'Granular sub-base, compacted', 'm³', 62, 18],
      ['pcc-blinding', 'PCC blinding C15/20', 'm³', 290, 60],
      ['rcc-footing', 'Reinforced concrete C30, footings', 'm³', 340, 95],
      ['rcc-wall', 'Reinforced concrete C30, walls', 'm³', 345, 130],
      ['rcc-frame', 'Reinforced concrete C30, columns and beams', 'm³', 350, 150],
      ['rcc-slab', 'Reinforced concrete C30, slabs', 'm³', 335, 85],
      ['formwork', 'Formwork, supply, fix and strike', 'm²', 38, 32],
      ['rebar', 'Reinforcement, cut, bent and fixed', 'kg', 3.1, 0.9],
      ['dpm', 'Damp-proof membrane, 1000 gauge', 'm²', 4.5, 2.5],
      ['tanking', 'Bituminous waterproofing below ground', 'm²', 28, 14],
      ['anti-termite', 'Anti-termite treatment', 'm²', 4.5, 2],
      ['tie-rod', 'Tie rod between floors, with nuts and plates', 'nr', 32, 12],
    ],
  ],
  [
    ARCH,
    [
      ['screw-gypsum', 'Drywall screw', 'nr', 0.06, 0],
      ['screw-cement', 'Cement board screw', 'nr', 0.12, 0],
      ['gypsum-joints', 'Gypsum joint tape and compound', 'm²', 2.2, 3],
      ['cement-joints', 'Cement board joint filler and mesh tape', 'm²', 3, 3],
      ['corner-bead', 'Corner bead', 'm', 2.8, 3],
      ['perimeter-sealant', 'Acoustic sealant at floor and head', 'm', 3.5, 2.5],
      ['opening-tape', 'Flashing tape around openings', 'm', 6, 4],
      ['ceiling-frame', 'Suspended ceiling channels, furring and hangers', 'm²', 22, 12],
      ['roof-flashing', 'Roof flashing, capping and trims', 'm', 48, 18],
      ['gutter', 'Aluminium gutter', 'm', 75, 25],
      ['downpipe', 'uPVC downpipe', 'm', 38, 14],
      ['coping', 'Aluminium parapet coping', 'm', 62, 20],
      ['tile-adhesive', 'Tile adhesive', 'kg', 1.1, 0],
      ['tile-grout', 'Tile grout', 'kg', 3.5, 0],
      ['skirting', 'Tile skirting', 'm', 14, 8],
      ['screed-50', 'Sand and cement screed, 50 mm', 'm²', 16, 14],
      ['topping', 'Concrete topping on metal deck, C30', 'm³', 335, 85],
    ],
  ],
  [
    ELEC,
    [
      ['conduit-20-pvc', 'PVC conduit 20 mm, heavy gauge', 'm', 2.2, 4],
      ['conduit-25-pvc', 'PVC conduit 25 mm, heavy gauge', 'm', 3.1, 4.5],
      ['conduit-32-pvc', 'PVC conduit 32 mm, heavy gauge', 'm', 4.6, 5],
      ['conduit-20-gi', 'Steel conduit 20 mm', 'm', 9, 8],
      ['conduit-25-gi', 'Steel conduit 25 mm', 'm', 12, 9],
      ['conduit-32-gi', 'Steel conduit 32 mm', 'm', 16, 10],
      ['conduit-buried', 'Underground duct 50 mm incl. trench', 'm', 14, 26],
      ['conduit-coupling', 'Conduit coupling', 'nr', 0.6, 0],
      ['conduit-bend', 'Conduit bend', 'nr', 1.2, 0.5],
      ['conduit-saddle', 'Conduit saddle and fixing', 'nr', 0.6, 0.6],
      ['back-box-plastic', 'Back box, plastic', 'nr', 3, 4],
      ['back-box-metal', 'Back box, metal', 'nr', 6, 4],
      ['junction-box', 'Circular junction box with cover', 'nr', 3.5, 2],
      ['pull-box', 'Pull box 150 × 150 mm', 'nr', 12, 6],
      ['wire-2.5', 'Copper wire 2.5 mm², single core', 'm', 1.6, 0.6],
      ['wire-4', 'Copper wire 4 mm², single core', 'm', 2.5, 0.7],
      ['wire-6', 'Copper wire 6 mm², single core', 'm', 3.8, 0.9],
      ['led-panel', 'LED panel 600 × 600, 40 W', 'nr', 85, 25],
      ['downlight', 'LED downlight 12 W', 'nr', 35, 18],
      ['bulkhead', 'Moisture-proof bulkhead light 18 W', 'nr', 45, 20],
      ['emergency-light', 'Emergency light, 3 hour', 'nr', 140, 30],
      ['exit-sign', 'Illuminated exit sign, 3 hour', 'nr', 120, 30],
      ['light-fitting', 'Light fitting from the lighting drawing', 'nr', 75, 25],
      ['light-switch', 'Light switch, 1 or 2 gang', 'nr', 18, 10],
      ['socket', 'Twin socket outlet 13 A', 'nr', 22, 12],
      ['spur', 'Fused spur or water heater switch 20 A', 'nr', 26, 12],
      ['isolator', 'AC isolator 20 A', 'nr', 38, 15],
      ['isolator-ip65', 'Weatherproof isolator 32 A', 'nr', 75, 25],
      ['wiring-device', 'Wiring device from the power drawing', 'nr', 26, 12],
      ['db-12', 'Distribution board, 12 way, with incomer', 'nr', 850, 250],
      ['db-24', 'Distribution board, 24 way, with incomer', 'nr', 1600, 350],
      ['db-36', 'Distribution board, 36 way, with incomer', 'nr', 2200, 450],
      ['db-54', 'Distribution board, 54 way, with incomer', 'nr', 3300, 600],
      ['mcb', 'Miniature circuit breaker', 'nr', 22, 6],
      ['rccb', 'Earth leakage breaker', 'nr', 160, 15],
      ['feeder-16', 'Main cable 4 core 16 mm² Cu XLPE armoured', 'm', 48, 14],
      ['feeder-25', 'Main cable 4 core 25 mm² Cu XLPE armoured', 'm', 72, 18],
      ['feeder-35', 'Main cable 4 core 35 mm² Cu XLPE armoured', 'm', 98, 20],
      ['feeder-50', 'Main cable 4 core 50 mm² Cu XLPE armoured', 'm', 130, 24],
      ['feeder-70', 'Main cable 4 core 70 mm² Cu XLPE armoured', 'm', 180, 30],
      ['feeder-95', 'Main cable 4 core 95 mm² Cu XLPE armoured', 'm', 240, 35],
      ['feeder-120', 'Main cable 4 core 120 mm² Cu XLPE armoured', 'm', 300, 40],
      ['earth-pit', 'Earth pit with rod', 'nr', 650, 250],
      ['earth-conductor', 'Earth and bonding conductor', 'm', 28, 8],
      ['data-outlet', 'Twin data outlet', 'nr', 35, 20],
      ['cat6', 'Cat 6 cable', 'm', 2.2, 1.2],
      ['wifi-point', 'Wireless access point', 'nr', 650, 80],
      ['data-rack', 'Data cabinet with patch panel and switch', 'nr', 3200, 500],
    ],
  ],
  [
    HVAC,
    [
      ['split-2.6', 'Split AC 2.6 kW (0.75 TR)', 'nr', 1500, 350],
      ['split-3.5', 'Split AC 3.5 kW (1 TR)', 'nr', 1750, 350],
      ['split-5.3', 'Split AC 5.3 kW (1.5 TR)', 'nr', 2400, 450],
      ['split-7', 'Split AC 7 kW (2 TR)', 'nr', 3100, 500],
      ['ducted-10.5', 'Ducted split AC 10.5 kW (3 TR)', 'nr', 6200, 900],
      ['ducted-14', 'Ducted split AC 14 kW (4 TR)', 'nr', 8200, 1100],
      ['ducted-17.5', 'Ducted split AC 17.5 kW (5 TR)', 'nr', 9800, 1300],
      ['refrigerant-pipe', 'Insulated refrigerant pipe pair', 'm', 75, 25],
      ['condensate-pipe', 'Insulated condensate drain 25 mm', 'm', 14, 8],
      ['gi-duct', 'GI duct, fabricated and hung', 'm²', 62, 38],
      ['duct-insulation', 'Duct insulation', 'm²', 24, 12],
      ['flexible-duct', 'Insulated flexible duct', 'm', 28, 10],
      ['diffuser', 'Supply air diffuser', 'nr', 95, 35],
      ['return-grille', 'Return air grille', 'nr', 85, 30],
      ['thermostat', 'Wall thermostat', 'nr', 120, 40],
      ['extract-fan', 'Toilet extract fan', 'nr', 160, 60],
      ['extract-duct', 'Extract duct 150 mm', 'm', 38, 14],
      ['louvre', 'External louvre', 'nr', 120, 40],
      ['fresh-air-fan', 'Fresh air fan with filter', 'nr', 1400, 300],
    ],
  ],
  [
    PLUMB,
    [
      ['wc', 'WC suite with cistern and shattaf', 'nr', 620, 230],
      ['basin', 'Wash basin with mixer', 'nr', 280, 140],
      ['shower', 'Shower mixer and tray', 'nr', 480, 200],
      ['kitchen-sink', 'Kitchen sink with mixer', 'nr', 450, 150],
      ['urinal', 'Urinal with flush valve', 'nr', 520, 180],
      ['floor-drain', 'Floor drain', 'nr', 60, 30],
      ['water-heater', 'Electric water heater 50 L', 'nr', 480, 150],
      ['ppr-20', 'PPR pipe 20 mm with fittings', 'm', 9, 9],
      ['ppr-25', 'PPR pipe 25 mm with fittings', 'm', 12, 10],
      ['ppr-32', 'PPR pipe 32 mm with fittings', 'm', 18, 12],
      ['pipe-insulation', 'Hot water pipe insulation', 'm', 6, 4],
      ['stop-valve', 'Isolating valve', 'nr', 45, 20],
      ['upvc-50', 'uPVC waste pipe 50 mm with fittings', 'm', 14, 10],
      ['upvc-110', 'uPVC soil pipe 110 mm with fittings', 'm', 30, 14],
      ['upvc-160', 'uPVC drain 160 mm incl. trench', 'm', 52, 40],
      ['manhole', 'Inspection chamber', 'nr', 900, 500],
      ['water-tank', 'GRP water tank, per m³ stored', 'm³', 750, 150],
      ['booster-pump', 'Booster pump set', 'nr', 3800, 600],
    ],
  ],
  [
    FIRE,
    [
      ['smoke-detector', 'Addressable smoke detector', 'nr', 110, 40],
      ['heat-detector', 'Addressable heat detector', 'nr', 105, 40],
      ['call-point', 'Manual call point', 'nr', 120, 40],
      ['sounder', 'Sounder with strobe', 'nr', 145, 45],
      ['extinguisher', 'Fire extinguisher 6 kg', 'nr', 110, 20],
      ['fire-panel', 'Fire alarm panel, one loop', 'nr', 3800, 900],
      ['fire-cable', 'Fire-rated cable 2 core 1.5 mm²', 'm', 4.5, 2.5],
    ],
  ],
]

function round2(value: number) {
  return Math.round(value * 100) / 100
}

/** Rows for the price sheet, one per market rate. */
export const BILL_RATE_SEEDS: PriceSheetRow[] = MARKET.flatMap(([group, rows]) =>
  rows.map(([key, label, unit, material, labour]) => ({
    id: `bill__${key}`,
    discipline: group.discipline,
    componentId: group.id,
    componentLabel: group.label,
    materialId: key,
    materialLabel: label,
    variantId: 'std',
    variantLabel: 'Supply and install',
    unit,
    unitPrice: round2(material + labour),
    materialCost: material,
    fabCost: 0,
    installCost: labour,
    currency: 'AED',
    notes: `${MARKET_RATE_SOURCE}. Direct rate before markups. Change it here or on the BOQ.`,
    status: 'listed' as const,
    rateSource: MARKET_RATE_SOURCE,
  })),
)

const DEFAULTS = new Map<string, PriceSheetRow>([...ELEMENT_RATE_SEEDS, ...BILL_RATE_SEEDS].map((row) => [row.id, row]))

/** Price-sheet row id for a rate key. */
export function rateRowId(key: string): string {
  return LIBRARY[key] ?? `bill__${key}`
}

/** UNIQUBE data sheet rates price supply only: their site labour comes from the installation figure. */
export function labourIncluded(key: string): boolean {
  if (!(key in LIBRARY)) return true
  return /^(door|window|wall-tile|floor-tile|emulsion|external-render|wet-)/.test(key)
}

/** The project's rate for a key, or the built-in one when the sheet has no such row. */
export function rateFor(sheet: PriceSheetRow[] | Map<string, PriceSheetRow>, key: string | null | undefined): PriceSheetRow | null {
  if (!key) return null
  const id = rateRowId(key)
  const own = sheet instanceof Map ? sheet.get(id) : sheet.find((row) => row.id === id)
  return own ?? DEFAULTS.get(id) ?? null
}

/** Every key an engine may use, for the coverage test. */
export const RATE_KEYS: string[] = [...Object.keys(LIBRARY), ...BILL_RATE_SEEDS.map((row) => row.materialId)]

/** Add bill rates a saved sheet does not have yet. Rates already there are left alone. */
export function withBillRates(rows: PriceSheetRow[]): PriceSheetRow[] {
  const have = new Set(rows.map((row) => row.id))
  const missing = BILL_RATE_SEEDS.filter((row) => !have.has(row.id))
  return missing.length ? [...rows, ...missing.map((row) => ({ ...row }))] : rows
}
