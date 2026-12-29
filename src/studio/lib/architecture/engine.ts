import { openingRate } from './openings.ts'
import { groutKgPerM2, tileAdhesiveRate } from './calc'
import { archParam, archWastage } from './spec'
import type { ArchFlag, ArchLine, ArchResult, ArchRoom, ArchSection, ArchSettings, ArchSource, ArchSummary, ArchWall } from './types'

/** Raise this when a rule changes, so saved projects are worked out again. */
export const ARCH_VERSION = 4

const OCCUPIED = new Set(['habitable', 'wet', 'corridor', 'store'])
/** A room edge this close to a wall centre line is that wall's face. */
const FACE_MM = 450
const WALL_TILE_MM = 300
const FLOOR_TILE_MM = 600
const TOPPING_M = 0.08

/** Screws per m² of board on studs or furring at 600 mm. */
const SCREWS = { wallGypsum: 10, wallCement: 14, ceiling: 18 }

const round2 = (value: number) => Math.round(value * 100) / 100

export function emptyArchSettings(): ArchSettings {
  return { doorHeightMm: null, windowHeightMm: null }
}

export function architectureBlocked(result: ArchResult) {
  return result.flags.some((flag) => flag.level === 'red')
}

export function openingCentre(wall: { axis: 'h' | 'v'; pos: number }, opening: { widthMm: number; position: number }) {
  const mid = opening.position + opening.widthMm / 2
  return wall.axis === 'h' ? { x: mid, y: wall.pos } : { x: wall.pos, y: mid }
}

/** One door or window, metres. No height means the one in Settings. */
interface Hole {
  w: number
  h: number | null
}

/** How much of a room's outline sits on external walls, and which openings are in it. */
function roomEdges(room: ArchRoom, walls: ArchWall[]) {
  const { x0, y0, x1, y1 } = room.bbox
  const sides = [
    { axis: 'h' as const, pos: y0, a: x0, b: x1 },
    { axis: 'h' as const, pos: y1, a: x0, b: x1 },
    { axis: 'v' as const, pos: x0, a: y0, b: y1 },
    { axis: 'v' as const, pos: x1, a: y0, b: y1 },
  ]
  let external = 0
  const doors: Hole[] = []
  const windows: Hole[] = []
  for (const side of sides) {
    for (const wall of walls) {
      if (wall.axis !== side.axis || Math.abs(wall.pos - side.pos) > FACE_MM) continue
      const overlap = Math.min(wall.b, side.b) - Math.max(wall.a, side.a)
      if (overlap <= 0) continue
      if (wall.external) external += overlap
      for (const opening of wall.openings) {
        const mid = opening.position + opening.widthMm / 2
        if (mid < side.a || mid > side.b) continue
        if (opening.type === 'door') doors.push({ w: opening.widthMm / 1000, h: opening.heightMm ? opening.heightMm / 1000 : null })
        if (opening.type === 'window') windows.push({ w: opening.widthMm / 1000, h: opening.heightMm ? opening.heightMm / 1000 : null })
      }
    }
  }
  const perimeter = (2 * (x1 - x0 + (y1 - y0))) / 1000
  return { perimeter, external: Math.min(perimeter, external / 1000), doors, windows }
}

/** Schedules are written in capitals. */
const sentence = (text: string) => (text === text.toUpperCase() ? text.toLowerCase() : text)

export function runArchitecture(source: ArchSource, settings: ArchSettings): ArchResult {
  const flags: ArchFlag[] = []
  const lines: ArchLine[] = []
  const done = (summary: ArchSummary): ArchResult => ({ lines, flags, summary, ranAt: new Date().toISOString() })
  const empty: ArchSummary = { storeys: 0, occupiedM2: null, wetM2: null, dryM2: null, meanWallHeightM: null, doors: 0, windows: 0 }

  const area = (code: string, description: string, qty: number, note: string, unit: ArchLine['unit'] = 'm2') => {
    if (qty > 0) lines.push({ code, description, qty: round2(qty), netQty: round2(qty), wastePct: 0, unit, basis: 'calculated', group: 'measured', section: 'Areas', scope: 'shell', rateKey: null, elementId: null, note })
  }
  const bill = (
    section: ArchSection,
    code: string,
    description: string,
    net: number,
    unit: ArchLine['unit'],
    rateKey: string,
    elementId: string | null,
    note: string,
    options: { waste?: number; scope?: ArchLine['scope']; basis?: ArchLine['basis'] } = {},
  ) => {
    if (!Number.isFinite(net) || net <= 0) return
    const wastePct = options.waste ?? 0
    const gross = net * (1 + wastePct / 100)
    lines.push({ code, description, qty: unit === 'nr' ? Math.ceil(gross - 1e-9) : round2(gross), netQty: unit === 'nr' ? Math.ceil(net - 1e-9) : round2(net), wastePct, unit, basis: options.basis ?? 'calculated', group: 'bill', section, scope: options.scope ?? 'shell', rateKey, elementId, note })
  }

  if (!source.foundationReady) {
    flags.push({ id: 'AR-NO-PLAN', level: 'red', text: 'There is no floor plan to measure yet. Add the plan PDF in Input.' })
    return done(empty)
  }
  const floors = source.levels.filter((level) => (level.heightMm ?? 0) > 0)
  if (!floors.length) {
    flags.push({ id: 'AR-NO-LEVEL', level: 'red', text: 'No floor height is set, so walls cannot be measured. Set it in Settings.' })
    return done(empty)
  }

  const storeys = floors.length
  const each = storeys > 1 ? ` × ${storeys} floors` : ''
  const fullM = floors.reduce((sum, level) => sum + (level.heightMm ?? 0), 0) / 1000
  const clearM = floors.reduce((sum, level) => sum + (level.clearMm ?? level.heightMm ?? 0), 0) / 1000
  const doorM = (settings.doorHeightMm && settings.doorHeightMm > 0 ? settings.doorHeightMm : 2100) / 1000
  const windowM = (settings.windowHeightMm && settings.windowHeightMm > 0 ? settings.windowHeightMm : 1200) / 1000
  const lowest = Math.min(...floors.map((level) => (level.clearMm ?? level.heightMm ?? 0) / 1000))
  if (windowM > lowest) flags.push({ id: 'AR-WIN-TALL', level: 'red', text: `The window height, ${windowM * 1000} mm, is taller than the wall. Check it in Settings.` })
  if (doorM > lowest) flags.push({ id: 'AR-DOOR-TALL', level: 'red', text: `The door height, ${doorM * 1000} mm, is taller than the wall. Check it in Settings.` })

  const ext = source.walls.filter((wall) => wall.external)
  const int = source.walls.filter((wall) => !wall.external)
  const lengthM = (walls: ArchWall[]) => walls.reduce((sum, wall) => sum + Math.max(0, wall.lengthMm), 0) / 1000
  const extLen = lengthM(ext)
  const intLen = lengthM(int)
  if (extLen + intLen <= 0) flags.push({ id: 'AR-NO-WALL', level: 'red', text: 'No walls were found on the plan, so wall areas are not in the bill.' })

  const list = source.openings.rows.filter((row) => row.qty > 0 && row.widthMm > 0)
  const openings = (external: boolean, kind: 'door' | 'window'): Hole[] =>
    list.filter((row) => row.external === external && row.kind === kind).flatMap((row) => Array.from({ length: row.qty }, () => ({ w: row.widthMm / 1000, h: row.heightMm ? row.heightMm / 1000 : null })))
  // A schedule for the whole building is already every floor.
  const repeat = source.openings.wholeBuilding ? 1 : storeys
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
  const widths = (items: Hole[]) => sum(items.map((item) => item.w))
  const openArea = (doors: Hole[], windows: Hole[]) => sum(doors.map((d) => d.w * (d.h ?? doorM))) + sum(windows.map((w) => w.w * (w.h ?? windowM)))
  const outline = (doors: Hole[], windows: Hole[]) => sum(doors.map((d) => d.w + 2 * (d.h ?? doorM))) + sum(windows.map((w) => 2 * (w.w + (w.h ?? windowM))))
  const xd = openings(true, 'door')
  const xw = openings(true, 'window')
  const id = openings(false, 'door')
  const iw = openings(false, 'window')
  const gaps = sum(list.filter((row) => row.kind === 'gap').map((row) => row.qty))
  if (gaps) flags.push({ id: 'AR-GAP', level: 'amber', text: `${gaps} wall opening${gaps === 1 ? ' has' : 's have'} no door or window symbol on the plan, so ${gaps === 1 ? 'it is' : 'they are'} left as open${gaps === 1 ? '' : 'ings'}.` })
  if (storeys > 1) flags.push({ id: 'AR-REPEAT', level: 'amber', text: 'Every floor uses the ground floor plan until an upper floor plan is added.' })

  // ——— Areas everything else is taken from ———
  const revealExt = archParam('REVEAL_DEPTH_EXT') / 1000
  const revealInt = archParam('REVEAL_DEPTH_INT') / 1000
  const extGross = extLen * fullM
  const extOpen = openArea(xd, xw) * repeat
  const intOpen = openArea(id, iw) * repeat
  const extOutline = outline(xd, xw) * repeat
  const intOutline = outline(id, iw) * repeat
  const facade = Math.max(0, extGross - extOpen) + extOutline * revealExt
  const extInside = Math.max(0, extLen * clearM - extOpen) + extOutline * revealInt
  const extCore = Math.max(0, extLen * clearM - extOpen)
  const partition = Math.max(0, intLen * clearM - intOpen)

  const occupiedRooms = source.rooms.filter((room) => OCCUPIED.has(room.category) && room.areaM2 > 0)
  const wetRooms = occupiedRooms.filter((room) => room.category === 'wet')
  const occupied = (occupiedRooms.length ? sum(occupiedRooms.map((room) => room.areaM2)) : source.footprintM2) * storeys
  const wet = sum(wetRooms.map((room) => room.areaM2)) * storeys
  const dry = Math.max(0, occupied - wet)
  if (!occupiedRooms.length && source.footprintM2 > 0) flags.push({ id: 'AR-FOOT', level: 'amber', text: 'No rooms were read, so floors and ceilings use the outline of the building.' })

  const edges = wetRooms.map((room) => roomEdges(room, source.walls))
  const wetPerimeter = sum(edges.map((edge) => edge.perimeter))
  const wetOpen = sum(edges.map((edge) => openArea(edge.doors, edge.windows)))
  const wetWalls = Math.max(0, wetPerimeter * clearM - wetOpen * storeys)
  const wetShare = wetPerimeter > 0 ? sum(edges.map((edge) => edge.external)) / wetPerimeter : 0
  // The wet face takes its own boards, so it comes off the dry lining of the same wall.
  const wetOnExt = Math.min(extInside, wetWalls * wetShare)
  const wetOnInt = Math.min(partition * 2, wetWalls * (1 - wetShare))
  const extLining = extInside - wetOnExt
  const partitionFaces = partition * 2 - wetOnInt

  area('AR-EXT', 'External walls, outside face', extGross, `${round2(extLen)} m of wall × ${round2(fullM)} m floor to floor.`)
  area('AR-FACADE', 'External walls less doors and windows', Math.max(0, extGross - extOpen), `${round2(extOpen)} m² of openings taken off.`)
  area('AR-INT', 'Partitions, one side', partition, `${round2(intLen)} m of wall × ${round2(clearM)} m clear height, less openings.`)
  area('AR-FLOOR', 'Occupied floor', occupied, occupiedRooms.length ? `${occupiedRooms.length} rooms${each}. Stairs, lifts and shafts are left out.` : 'Building outline.')
  area('AR-WET', 'Wet rooms', wet, `${wetRooms.length} rooms${each}.`)

  const boards = archWastage('Wall and ceiling boards')
  const insulation = archWastage('Insulation')
  const screws = archWastage('Screws and small fixings')
  const compounds = archWastage('Render, paint, adhesives, compounds')
  const trims = archWastage('Beads, trims, skirting, coping')

  // ——— External walls ———
  const X = 'External walls'
  bill(X, 'EW-CB', '12 mm cement board, outside face', facade, 'm2', 'cement-board-12', 'ext-wall', 'Outside face less openings, plus the returns into them.', { waste: boards })
  bill(X, 'EW-CJ', 'Cement board joints', facade, 'm2', 'cement-joints', 'ext-wall', 'Same area as the cement board.')
  bill(X, 'EW-VB', 'Vapour barrier', facade, 'm2', 'vapour-barrier', 'ext-wall', 'Behind the cement board, with laps.', { waste: archWastage('Vapour control layer, laps included') })
  bill(X, 'EW-RW', '150 mm rockwool, foil faced', extCore, 'm2', 'rockwool-150-foil', 'ext-wall', 'Wall cavity less openings.', { waste: insulation })
  bill(X, 'EW-G12', '12.5 mm fire-rated gypsum, inside, first layer', extLining, 'm2', 'gypsum-12-fr', 'ext-wall', 'Inside face less openings and wet-room faces.', { waste: boards })
  bill(X, 'EW-G15', '15 mm fire-rated gypsum, inside, second layer', extLining, 'm2', 'gypsum-15-fr', 'ext-wall', 'Same area as the first layer.', { waste: boards })
  bill(X, 'EW-GJ', 'Gypsum joints', extLining, 'm2', 'gypsum-joints', 'ext-wall', 'Top layer only.')
  bill(X, 'EW-SC', 'Cement board screws', facade * SCREWS.wallCement, 'nr', 'screw-cement', 'ext-wall', `${SCREWS.wallCement} for each m².`, { waste: screws })
  bill(X, 'EW-SG', 'Drywall screws', extLining * 2 * SCREWS.wallGypsum, 'nr', 'screw-gypsum', 'ext-wall', `${SCREWS.wallGypsum} for each m² of each layer.`, { waste: screws })
  bill(X, 'EW-TAPE', 'Flashing tape around openings', extOutline, 'm', 'opening-tape', 'ext-wall', 'Outline of every outside door and window.', { waste: 10 })
  bill(X, 'EW-BEAD', 'Corner bead', extOutline, 'm', 'corner-bead', 'ext-wall', 'Inside edges of outside openings.', { waste: trims })
  bill(X, 'EW-SEAL', 'Sealant at floor and head', extLen * 2 * storeys, 'm', 'perimeter-sealant', 'ext-wall', `Top and bottom of the wall${each}.`, { waste: trims })
  if (source.parapet) {
    const face = (source.parapet.lengthMm / 1000) * (source.parapet.heightMm / 1000)
    bill(X, 'EW-PCB', '12 mm cement board to the parapet, both faces', face * 2, 'm2', 'cement-board-12', 'ext-wall', `${round2(source.parapet.lengthMm / 1000)} m × ${source.parapet.heightMm} mm × 2.`, { waste: boards })
    bill(X, 'EW-PVB', 'Vapour barrier to the parapet', face * 2, 'm2', 'vapour-barrier', 'ext-wall', 'Same area as the parapet board.', { waste: archWastage('Vapour control layer, laps included') })
    bill(X, 'EW-PSC', 'Cement board screws, parapet', face * 2 * SCREWS.wallCement, 'nr', 'screw-cement', 'ext-wall', `${SCREWS.wallCement} for each m².`, { waste: screws })
    bill('Roof', 'RF-COP', 'Aluminium parapet coping', source.parapet.lengthMm / 1000, 'm', 'coping', 'roof', 'Along the parapet.', { waste: trims })
  }

  // ——— Partitions ———
  const P = 'Partitions'
  bill(P, 'PW-G15', '15 mm fire-rated gypsum, both sides', partitionFaces, 'm2', 'gypsum-15-fr', 'int-wall', 'Both faces less openings and wet-room faces.', { waste: boards })
  bill(P, 'PW-RW', '150 mm rockwool', partition, 'm2', 'rockwool-150', 'int-wall', 'Wall cavity less openings.', { waste: insulation })
  bill(P, 'PW-GJ', 'Gypsum joints', partitionFaces, 'm2', 'gypsum-joints', 'int-wall', 'Both faces.')
  bill(P, 'PW-SG', 'Drywall screws', partitionFaces * SCREWS.wallGypsum, 'nr', 'screw-gypsum', 'int-wall', `${SCREWS.wallGypsum} for each m².`, { waste: screws })
  bill(P, 'PW-BEAD', 'Corner bead', intOutline * 2, 'm', 'corner-bead', 'int-wall', 'Both sides of every inside opening.', { waste: trims })
  bill(P, 'PW-SEAL', 'Acoustic sealant at floor and head', intLen * 4 * storeys, 'm', 'perimeter-sealant', 'int-wall', `Top and bottom, both sides${each}.`, { waste: trims })

  // ——— Wet rooms ———
  const W = 'Wet rooms'
  bill(W, 'WR-MR', '12 mm moisture-resistant gypsum to walls', wetWalls, 'm2', 'gypsum-12-mr', 'bath-wall', 'Room outline × clear height, less openings.', { waste: boards })
  bill(W, 'WR-CB', '12 mm cement board to walls, under tiles', wetWalls, 'm2', 'cement-board-12', 'bath-wall', 'Same area as the gypsum behind it.', { waste: boards })
  bill(W, 'WR-SC', 'Cement board screws', wetWalls * SCREWS.wallCement, 'nr', 'screw-cement', 'bath-wall', `${SCREWS.wallCement} for each m².`, { waste: screws })
  bill(W, 'WR-SG', 'Drywall screws', wetWalls * SCREWS.wallGypsum, 'nr', 'screw-gypsum', 'bath-wall', `${SCREWS.wallGypsum} for each m².`, { waste: screws })
  bill(W, 'WR-CJ', 'Cement board joints', wetWalls, 'm2', 'cement-joints', 'bath-wall', 'Same area as the cement board.')

  // ——— Ceilings ———
  const C = 'Ceilings'
  bill(C, 'CL-FR', '12.5 mm fire-rated gypsum ceiling, dry rooms', dry, 'm2', 'gypsum-12-fr', 'ceiling', 'Occupied floor less wet rooms.', { waste: boards })
  bill(C, 'CL-FRM', 'Ceiling frame, dry rooms', dry, 'm2', 'ceiling-frame', 'ceiling', 'Channels, furring and hangers.', { waste: insulation })
  bill(C, 'CL-GJ', 'Gypsum joints, dry rooms', dry, 'm2', 'gypsum-joints', 'ceiling', 'Same area as the ceiling.')
  bill(C, 'CL-SG', 'Drywall screws, dry rooms', dry * SCREWS.ceiling, 'nr', 'screw-gypsum', 'ceiling', `${SCREWS.ceiling} for each m².`, { waste: screws })
  bill(C, 'CW-MR', '12 mm moisture-resistant gypsum ceiling, wet rooms', wet, 'm2', 'gypsum-12-mr', 'wet-ceiling', 'Wet-room floor area.', { waste: boards })
  bill(C, 'CW-FRM', 'Ceiling frame, wet rooms', wet, 'm2', 'ceiling-frame', 'wet-ceiling', 'Channels, furring and hangers.', { waste: insulation })
  bill(C, 'CW-GJ', 'Gypsum joints, wet rooms', wet, 'm2', 'gypsum-joints', 'wet-ceiling', 'Same area as the ceiling.')
  bill(C, 'CW-SG', 'Drywall screws, wet rooms', wet * SCREWS.ceiling, 'nr', 'screw-gypsum', 'wet-ceiling', `${SCREWS.ceiling} for each m².`, { waste: screws })

  // ——— Roof ———
  const roof = source.roof
  if (roof && roof.areaM2 > 0) {
    bill('Roof', 'RF-SP', '100 mm insulated sandwich roof panel', roof.areaM2, 'm2', 'roof-panel-100', 'roof', roof.kind === 'pitched' ? 'Area on the slope, with overhangs.' : 'Building outline.', { waste: archWastage('Roof sheets and sandwich panels') })
    bill('Roof', 'RF-FL', 'Roof flashing, capping and trims', roof.flashingM, 'm', 'roof-flashing', 'roof', roof.kind === 'pitched' ? 'Roof edge and ridges.' : 'Around the roof edge.', { waste: archWastage('Flashings and architraves') })
    bill('Roof', 'RF-GT', 'Aluminium gutter', roof.eavesM, 'm', 'gutter', 'roof', roof.kind === 'pitched' ? 'Along the eaves.' : 'Along the two draining sides.', { waste: archWastage('Flashings and architraves') })
    const pipes = Math.max(archParam('DOWNPIPE_MIN_COUNT'), Math.ceil(roof.planM2 / archParam('DP_AREA') - 1e-9))
    bill('Roof', 'RF-DP', 'Rainwater downpipes', pipes * (fullM + archParam('DOWNPIPE_EXTRA_LENGTH')), 'm', 'downpipe', 'roof', `${pipes} pipes from the gutter to the ground.`, { waste: trims })
  } else flags.push({ id: 'AR-ROOF', level: 'amber', text: 'The building outline has no area, so the roof is not in the bill.' })

  // ——— Upper floors ———
  if (storeys > 1) {
    const plate = source.footprintM2 * (storeys - 1)
    bill('Upper floors', 'FL-DECK', 'Metal deck with mesh', plate, 'm2', 'metal-deck', 'floor', `Building outline × ${storeys - 1} upper floor${storeys > 2 ? 's' : ''}.`, { waste: 7 })
    bill('Upper floors', 'FL-TOP', 'Concrete topping on deck, C30', plate * TOPPING_M, 'm3', 'topping', 'floor', `${TOPPING_M * 1000} mm thick.`, { waste: 5, scope: 'finish' })
  }

  // ——— Doors and windows ———
  const D = 'Doors and windows'
  for (const row of list) {
    if (row.kind === 'gap') continue
    const heightMm = row.heightMm ?? (row.kind === 'door' ? doorM : windowM) * 1000
    const count = row.qty * repeat
    const name = row.tag ? `${row.tag} ${sentence(row.description) || (row.kind === 'door' ? 'door' : 'window')}` : row.description
    bill(D, `DW-${row.id}`, `${name}, ${row.widthMm} × ${heightMm} mm`, (count * row.widthMm * heightMm) / 1e6, 'm2', openingRate(row), row.kind, `${count} nr, ${row.external ? 'outside' : 'inside'}. ${source.openings.from === 'schedule' ? 'From the door and window schedule' : 'Counted on the plan'}${repeat > 1 ? each : ''}.`)
  }
  const windows = [...xw, ...iw]
  if (!xd.length && !xw.length && extLen > 0) flags.push({ id: 'AR-NO-OPEN', level: 'amber', text: 'No doors or windows were found on the outside walls. Check the plan, or add them in Takeoff.' })

  // ——— Finishes, normally by others ———
  const F = 'Finishes'
  const finish = { scope: 'finish' as const }
  const adhesive = tileAdhesiveRate(WALL_TILE_MM)
  const floorAdhesive = tileAdhesiveRate(FLOOR_TILE_MM)
  bill(F, 'FN-REN', 'External render', facade, 'm2', 'external-render', null, 'Outside face with returns.', { ...finish, waste: compounds })
  bill(F, 'FN-PW', 'Emulsion paint to walls', extLining + partitionFaces, 'm2', 'emulsion-paint', null, 'All dry wall faces.', { ...finish, waste: compounds })
  bill(F, 'FN-PC', 'Emulsion paint to ceilings', occupied, 'm2', 'emulsion-paint', null, 'All ceilings.', { ...finish, waste: compounds })
  bill(F, 'FN-SCR', 'Sand and cement screed, 50 mm', occupied, 'm2', 'screed-50', null, 'Occupied floor.', { ...finish, waste: compounds })
  const upturn = archParam('WP_UPTURN') / 1000
  bill(F, 'FN-WP', 'Wet-room waterproofing', wet + wetPerimeter * upturn * storeys, 'm2', 'wet-waterproofing', null, `Floor and ${upturn * 1000} mm up the walls.`, { ...finish, waste: archWastage('Sheet membranes, laps included') })
  const tiles = archWastage('Tiles, straight lay with sides under 900 mm')
  bill(F, 'FN-WT', 'Wall tiles 300 × 300, wet rooms', wetWalls, 'm2', 'wall-tile', null, 'Full height in wet rooms.', { ...finish, waste: tiles })
  bill(F, 'FN-FT', 'Floor tiles 600 × 600', occupied, 'm2', 'floor-tile', null, 'Occupied floor.', { ...finish, waste: tiles })
  bill(F, 'FN-TA', 'Tile adhesive', wetWalls * adhesive + occupied * floorAdhesive, 'kg', 'tile-adhesive', null, `${adhesive} kg/m² on walls, ${floorAdhesive} kg/m² on floors.`, { ...finish, waste: compounds })
  bill(F, 'FN-TG', 'Tile grout', wetWalls * groutKgPerM2(WALL_TILE_MM, WALL_TILE_MM, 3, 9) + occupied * groutKgPerM2(FLOOR_TILE_MM, FLOOR_TILE_MM, 3, 10), 'kg', 'tile-grout', null, '3 mm joints.', { ...finish, waste: compounds })
  const doorsIn = ((widths(xd) + 2 * widths(id)) * repeat) / storeys
  const wetDoors = sum(edges.map((edge) => widths(edge.doors)))
  bill(F, 'FN-SK', 'Tile skirting', Math.max(0, (extLen + 2 * intLen - doorsIn - (wetPerimeter - wetDoors)) * storeys), 'm', 'skirting', null, 'Dry rooms, less doors.', { ...finish, waste: trims })

  return done({
    storeys,
    occupiedM2: occupied > 0 ? round2(occupied) : null,
    wetM2: wet > 0 ? round2(wet) : null,
    dryM2: dry > 0 ? round2(dry) : null,
    meanWallHeightM: round2(fullM / storeys),
    doors: (xd.length + id.length) * repeat,
    windows: windows.length * repeat,
  })
}
