import { withBillRates } from './engineRates'
import type { PriceSheetRow } from '../types'
import { isUnpriced, rateAmount } from './rateCard'
import {
  ELEMENT_RATE_SEEDS,
  RATE_SCHEDULE_DATE,
  RATE_SCHEDULE_SOURCE,
  withElementRates,
} from './elements'
import { COMPONENTS, MATERIALS_BY_COMPONENT } from './projectCatalog'

export type { PriceSheetRow }

const STORAGE_KEY = 'estimation-price-sheet-v1'
const MARKET_SOURCE = 'UAE Hamriyah 2026 market schedule — confirm with procurement'

function defaultUnit(materialLabel: string, variantLabel: string): string {
  const t = `${materialLabel} ${variantLabel}`.toLowerCase()
  if (/\b(door|window|panel|nos|unit|fitting|fixture|luminaire|detector|mdb|smdb|db|wc|basin|shower|tree|hydrant|cctv|access|tank|soakaway)\b/.test(t))
    return 'nos'
  if (/\b(pipe|duct|cable|railing|beam|column|profile|trench|kerb|fence|drain)\b/.test(t)) return 'lm'
  if (/\b(concrete|earth|fill|excavation|compaction|raft|pile)\b/.test(t)) return 'm³'
  if (/\b(kg|rebar|bar)\b/.test(t)) return 'kg'
  return 'm²'
}

/** Direct AED rates for catalog extras not on the UNIQUBE LGS data sheet. */
function catalogQuote(
  componentId: string,
  materialId: string,
  variantId: string,
  materialLabel: string,
  variantLabel: string,
): { unit: string; material: number; labour: number } {
  let unit = defaultUnit(materialLabel, variantLabel)
  const id = `${componentId}/${materialId}/${variantId}`
  const table: Record<string, [number, number]> = {
    // Arch — external
    'arch-external/ext-gypsum/std': [8.68, 10],
    'arch-external/ext-gypsum/mr': [8.68, 10],
    'arch-external/ext-gypsum/fr': [8.68, 10],
    'arch-external/ext-gypsum/acoustic': [14.5, 12],
    'arch-external/ext-cement-board/6mm': [19.1, 10],
    'arch-external/ext-cement-board/9mm': [17.95, 10],
    'arch-external/ext-cement-board/12mm': [21.77, 12],
    'arch-external/ext-cement-board/fibre': [28, 12],
    'arch-external/ext-render/acrylic': [28, 12],
    'arch-external/ext-render/silicone': [36, 14],
    'arch-external/ext-render/mineral': [32, 14],
    'arch-external/ext-stone/natural': [280, 85],
    'arch-external/ext-stone/engineered': [190, 70],
    'arch-external/ext-stone/veneer': [160, 55],
    // Arch — internal
    'arch-internal/int-gypsum/std': [8.68, 10],
    'arch-internal/int-gypsum/mr': [8.68, 10],
    'arch-internal/int-gypsum/fr': [10.76, 10],
    'arch-internal/int-gypsum/impact': [16, 12],
    'arch-internal/int-paint/emulsion': [20, 10],
    'arch-internal/int-paint/enamel': [24, 12],
    'arch-internal/int-paint/texture': [9.93, 10],
    'arch-internal/int-tiles/ceramic': [35, 10],
    'arch-internal/int-tiles/porcelain': [40, 10],
    'arch-internal/int-tiles/mosaic': [85, 18],
    // Roof
    'arch-roof/roof-membrane/bitumen': [42, 12],
    'arch-roof/roof-membrane/tpo': [210, 30],
    'arch-roof/roof-membrane/pvc': [95, 18],
    'arch-roof/roof-metal/gi': [78, 16],
    'arch-roof/roof-metal/alu': [140, 18],
    'arch-roof/roof-metal/standing': [165, 22],
    'arch-roof/roof-tile/clay': [72, 18],
    'arch-roof/roof-tile/concrete': [58, 16],
    // Floor
    'arch-floor/flr-tile/porcelain': [40, 10],
    'arch-floor/flr-tile/ceramic': [35, 10],
    'arch-floor/flr-tile/vitrified': [48, 12],
    'arch-floor/flr-wood/engineered': [265, 10],
    'arch-floor/flr-wood/laminate': [55, 10],
    'arch-floor/flr-wood/solid': [380, 25],
    'arch-floor/flr-epoxy/self-level': [72, 22],
    'arch-floor/flr-epoxy/flakes': [95, 28],
    // Doors (per m² of leaf, matching UNIQUBE openings)
    'arch-doors/door-aluminium/swing': [670, 0],
    'arch-doors/door-aluminium/sliding': [720, 0],
    'arch-doors/door-aluminium/pivot': [890, 0],
    'arch-doors/door-aluminium/folding': [980, 0],
    'arch-doors/door-timber/flush': [420, 80],
    'arch-doors/door-timber/panel': [520, 90],
    'arch-doors/door-timber/fire': [780, 110],
    'arch-doors/door-glass/frameless': [950, 0],
    'arch-doors/door-glass/framed': [820, 0],
    // Windows per m²
    'arch-windows/win-aluminium/casement': [725, 0],
    'arch-windows/win-aluminium/sliding': [775, 0],
    'arch-windows/win-aluminium/fixed': [1000, 0],
    'arch-windows/win-aluminium/awning': [740, 0],
    'arch-windows/win-upvc/casement': [480, 40],
    'arch-windows/win-upvc/sliding': [510, 40],
    'arch-windows/win-glazing/sg': [180, 20],
    'arch-windows/win-glazing/dg': [320, 25],
    'arch-windows/win-glazing/tg': [480, 30],
    'arch-windows/win-glazing/laminated': [390, 28],
    // Curtain wall
    'arch-curtain-wall/cw-system/stick': [780, 70],
    'arch-curtain-wall/cw-system/unitized': [980, 90],
    'arch-curtain-wall/cw-system/semi': [880, 80],
    'arch-curtain-wall/cw-finish/anodized': [45, 8],
    'arch-curtain-wall/cw-finish/powder': [38, 8],
    'arch-curtain-wall/cw-finish/pvdf': [62, 10],
    // Partitions
    'arch-partitions/part-gypsum/single': [28, 18],
    'arch-partitions/part-gypsum/double': [42, 22],
    'arch-partitions/part-gypsum/acoustic': [68, 26],
    'arch-partitions/part-glass/clear': [320, 60],
    'arch-partitions/part-glass/frosted': [360, 60],
    'arch-partitions/part-glass/switchable': [980, 80],
    // Ceilings
    'arch-ceilings/ceil-gypsum/flush': [8.68, 10],
    'arch-ceilings/ceil-gypsum/coffered': [22, 16],
    'arch-ceilings/ceil-gypsum/perforated': [28, 16],
    'arch-ceilings/ceil-grid/mineral': [32, 12],
    'arch-ceilings/ceil-grid/metal': [48, 14],
    'arch-ceilings/ceil-grid/wood': [85, 18],
    // Railings
    'arch-railings/rail-ss/304': [420, 80],
    'arch-railings/rail-ss/316': [520, 90],
    'arch-railings/rail-glass/frameless': [540, 80],
    'arch-railings/rail-glass/standoff': [620, 90],
    'arch-railings/rail-alu/powder': [280, 50],
    'arch-railings/rail-alu/anodized': [310, 50],
    // Cladding
    'arch-cladding/clad-acp/3mm': [78, 18],
    'arch-cladding/clad-acp/4mm': [92, 20],
    'arch-cladding/clad-acp/fr': [118, 22],
    'arch-cladding/clad-hpl/6mm': [145, 28],
    'arch-cladding/clad-hpl/8mm': [168, 30],
    // Wet areas
    'arch-wet-areas/wet-tile/ceramic': [35, 10],
    'arch-wet-areas/wet-tile/porcelain': [40, 10],
    'arch-wet-areas/wet-wp/cementitious': [24.2, 5],
    'arch-wet-areas/wet-wp/liquid': [32, 8],
    // Structure
    'struct-columns/col-rcc/m25': [420, 60],
    'struct-columns/col-rcc/m30': [460, 60],
    'struct-columns/col-rcc/m40': [520, 70],
    'struct-columns/col-steel/uc': [14, 0],
    'struct-columns/col-steel/box': [16, 0],
    'struct-beams/beam-rcc/m25': [440, 60],
    'struct-beams/beam-rcc/m30': [480, 60],
    'struct-beams/beam-rcc/m35': [510, 65],
    'struct-beams/beam-steel/ub': [14, 0],
    'struct-beams/beam-steel/plate': [16.5, 0],
    'struct-slabs/slab-rcc/solid': [115, 25],
    'struct-slabs/slab-rcc/waffle': [155, 35],
    'struct-slabs/slab-rcc/pt': [180, 40],
    'struct-slabs/slab-deck/composite': [45, 10],
    'struct-slabs/slab-deck/non-comp': [38, 10],
    'struct-walls/wall-rcc/shear': [480, 70],
    'struct-walls/wall-rcc/retaining': [520, 80],
    'struct-walls/wall-block/aac': [85, 28],
    'struct-walls/wall-block/concrete': [72, 24],
    'struct-foundations/fnd-isolated/m25': [460, 60],
    'struct-foundations/fnd-isolated/m30': [520, 0],
    'struct-foundations/fnd-raft/plain': [420, 60],
    'struct-foundations/fnd-raft/ribbed': [480, 70],
    'struct-foundations/fnd-pile/bored': [220, 60],
    'struct-foundations/fnd-pile/driven': [180, 50],
    'struct-stairs/stair-rcc/dogleg': [680, 90],
    'struct-stairs/stair-rcc/spiral': [920, 120],
    'struct-stairs/stair-steel/open': [160, 15],
    'struct-stairs/stair-steel/pan': [210, 25],
    'struct-steel/stl-grade/s275': [5.9, 0],
    'struct-steel/stl-grade/s355': [6.4, 0],
    'struct-steel/stl-conn/bolted': [18, 6],
    'struct-steel/stl-conn/welded': [22, 8],
    'struct-cores/core-rcc/lift': [560, 80],
    'struct-cores/core-rcc/stair': [520, 75],
    // MEP — supply rates typical of Sharjah/Hamriyah 2026
    'mep-hvac/hvac-system/vrf': [180, 40],
    'mep-hvac/hvac-system/chiller': [220, 50],
    'mep-hvac/hvac-system/split': [95, 28],
    'mep-hvac/hvac-system/ahu': [140, 35],
    'mep-hvac/hvac-duct/gi': [68, 18],
    'mep-hvac/hvac-duct/pi': [95, 22],
    'mep-hvac/hvac-duct/flexible': [32, 10],
    'mep-electrical/elec-cable/xlpe': [22, 8],
    'mep-electrical/elec-cable/pvc': [14, 6],
    'mep-electrical/elec-cable/fire': [32, 10],
    'mep-electrical/elec-db/mdb': [7200, 1300],
    'mep-electrical/elec-db/smdb': [3400, 800],
    'mep-electrical/elec-db/db': [1450, 350],
    'mep-plumbing/plumb-pipe/ppr': [36, 12],
    'mep-plumbing/plumb-pipe/cpvc': [40, 12],
    'mep-plumbing/plumb-pipe/copper': [72, 18],
    'mep-plumbing/plumb-pipe/pex': [28, 10],
    'mep-plumbing/plumb-fixture/wc': [620, 230],
    'mep-plumbing/plumb-fixture/basin': [280, 140],
    'mep-plumbing/plumb-fixture/shower': [480, 200],
    'mep-fire/fire-system/sprinkler': [38, 12],
    'mep-fire/fire-system/hydrant': [1800, 600],
    'mep-fire/fire-system/alarm': [32, 10],
    'mep-fire/fire-pipe/gi': [48, 14],
    'mep-fire/fire-pipe/ms': [44, 14],
    'mep-drainage/drain-pipe/upvc': [32, 10],
    'mep-drainage/drain-pipe/hdpe': [42, 12],
    'mep-drainage/drain-pipe/ci': [72, 18],
    'mep-elv/elv-system/cctv': [620, 230],
    'mep-elv/elv-system/access': [880, 320],
    'mep-elv/elv-system/data': [24, 8],
    'mep-ducts/duct-gi/rect': [68, 18],
    'mep-ducts/duct-gi/round': [55, 16],
    'mep-piping/pipe-chilled/ms': [58, 18],
    'mep-piping/pipe-chilled/copper': [82, 22],
    // Civil
    'civil-roads/road-asphalt/binder': [68, 16],
    'civil-roads/road-asphalt/wearing': [78, 18],
    'civil-roads/road-paving/60mm': [42, 12],
    'civil-roads/road-paving/80mm': [52, 14],
    'civil-earthworks/earth-cut/cut': [18, 8],
    'civil-earthworks/earth-cut/fill': [22, 10],
    'civil-earthworks/earth-cut/compaction': [12, 6],
    'civil-drainage/site-drain/pipe': [72, 22],
    'civil-drainage/site-drain/channel': [88, 28],
    'civil-utilities/util-trench/power': [62, 22],
    'civil-utilities/util-trench/water': [52, 18],
    'civil-utilities/util-trench/telecom': [45, 16],
    'civil-landscaping/land-soft/turf': [32, 12],
    'civil-landscaping/land-soft/shrubs': [55, 20],
    'civil-landscaping/land-soft/trees': [220, 80],
    'civil-landscaping/land-hard/paving': [48, 14],
    'civil-landscaping/land-hard/kerbs': [32, 12],
    'civil-boundary/bound-wall/block': [210, 70],
    'civil-boundary/bound-wall/precast': [240, 80],
    'civil-boundary/bound-wall/fence': [95, 35],
    'civil-parking/park-surface/asphalt': [72, 18],
    'civil-parking/park-surface/interlock': [48, 14],
    'civil-parking/park-surface/concrete': [85, 22],
    'civil-stormwater/storm-system/pipe': [82, 26],
    'civil-stormwater/storm-system/soakaway': [2100, 700],
    'civil-stormwater/storm-system/tank': [140, 40],
  }
  if (id.startsWith('struct-columns/col-steel') || id.startsWith('struct-beams/beam-steel') || id.startsWith('struct-steel/stl-grade'))
    unit = 'kg'
  if (id.startsWith('struct-foundations/fnd-pile')) unit = 'lm'
  if (id.startsWith('struct-foundations/fnd-isolated') || id.startsWith('struct-columns/col-rcc') || id.startsWith('struct-beams/beam-rcc') || id.startsWith('struct-walls/wall-rcc') || id.startsWith('struct-cores'))
    unit = 'm³'
  if (/\/(elec-db|plumb-fixture|fire-system\/hydrant|elv-system\/cctv|elv-system\/access|land-soft\/trees|storm-system\/soakaway)\//.test(id))
    unit = 'nos'
  const found = table[id]
  if (found) return { unit, material: found[0], labour: found[1] }
  if (unit === 'm³') return { unit, material: 420, labour: 60 }
  if (unit === 'nos') return { unit, material: 480, labour: 120 }
  if (unit === 'lm') return { unit, material: 42, labour: 14 }
  if (unit === 'kg') return { unit, material: 5.9, labour: 0 }
  return { unit, material: 48, labour: 16 }
}

function catalogRow(
  componentId: string,
  componentLabel: string,
  discipline: PriceSheetRow['discipline'],
  materialId: string,
  materialLabel: string,
  variantId: string,
  variantLabel: string,
): PriceSheetRow {
  const quote = catalogQuote(componentId, materialId, variantId, materialLabel, variantLabel)
  const installing = /door|window|fixture|railing|pile|tree/.test(`${materialLabel} ${variantLabel}`.toLowerCase())
  return {
    id: `${componentId}__${materialId}__${variantId}`,
    discipline,
    componentId,
    componentLabel,
    materialId,
    materialLabel,
    variantId,
    variantLabel,
    unit: quote.unit,
    unitPrice: Math.round((quote.material + quote.labour) * 100) / 100,
    materialCost: quote.material,
    fabCost: installing ? 0 : quote.labour,
    installCost: installing ? quote.labour : 0,
    currency: 'AED',
    notes: `${MARKET_SOURCE}. Available default, not a reviewed current rate.`,
    status: 'listed',
    rateDate: RATE_SCHEDULE_DATE,
    rateSource: MARKET_SOURCE,
  }
}

/** True when every saved row is still a catalog guess, so it is safe to replace. */
export function isPlaceholderSheet(rows: PriceSheetRow[]): boolean {
  if (!rows.length) return true
  return rows.every(
    (row) =>
      row.status === 'seed' ||
      /placeholder guessed/i.test(row.notes || '') ||
      /enter a real rate/i.test(row.notes || ''),
  )
}

/** UNIQUBE LGS library first, then a filled Hamriyah catalog the team can edit. */
export function buildSeedPriceSheet(): PriceSheetRow[] {
  const library = ELEMENT_RATE_SEEDS.map((row) => ({
    ...row,
    status: 'listed' as const,
    rateDate: row.rateDate || RATE_SCHEDULE_DATE,
    rateSource: row.rateSource || RATE_SCHEDULE_SOURCE,
  }))
  const have = new Set(library.map((row) => row.id))
  const catalog: PriceSheetRow[] = []
  for (const comp of COMPONENTS) {
    for (const mat of MATERIALS_BY_COMPONENT[comp.id] ?? []) {
      for (const v of mat.variants) {
        const row = catalogRow(comp.id, comp.label, comp.discipline, mat.id, mat.label, v.id, v.label)
        if (have.has(row.id)) continue
        have.add(row.id)
        catalog.push(row)
      }
    }
  }
  return withBillRates([...library, ...catalog])
}

export function filledPriceSheet(rows?: PriceSheetRow[] | null): PriceSheetRow[] {
  if (!rows?.length || isPlaceholderSheet(rows)) return buildSeedPriceSheet()
  return withBillRates(withElementRates(rows))
}

export function loadPriceSheet(): PriceSheetRow[] {
  return buildSeedPriceSheet()
}

/**
 * Rows saved before rates carried a status: a catalog row still on its guessed price is a seed,
 * anything else keeps what it had (missing reads as listed).
 */
export function withRateStatus(rows: PriceSheetRow[]): PriceSheetRow[] {
  return rows.map((row) => (row.status ? row : { ...row, status: 'listed' as const }))
}

/** Replace the seed once the database answers. Moves a leftover browser copy up on the first run. */
export async function hydratePriceSheet(): Promise<PriceSheetRow[] | null> {
  const { apiJson } = await import('./api')
  try {
    const remote = await apiJson<PriceSheetRow[] | null>('/api/price-sheet')
    if (Array.isArray(remote) && remote.length && !isPlaceholderSheet(remote)) {
      localStorage.removeItem(STORAGE_KEY)
      const rows = withRateStatus(withBillRates(withElementRates(remote)))
      // Rates added since the library was saved: store them, so reports and AI agents see them too.
      const have = new Set(remote.map((row) => row.id))
      patchPriceSheet(rows.filter((row) => !have.has(row.id)))
      return rows
    }
    const filled = buildSeedPriceSheet()
    await apiJson('/api/price-sheet', { method: 'PUT', body: JSON.stringify(filled) })
    localStorage.removeItem(STORAGE_KEY)
    return filled
  } catch {
    /* fall through */
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return buildSeedPriceSheet()
    const parsed = JSON.parse(raw) as PriceSheetRow[]
    if (!Array.isArray(parsed) || !parsed.length || isPlaceholderSheet(parsed)) {
      localStorage.removeItem(STORAGE_KEY)
      return buildSeedPriceSheet()
    }
    await apiJson('/api/price-sheet', { method: 'PUT', body: JSON.stringify(parsed) })
    localStorage.removeItem(STORAGE_KEY)
    return withRateStatus(withBillRates(withElementRates(parsed)))
  } catch {
    return buildSeedPriceSheet()
  }
}

/** Row-level change to the company library, so edits made elsewhere (a colleague, an AI agent) are kept. */
export function patchPriceSheet(upsert: PriceSheetRow[], remove: string[] = []) {
  if (!upsert.length && !remove.length) return
  void import('./api')
    .then(({ apiJson }) => apiJson('/api/price-sheet', { method: 'PATCH', body: JSON.stringify({ upsert, remove }) }))
    .catch(() => undefined)
}

export function savePriceSheet(rows: PriceSheetRow[]) {
  void import('./api')
    .then(({ apiJson }) => apiJson('/api/price-sheet', { method: 'PUT', body: JSON.stringify(rows) }))
    .catch(() => undefined)
}

export function lookupUnitPrice(
  rows: PriceSheetRow[],
  componentId: string,
  materialId: string,
  variantId: string,
): number | undefined {
  const row = rows.find(
    (r) =>
      r.componentId === componentId &&
      r.materialId === materialId &&
      r.variantId === variantId,
  )
  if (!row || isUnpriced(row)) return undefined
  return rateAmount(row) ?? undefined
}
