/**
 * Lays out the building services on the measured plan and routes every run: which light sits on which
 * circuit, how the conduit gets there, where the pipes and ducts go. The bill is taken from these
 * routes, so what is drawn is what is priced.
 *
 * Coordinates are plan millimetres. Runs are square to the walls, the way site runs them.
 */
import type { PtMm, Room, Wall } from '../foundation/types'
import type { MepBuilding, MepCircuit, MepRoute, MepRouteKind, MepSettings, MepUnit, SheetMark } from './types'

export interface MepPlanLayout {
  footprint: PtMm[]
  walls: Wall[]
  rooms: Room[]
}

type Trade = 'lighting' | 'power' | 'data' | 'mechanical' | 'plumbing' | 'fire'
export const sheetId = (trade: Trade) => `plan:${trade}`

export interface Network {
  marks: SheetMark[]
  routes: MepRoute[]
  circuits: MepCircuit[]
  units: MepUnit[]
  building: MepBuilding
  db: PtMm | null
}

type Use = 'office' | 'bedroom' | 'living' | 'kitchen' | 'corridor' | 'wet' | 'store' | 'server' | 'stair' | 'general'

/** Lux, cooling share, people per m² and socket spacing for each kind of room. */
const USE: Record<Use, { lux: number; coolingFactor: number; m2PerPerson: number | null; m2PerSocket: number; data: boolean }> = {
  office: { lux: 500, coolingFactor: 1, m2PerPerson: 10, m2PerSocket: 9, data: true },
  bedroom: { lux: 150, coolingFactor: 0.9, m2PerPerson: 6, m2PerSocket: 5, data: false },
  living: { lux: 200, coolingFactor: 1, m2PerPerson: 8, m2PerSocket: 6, data: true },
  kitchen: { lux: 300, coolingFactor: 1.2, m2PerPerson: null, m2PerSocket: 3, data: false },
  corridor: { lux: 100, coolingFactor: 0.6, m2PerPerson: null, m2PerSocket: 20, data: false },
  wet: { lux: 200, coolingFactor: 0, m2PerPerson: null, m2PerSocket: 0, data: false },
  store: { lux: 150, coolingFactor: 0.4, m2PerPerson: null, m2PerSocket: 20, data: false },
  server: { lux: 300, coolingFactor: 2.5, m2PerPerson: null, m2PerSocket: 3, data: true },
  stair: { lux: 150, coolingFactor: 0, m2PerPerson: null, m2PerSocket: 0, data: false },
  general: { lux: 300, coolingFactor: 1, m2PerPerson: 10, m2PerSocket: 9, data: true },
}

export const SPLIT_SIZES = [2.6, 3.5, 5.3, 7]
export const DUCTED_SIZES = [10.5, 14, 17.5]

export function roomUse(room: Room): Use {
  const label = room.label.toUpperCase()
  if (room.category === 'stair') return 'stair'
  if (room.category === 'wet') return 'wet'
  if (/KITCHEN|PANTRY/.test(label)) return 'kitchen'
  if (/SERVER|DATA ROOM|IT ROOM|TELECOM/.test(label)) return 'server'
  if (room.category === 'store' || /STORE|STORAGE/.test(label)) return 'store'
  if (room.category === 'corridor' || /CORRIDOR|LOBBY|PASSAGE|HALLWAY/.test(label)) return 'corridor'
  if (/BED|DORM|STAFF ROOM|GUEST/.test(label)) return 'bedroom'
  if (/LIVING|MAJLIS|DINING|FAMILY/.test(label)) return 'living'
  if (/OFFICE|MANAGER|MEETING|CONTROL|CCTV|SERVICE|RECEPTION/.test(label)) return 'office'
  return 'general'
}

const skip = (room: Room) => room.category === 'void' || room.category === 'shaft' || room.category === 'lift' || room.category === 'balcony'

function within(room: Room, p: PtMm, inset = 0) {
  return p.x >= room.bbox.x0 + inset && p.x <= room.bbox.x1 - inset && p.y >= room.bbox.y0 + inset && p.y <= room.bbox.y1 - inset
}

function insidePolygon(polygon: PtMm[], p: PtMm) {
  if (polygon.length < 3) return true
  let hit = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]
    const b = polygon[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}

const dist = (a: PtMm, b: PtMm) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
const centre = (room: Room): PtMm => ({ x: (room.bbox.x0 + room.bbox.x1) / 2, y: (room.bbox.y0 + room.bbox.y1) / 2 })

/** A large room's box can cover its neighbours, so a point belongs to the smallest room around it. */
function owner(rooms: Room[], p: PtMm): Room | null {
  let best: Room | null = null
  for (const room of rooms) if (within(room, p) && (!best || room.areaM2 < best.areaM2)) best = room
  return best
}

function boxArea(room: Room) {
  return Math.max(1, (room.bbox.x1 - room.bbox.x0) * (room.bbox.y1 - room.bbox.y0)) / 1e6
}

/** An even grid of `count` points on the part of the box the room really covers. */
function gridIn(room: Room, rooms: Room[], footprint: PtMm[], count: number): PtMm[] {
  if (count <= 0) return []
  const w = room.bbox.x1 - room.bbox.x0
  const h = room.bbox.y1 - room.bbox.y0
  const target = Math.ceil(count * Math.max(1, boxArea(room) / Math.max(1, room.areaM2)))
  for (let n = target; n <= target + 80; n += 1) {
    const cols = Math.max(1, Math.round(Math.sqrt((n * w) / h)))
    const rows = Math.max(1, Math.ceil(n / cols))
    const points: PtMm[] = []
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const p = { x: room.bbox.x0 + (w * (c + 0.5)) / cols, y: room.bbox.y0 + (h * (r + 0.5)) / rows }
        if (owner(rooms, p) === room && insidePolygon(footprint, p)) points.push(p)
      }
    }
    if (points.length >= count) return points.slice(0, count)
  }
  return Array.from({ length: count }, (_, i) => ({ x: room.bbox.x0 + (w * (i + 1)) / (count + 1), y: centre(room).y }))
}

/** Points spaced along the walls of a room, clear of the doors. */
function alongWalls(room: Room, rooms: Room[], footprint: PtMm[], doors: PtMm[], count: number, shift = 0): PtMm[] {
  if (count <= 0) return []
  const inset = 160
  const { x0, y0, x1, y1 } = room.bbox
  const corners = [
    { x: x0 + inset, y: y0 + inset },
    { x: x1 - inset, y: y0 + inset },
    { x: x1 - inset, y: y1 - inset },
    { x: x0 + inset, y: y1 - inset },
  ]
  const all: PtMm[] = []
  for (let side = 0; side < 4; side += 1) {
    const a = corners[side]
    const b = corners[(side + 1) % 4]
    const steps = Math.max(1, Math.floor(dist(a, b) / 300))
    for (let i = 0; i < steps; i += 1) {
      const p = { x: a.x + ((b.x - a.x) * (i + 0.5)) / steps, y: a.y + ((b.y - a.y) * (i + 0.5)) / steps }
      if (owner(rooms, p) === room && insidePolygon(footprint, p) && doors.every((door) => dist(door, p) > 900)) all.push(p)
    }
  }
  if (!all.length) return Array.from({ length: count }, () => centre(room))
  return Array.from({ length: count }, (_, i) => all[Math.floor(((i + 0.5) / count) * all.length + shift) % all.length])
}

interface Door {
  at: PtMm
  external: boolean
  axis: 'h' | 'v'
}

function doorsOf(walls: Wall[]): Door[] {
  return walls.flatMap((wall) =>
    wall.openings
      .filter((opening) => opening.type === 'door')
      .map((opening) => {
        const mid = opening.position + opening.width / 2
        return { at: wall.axis === 'h' ? { x: mid, y: wall.pos } : { x: wall.pos, y: mid }, external: wall.isExternal, axis: wall.axis }
      }),
  )
}

/** Doors that open into a room, as points just inside it. */
function entriesOf(room: Room, rooms: Room[], doors: Door[]): PtMm[] {
  const out: PtMm[] = []
  for (const door of doors) {
    for (const side of [-1, 1]) {
      const p = door.axis === 'h' ? { x: door.at.x, y: door.at.y + side * 350 } : { x: door.at.x + side * 350, y: door.at.y }
      if (owner(rooms, p) === room) out.push(p)
    }
  }
  return out
}

/** One square corner, on whichever side stays inside the building. */
export function squarePath(a: PtMm, b: PtMm, footprint: PtMm[], lane = 0): PtMm[] {
  const from = { x: Math.round(a.x), y: Math.round(a.y) }
  const to = { x: Math.round(b.x), y: Math.round(b.y) }
  if (Math.abs(from.x - to.x) < 60 || Math.abs(from.y - to.y) < 60) {
    if (Math.abs(from.x - to.x) < 60 && Math.abs(from.y - to.y) < 60) return [from, to]
    // Nearly in line: step across at the end so the run stays square.
    const bend = Math.abs(from.x - to.x) < 60 ? { x: from.x, y: to.y } : { x: to.x, y: from.y }
    return [from, bend, to]
  }
  const first = { x: to.x + lane, y: from.y }
  const second = { x: from.x, y: to.y + lane }
  const pick = insidePolygon(footprint, first) || !insidePolygon(footprint, second) ? first : second
  if (!lane) return [from, pick, to]
  return pick === first ? [from, first, { x: first.x, y: to.y }, to] : [from, second, { x: to.x, y: second.y }, to]
}

export function pathLengthM(points: PtMm[]) {
  let mm = 0
  for (let i = 1; i < points.length; i += 1) mm += dist(points[i - 1], points[i])
  return mm / 1000
}

function bendsIn(points: PtMm[]) {
  let bends = 0
  for (let i = 2; i < points.length; i += 1) {
    const a = points[i - 2]
    const b = points[i - 1]
    const c = points[i]
    const before = Math.abs(a.x - b.x) > Math.abs(a.y - b.y)
    const after = Math.abs(b.x - c.x) > Math.abs(b.y - c.y)
    if (before !== after && dist(a, b) > 60 && dist(b, c) > 60) bends += 1
  }
  return bends
}

interface Device {
  mark: SheetMark
  /** Metres of vertical drop from the ceiling to the device. */
  drop: number
}

/** Take the nearest device each time, starting a new circuit when this one is full. */
function chain(devices: Device[], start: PtMm, max: number): Device[][] {
  const left = [...devices]
  const out: Device[][] = []
  while (left.length) {
    const run: Device[] = []
    let at = start
    while (left.length && run.length < max) {
      let best = 0
      for (let i = 1; i < left.length; i += 1) if (dist(left[i].mark, at) < dist(left[best].mark, at)) best = i
      const [next] = left.splice(best, 1)
      run.push(next)
      at = next.mark
    }
    out.push(run)
  }
  return out
}

function nearestOutside(p: PtMm, footprint: PtMm[], by: number): { wall: PtMm; outside: PtMm } {
  let best: { wall: PtMm; outside: PtMm; d: number } | null = null
  for (let i = 0; i < footprint.length; i += 1) {
    const a = footprint[i]
    const b = footprint[(i + 1) % footprint.length]
    if (dist(a, b) < 900) continue
    const flat = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x)
    const wall = flat
      ? { x: Math.min(Math.max(p.x, Math.min(a.x, b.x) + 200), Math.max(a.x, b.x) - 200), y: (a.y + b.y) / 2 }
      : { x: (a.x + b.x) / 2, y: Math.min(Math.max(p.y, Math.min(a.y, b.y) + 200), Math.max(a.y, b.y) - 200) }
    const d = dist(p, wall)
    if (best && d >= best.d) continue
    const out = flat ? { x: wall.x, y: wall.y + by } : { x: wall.x + by, y: wall.y }
    const other = flat ? { x: wall.x, y: wall.y - by } : { x: wall.x - by, y: wall.y }
    best = { wall, outside: insidePolygon(footprint, out) ? other : out, d }
  }
  return best ?? { wall: p, outside: p }
}

export interface SanitaryPlan {
  WC: number
  UR: number
  BAS: number
  SHW: number
  SNK: number
}

/** Fittings a room needs, from its name and size. */
export function sanitaryFor(room: Room): SanitaryPlan {
  const label = room.label.toUpperCase()
  const none = { WC: 0, UR: 0, BAS: 0, SHW: 0, SNK: 0 }
  if (/KITCHEN|PANTRY/.test(label)) return { ...none, SNK: 1 }
  if (room.category !== 'wet') return none
  if (/LAUNDRY|UTILITY/.test(label)) return { ...none, SNK: 1 }
  // A cubicle with its share of circulation takes about 4.5 m²; a basin serves up to two of them.
  const places = Math.max(1, Math.floor(room.areaM2 / 4.5))
  const male = /\bMALE\b|GENTS|\bMEN\b/.test(label)
  const urinals = male && places >= 3 ? Math.floor(places / 2) : 0
  const wc = places - urinals
  const shower = /BATH|SHOWER|ENSUITE|ABLUTION/.test(label) || (/TOILET|WC/.test(label) ? false : room.areaM2 >= 3 && room.areaM2 < 9) ? Math.max(1, Math.floor(room.areaM2 / 12)) : 0
  return { WC: wc, UR: urinals, BAS: Math.max(1, Math.ceil(places / 2)), SHW: shower, SNK: 0 }
}

export function pickUnits(kw: number): { size: number; count: number; ducted: boolean } {
  const split = SPLIT_SIZES.find((size) => size >= kw)
  if (split) return { size: split, count: 1, ducted: false }
  const biggest = DUCTED_SIZES[DUCTED_SIZES.length - 1]
  const count = Math.ceil(kw / biggest)
  return { size: DUCTED_SIZES.find((size) => size >= kw / count) ?? biggest, count, ducted: true }
}

export function buildNetwork(layout: MepPlanLayout, settings: MepSettings, heightM: number): Network {
  const rooms = layout.rooms.filter((room) => room.areaM2 > 0 && !skip(room))
  const { footprint } = layout
  const doors = doorsOf(layout.walls)
  const marks: SheetMark[] = []
  const routes: MepRoute[] = []
  const circuits: MepCircuit[] = []
  const units: MepUnit[] = []
  const deviceDrop = Math.max(0, heightM - 0.4)
  const switchDrop = Math.max(0, heightM - 1.3)

  const mark = (trade: Trade, code: string, p: PtMm, room: Room | null): SheetMark => {
    const next: SheetMark = { id: `${trade}-${code}-${marks.length}`, drawingId: sheetId(trade), code, x: Math.round(p.x), y: Math.round(p.y), room: room?.label && room.label !== 'UNLABELLED' ? room.label : undefined }
    marks.push(next)
    return next
  }
  const route = (trade: Trade, kind: MepRouteKind, points: PtMm[], extra: Partial<MepRoute> = {}) => {
    const clean = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    routes.push({
      id: `${trade}-${kind}-${routes.length}`,
      drawingId: sheetId(trade),
      kind,
      points: clean,
      lengthM: Math.round(pathLengthM(clean) * 100) / 100,
      dropM: 0,
      bends: bendsIn(clean),
      circuit: null,
      size: '',
      ...extra,
    })
  }

  const usable = rooms.filter((room) => room.areaM2 >= 2)
  const occupied = rooms.filter((room) => room.category === 'habitable' || room.category === 'wet' || room.category === 'corridor' || room.category === 'store')
  const occupiedM2 = Math.round(occupied.reduce((sum, room) => sum + room.areaM2, 0) * 100) / 100
  const wetM2 = Math.round(occupied.filter((room) => room.category === 'wet').reduce((sum, room) => sum + room.areaM2, 0) * 100) / 100
  const people = Math.round(usable.reduce((sum, room) => sum + (USE[roomUse(room)].m2PerPerson ? room.areaM2 / USE[roomUse(room)].m2PerPerson! : 0), 0))
  const building: MepBuilding = { occupiedM2: occupiedM2 || null, wetM2: wetM2 || null, storeys: rooms.length ? 1 : 0, meanWallHeightM: heightM, people: Math.max(1, people) }
  if (!usable.length) return { marks, routes, circuits, units, building, db: null }

  // Distribution board: a store or server room, else the corridor, else the room nearest the main door.
  const mainDoor = doors.find((door) => door.external)?.at ?? centre(usable[0])
  const boardRoom =
    usable.find((room) => /ELECT|\bDB\b/.test(room.label.toUpperCase())) ??
    usable.find((room) => roomUse(room) === 'store') ??
    usable.find((room) => roomUse(room) === 'corridor') ??
    [...usable].filter((room) => room.category !== 'wet').sort((a, b) => dist(centre(a), mainDoor) - dist(centre(b), mainDoor))[0] ??
    usable[0]
  const db = alongWalls(boardRoom, rooms, footprint, doors.map((door) => door.at), 1)[0]
  const dbDrop = Math.max(0, heightM - 1.8)

  // ——— Lighting ———
  const lights: Device[] = []
  const switches: Array<{ mark: SheetMark; room: Room }> = []
  for (const room of usable) {
    const use = roomUse(room)
    const spec = USE[use]
    // A small office still gets panels. Downlights are for homes, corridors and very small rooms.
    const panel = room.areaM2 >= (use === 'corridor' ? 12 : 5) && use !== 'wet' && use !== 'bedroom' && use !== 'living' && use !== 'stair'
    const code = use === 'wet' ? 'BL' : panel ? 'LP' : 'DL'
    const lumens = code === 'LP' ? 4000 : code === 'BL' ? 1600 : 1100
    // Lumen method: lux × area ÷ (lumens × 0.6 utilisation × 0.8 maintenance).
    const count = Math.max(1, Math.ceil((spec.lux * room.areaM2) / (lumens * 0.6 * 0.8)))
    for (const p of gridIn(room, rooms, footprint, count)) lights.push({ mark: mark('lighting', code, p, room), drop: 0 })
    const entries = entriesOf(room, rooms, doors)
    const at = entries[0] ?? alongWalls(room, rooms, footprint, [], 1)[0]
    const switchCount = Math.min(3, Math.max(1, Math.ceil(count / 12)))
    for (let i = 0; i < switchCount; i += 1) {
      const p = { x: Math.min(room.bbox.x1 - 160, Math.max(room.bbox.x0 + 160, at.x + 650 + i * 260)), y: at.y }
      switches.push({ mark: mark('lighting', 'SW', p, room), room })
    }
    if (use === 'stair' || use === 'corridor' || room.areaM2 >= 60) {
      for (const p of gridIn(room, rooms, footprint, Math.max(1, Math.round(room.areaM2 / 60)))) lights.push({ mark: mark('lighting', 'EL', { x: p.x + 500, y: p.y + 500 }, room), drop: 0 })
    }
  }
  const exits = doors.filter((door) => door.external)
  for (const door of exits.length ? exits : [{ at: mainDoor, external: true, axis: 'h' as const }]) {
    const near = { x: door.at.x, y: door.at.y }
    const room = [...usable].sort((a, b) => dist(centre(a), near) - dist(centre(b), near)).find((item) => entriesOf(item, rooms, [door]).length) ?? null
    const p = room ? entriesOf(room, rooms, [door])[0] : near
    lights.push({ mark: mark('lighting', 'EX', p, room), drop: 0.4 })
  }
  let circuitNo = 0
  const runCircuit = (trade: Trade, kind: MepRouteKind, prefix: string, devices: Device[], max: number, breaker: number, wire: string, conduit: string, watts: (code: string) => number, from: PtMm = db, fromDrop = dbDrop) => {
    chain(devices, from, max).forEach((run, index) => {
      circuitNo += 1
      const id = `${prefix}${index + 1}`
      let at: PtMm = from
      run.forEach((device, i) => {
        route(trade, kind, squarePath(at, device.mark, footprint, i === 0 ? ((index % 5) - 2) * 90 : 0), {
          circuit: id,
          size: conduit,
          wire,
          dropM: Math.round(((i === 0 ? fromDrop : 0) + device.drop * (i === run.length - 1 ? 1 : 2)) * 100) / 100,
          bends: bendsIn(squarePath(at, device.mark, footprint)) + (device.drop > 0 ? 1 : 0) + (i === 0 ? 1 : 0),
          deviceCode: device.mark.code,
        })
        at = device.mark
      })
      circuits.push({ id, drawingId: sheetId(trade), breakerA: breaker, wire, conduit, points: run.length, watts: Math.round(run.reduce((sum, device) => sum + watts(device.mark.code), 0)) })
    })
  }
  const WATTS: Record<string, number> = { LP: 40, DL: 12, BL: 18, EL: 5, EX: 5 }
  runCircuit('lighting', 'lighting', 'L', lights, 12, 10, '2.5', '20', (code) => WATTS[code] ?? 20)
  // Each switch drops from the nearest light it controls.
  for (const item of switches) {
    const own = lights.filter((light) => owner(rooms, light.mark) === item.room)
    const light = (own.length ? own : lights).reduce((best, next) => (dist(next.mark, item.mark) < dist(best.mark, item.mark) ? next : best))
    route('lighting', 'switch', squarePath(light.mark, item.mark, footprint), { size: '20', wire: '2.5', dropM: Math.round(switchDrop * 100) / 100, bends: 2, deviceCode: 'SW' })
  }

  // ——— Power ———
  const sockets: Device[] = []
  const heaters: Device[] = []
  for (const room of usable) {
    const use = roomUse(room)
    const spec = USE[use]
    const clear = entriesOf(room, rooms, doors)
    if (spec.m2PerSocket > 0) {
      const count = Math.max(use === 'corridor' || use === 'store' ? 1 : 2, Math.ceil(room.areaM2 / spec.m2PerSocket))
      for (const p of alongWalls(room, rooms, footprint, clear, count)) sockets.push({ mark: mark('power', 'SO', p, room), drop: deviceDrop })
    }
  }

  // ——— Mechanical: units first, because each one needs a power supply ———
  const supplies: Device[] = []
  const cooling = settings.coolingWm2 && settings.coolingWm2 > 0 ? settings.coolingWm2 : 180
  const outsideUse = new Map<string, number>()
  if (settings.mechanicalInScope) {
    for (const room of usable) {
      const use = roomUse(room)
      // A tiny space with no name is a lobby: it takes its air from the rooms beside it.
      if (room.areaM2 < 6 && (!room.label.trim() || room.label === 'UNLABELLED')) continue
      const kw = (room.areaM2 * cooling * USE[use].coolingFactor) / 1000
      if (kw < 0.4) continue
      const picked = pickUnits(kw)
      const spots = gridIn(room, rooms, footprint, picked.count)
      const outlets = picked.ducted ? gridIn(room, rooms, footprint, Math.max(picked.count * 2, Math.ceil(room.areaM2 / 14))) : []
      spots.forEach((spot, index) => {
        const place = picked.ducted ? spot : alongWalls(room, rooms, footprint, entriesOf(room, rooms, doors), 1, 2)[0]
        const indoor = mark('mechanical', picked.ducted ? 'DU' : 'AC', place, room)
        const out = nearestOutside(place, footprint, 900)
        // Outdoor units line up along the wall instead of sitting on each other.
        const lane = `${Math.round(out.outside.x / 1100)}:${Math.round(out.outside.y / 1100)}`
        const used = outsideUse.get(lane) ?? 0
        outsideUse.set(lane, used + 1)
        const flat = Math.abs(out.outside.y - out.wall.y) > Math.abs(out.outside.x - out.wall.x)
        const outdoorAt = flat ? { x: out.outside.x + used * 1100, y: out.outside.y } : { x: out.outside.x, y: out.outside.y + used * 1100 }
        const outdoor = mark('mechanical', 'OU', outdoorAt, room)
        units.push({ id: indoor.id, room: room.label, loadKw: Math.round((kw / picked.count) * 100) / 100, sizeKw: picked.size, ducted: picked.ducted })
        route('mechanical', 'refrigerant', squarePath(place, outdoorAt, footprint), { size: picked.size > 7 ? '22/10 mm' : '16/6 mm', dropM: Math.max(1, Math.round((heightM - 0.5) * 10) / 10), deviceCode: indoor.code })
        route('mechanical', 'condensate', squarePath({ x: place.x + 150, y: place.y + 150 }, { x: out.wall.x + 150, y: out.wall.y + 150 }, footprint), { size: '25 mm', dropM: Math.round(heightM * 10) / 10, deviceCode: indoor.code })
        if (picked.ducted) {
          const mine = outlets.filter((p) => spots.reduce((best, s, i) => (dist(s, p) < dist(spots[best], p) ? i : best), 0) === index)
          const flow = picked.size * 55
          const branches = mine.length ? mine : [{ x: place.x + 1500, y: place.y }]
          // One trunk along the long side of the room, with a flexible drop to each diffuser.
          const along = room.bbox.x1 - room.bbox.x0 >= room.bbox.y1 - room.bbox.y0
          const ends = branches.map((p) => (along ? p.x : p.y))
          const low = Math.min(...ends, along ? place.x : place.y)
          const high = Math.max(...ends, along ? place.x : place.y)
          route('mechanical', 'duct', along ? [{ x: low, y: place.y }, { x: high, y: place.y }] : [{ x: place.x, y: low }, { x: place.x, y: high }], { size: ductSize(flow), flowLs: Math.round(flow), deviceCode: 'DU' })
          for (const p of branches) {
            const outlet = mark('mechanical', 'SD', p, room)
            route('mechanical', 'flexible', along ? [{ x: p.x, y: place.y }, { x: p.x, y: outlet.y }] : [{ x: place.x, y: p.y }, { x: outlet.x, y: p.y }], { size: '200 mm', deviceCode: 'SD' })
          }
          mark('mechanical', 'RG', { x: place.x + 700, y: place.y + 700 }, room)
        }
        supplies.push({ mark: mark('power', 'IS', outdoorAt, room), drop: 1 })
      })
    }
    for (const room of usable.filter((item) => item.category === 'wet' || roomUse(item) === 'kitchen')) {
      const count = Math.max(1, Math.ceil(room.areaM2 / 15))
      for (const p of gridIn(room, rooms, footprint, count)) {
        const at = { x: p.x + 400, y: p.y - 400 }
        mark('mechanical', 'EF', at, room)
        const out = nearestOutside(at, footprint, 300)
        route('mechanical', 'extract', squarePath(at, out.outside, footprint), { size: '150 mm', flowLs: Math.round((room.areaM2 / count) * heightM * ((settings.wetAirChanges ?? 15) / 3.6)), deviceCode: 'EF' })
      }
    }
  }
  const PLUG: Record<string, number> = { SO: 200, SP: 1500 }

  // ——— Plumbing ———
  const wetRooms = usable.filter((room) => {
    const s = sanitaryFor(room)
    return s.WC + s.UR + s.BAS + s.SHW + s.SNK > 0
  })
  if (settings.plumbingInScope && wetRooms.length) {
    // Water comes down one riser next to the largest wet room and feeds the others from the ceiling.
    const first = [...wetRooms].sort((a, b) => b.areaM2 - a.areaM2)[0]
    const riserOut = nearestOutside(centre(first), footprint, 500)
    const riser = mark('plumbing', 'RS', { x: riserOut.wall.x, y: riserOut.wall.y }, first)
    for (const room of wetRooms) {
      const need = sanitaryFor(room)
      const list = (Object.entries(need) as Array<[keyof SanitaryPlan, number]>).flatMap(([code, count]) => Array.from({ length: count }, () => code))
      const spots = alongWalls(room, rooms, footprint, entriesOf(room, rooms, doors), list.length)
      const fittings = list.map((code, i) => mark('plumbing', code, spots[i], room))
      const entry = alongWalls(room, rooms, footprint, entriesOf(room, rooms, doors), 1, 4)[0]
      const valve = mark('plumbing', 'SV', entry, room)
      route('plumbing', 'cold', squarePath(riser, valve, footprint), { size: fittings.length > 6 ? '32 mm' : '25 mm', dropM: Math.round(Math.max(0, heightM - 1) * 10) / 10, deviceCode: 'SV' })
      let at: PtMm = valve
      const remaining = [...fittings]
      while (remaining.length) {
        remaining.sort((a, b) => dist(a, at) - dist(b, at))
        const next = remaining.shift()!
        route('plumbing', 'cold', squarePath(at, next, footprint), { size: '20 mm', dropM: 1, deviceCode: next.code })
        at = next
      }
      const hot = fittings.filter((item) => item.code === 'BAS' || item.code === 'SHW' || item.code === 'SNK')
      if (hot.length) {
        const heaterAt = { x: entry.x, y: Math.min(room.bbox.y1 - 160, entry.y + 450) }
        const heater = mark('plumbing', 'WH', heaterAt, room)
        heaters.push({ mark: mark('power', 'SP', heaterAt, room), drop: Math.max(0, heightM - 2) })
        let from: PtMm = heater
        const queue = [...hot]
        while (queue.length) {
          queue.sort((a, b) => dist(a, from) - dist(b, from))
          const next = queue.shift()!
          route('plumbing', 'hot', squarePath({ x: from.x + 90, y: from.y + 90 }, { x: next.x + 90, y: next.y + 90 }, footprint), { size: '20 mm', dropM: 1, deviceCode: next.code })
          from = next
        }
      }
      // Waste runs to the stack on the nearest outside wall. WCs go on the 110 mm line, the rest on 50 mm.
      const out = nearestOutside(centre(room), footprint, 700)
      const stack = mark('plumbing', 'ST', out.wall, room)
      const drain = gridIn(room, rooms, footprint, Math.max(1, Math.round(room.areaM2 / 12)))
      drain.forEach((p) => mark('plumbing', 'FD', p, room))
      const soil = fittings.filter((item) => item.code === 'WC').sort((a, b) => dist(b, stack) - dist(a, stack))
      soil.forEach((item, i) => {
        const to = i < soil.length - 1 ? soil[i + 1] : stack
        route('plumbing', 'soil', squarePath(item, to, footprint), { size: '110 mm', dropM: 0.4, deviceCode: 'WC' })
      })
      const waste = [...fittings.filter((item) => item.code !== 'WC'), ...marks.filter((item) => item.code === 'FD' && item.drawingId === sheetId('plumbing') && drain.some((p) => Math.round(p.x) === item.x && Math.round(p.y) === item.y))]
      waste.sort((a, b) => dist(b, stack) - dist(a, stack))
      waste.forEach((item, i) => {
        const to = i < waste.length - 1 ? waste[i + 1] : stack
        route('plumbing', 'waste', squarePath({ x: item.x - 90, y: item.y - 90 }, { x: to.x - 90, y: to.y - 90 }, footprint), { size: '50 mm', dropM: 0.4, deviceCode: item.code })
      })
      const chamber = mark('plumbing', 'IC', out.outside, room)
      route('plumbing', 'drain', [stack, chamber], { size: '160 mm', deviceCode: 'IC' })
    }
    // Chambers join up in one line outside the building.
    const chambers = marks.filter((item) => item.code === 'IC').sort((a, b) => a.x - b.x || a.y - b.y)
    for (let i = 1; i < chambers.length; i += 1) route('plumbing', 'drain', squarePath(chambers[i - 1], chambers[i], []), { size: '160 mm', deviceCode: 'IC' })
  }

  runCircuit('power', 'power', 'S', sockets, 8, 20, '4', '20', (code) => PLUG[code] ?? 200)
  runCircuit('power', 'ac-supply', 'A', supplies, 1, 32, '6', '25', () => 0)
  circuits.filter((circuit) => circuit.id.startsWith('A')).forEach((circuit, i) => {
    // An air conditioner draws roughly a third of its cooling output.
    const unit = units[i]
    if (unit) circuit.watts = Math.round((unit.sizeKw * 1000) / 3)
  })
  runCircuit('power', 'power', 'W', heaters, 1, 20, '4', '20', (code) => PLUG[code] ?? 1500)

  const board = mark('power', 'DB', db, boardRoom)
  marks.push({ ...board, id: 'lighting-DB', drawingId: sheetId('lighting') })
  const meter = nearestOutside(db, footprint, 600)
  mark('power', 'EP', meter.outside, null)
  route('power', 'feeder', squarePath(meter.outside, db, footprint), { size: '', dropM: 2, deviceCode: 'DB' })

  // ——— Data ———
  if (settings.dataInScope) {
    const rackRoom = usable.find((room) => roomUse(room) === 'server') ?? boardRoom
    const rackAt = alongWalls(rackRoom, rooms, footprint, entriesOf(rackRoom, rooms, doors), 1, 6)[0]
    mark('data', 'RK', rackAt, rackRoom)
    const outlets: Device[] = []
    for (const room of usable) {
      if (!USE[roomUse(room)].data) continue
      const count = Math.max(1, Math.ceil(room.areaM2 / 12))
      for (const p of alongWalls(room, rooms, footprint, entriesOf(room, rooms, doors), count, 1)) outlets.push({ mark: mark('data', 'DO', { x: p.x, y: p.y }, room), drop: deviceDrop })
      if (room.areaM2 >= 40) for (const p of gridIn(room, rooms, footprint, Math.max(1, Math.round(room.areaM2 / 120)))) outlets.push({ mark: mark('data', 'AP', p, room), drop: 0 })
    }
    // Outlets share a conduit in groups of four; every outlet still has its own cable back to the cabinet.
    chain(outlets, rackAt, 4).forEach((run, index) => {
      let at: PtMm = rackAt
      let soFar = 1.5
      run.forEach((device, i) => {
        const points = squarePath(at, device.mark, footprint, i === 0 ? ((index % 5) - 2) * 90 : 0)
        soFar += pathLengthM(points)
        route('data', 'data', points, { circuit: `D${index + 1}`, size: '25', dropM: device.drop, bends: bendsIn(points) + (device.drop ? 1 : 0), cableM: Math.round((soFar + device.drop) * 100) / 100, deviceCode: device.mark.code })
        at = device.mark
      })
    })
  }

  // ——— Fire alarm ———
  if (settings.fireInScope) {
    const devices: Device[] = []
    for (const room of usable) {
      const use = roomUse(room)
      const code = use === 'kitchen' ? 'HD' : 'SM'
      // One detector covers up to about 60 m² of open ceiling (7.5 m radius); toilets under 5 m² need none.
      if (use === 'wet' && room.areaM2 < 5) continue
      for (const p of gridIn(room, rooms, footprint, Math.max(1, Math.ceil(room.areaM2 / 60)))) devices.push({ mark: mark('fire', code, { x: p.x - 450, y: p.y + 450 }, room), drop: 0 })
      if (use === 'corridor' || use === 'stair') devices.push({ mark: mark('fire', 'SR', alongWalls(room, rooms, footprint, [], 1)[0], room), drop: 0.5 })
    }
    const area = usable.reduce((sum, room) => sum + room.areaM2, 0)
    const big = [...usable].filter((room) => room.category !== 'wet').sort((a, b) => b.areaM2 - a.areaM2)[0] ?? usable[0]
    const sounders = Math.max(1, Math.ceil(area / 200)) - devices.filter((device) => device.mark.code === 'SR').length
    if (sounders > 0) for (const p of alongWalls(big, rooms, footprint, entriesOf(big, rooms, doors), sounders, 3)) devices.push({ mark: mark('fire', 'SR', p, big), drop: 0.5 })
    // A call point at each way out. Doors closer than 6 m share one.
    const outs: PtMm[] = []
    for (const door of exits) if (outs.every((p) => dist(p, door.at) > 6000)) outs.push(door.at)
    if (!outs.length) outs.push(mainDoor)
    for (const p of outs) {
      const at = nearestOutside(p, footprint, 0).wall
      const inside = { x: at.x + 700, y: at.y }
      devices.push({ mark: mark('fire', 'CP', inside, owner(rooms, inside)), drop: switchDrop })
      mark('fire', 'FE', { x: inside.x + 500, y: inside.y }, owner(rooms, inside))
    }
    const extra = Math.max(2, Math.ceil(area / 200)) - outs.length
    if (extra > 0) for (const p of alongWalls(big, rooms, footprint, entriesOf(big, rooms, doors), extra, 5)) mark('fire', 'FE', p, big)
    const panelAt = nearestOutside(mainDoor, footprint, 0).wall
    const panel = mark('fire', 'FP', { x: panelAt.x - 700, y: panelAt.y }, owner(rooms, panelAt))
    // One loop: out from the panel, through every device, and back.
    let at: PtMm = panel
    const order = chain(devices, panel, devices.length)[0] ?? []
    order.forEach((device, i) => {
      const points = squarePath(at, device.mark, footprint)
      route('fire', 'fire-loop', points, { circuit: 'Loop 1', size: '20', dropM: Math.round((device.drop * 2 + (i === 0 ? switchDrop : 0)) * 100) / 100, bends: bendsIn(points) + (device.drop ? 2 : 0), deviceCode: device.mark.code })
      at = device.mark
    })
    if (order.length) route('fire', 'fire-loop', squarePath(at, panel, footprint, 90), { circuit: 'Loop 1', size: '20', dropM: Math.round(switchDrop * 100) / 100, bends: 2, deviceCode: 'FP' })
  }

  return { marks, routes, circuits, units, building, db }
}

/** Rectangular duct for a flow at about 5 m/s, kept no deeper than 300 mm for the ceiling void. */
export function ductSize(flowLs: number) {
  const area = flowLs / 1000 / 5
  const depth = area > 0.075 ? 300 : 250
  const width = Math.max(200, Math.ceil((area * 1e6) / depth / 50) * 50)
  return `${width} × ${depth}`
}

/** Sheet metal in a metre of rectangular duct, m². */
export function ductGirthM(size: string) {
  const [w, d] = size.split('×').map((part) => Number(part.trim()))
  return Number.isFinite(w) && Number.isFinite(d) ? (2 * (w + d)) / 1000 : 0
}
