import type { ProductId } from '@/products'

/**
 * The design document. Everything is in millimetres: plan x runs right, plan y runs up,
 * heights are measured from the level the element sits on.
 */
export type Pt = [number, number]

export type WallType = {
  id: 'lgs-ext' | 'lgs-int' | 'precast' | 'block'
  name: string
  thickness: number
  material: string
  color: string
  /** Stud section when the wall is light gauge steel, as named in the estimation engine. */
  section?: string
}

export const WALL_TYPES: WallType[] = [
  { id: 'lgs-ext', name: 'LGS external wall, 200 mm', thickness: 200, material: 'Light gauge steel', color: '#d9dde6', section: '600S162-54' },
  { id: 'lgs-int', name: 'LGS internal wall, 180 mm', thickness: 180, material: 'Light gauge steel', color: '#eceef3', section: '600S162-43' },
  { id: 'precast', name: 'Precast concrete wall, 200 mm', thickness: 200, material: 'Precast concrete', color: '#b9b6ae' },
  { id: 'block', name: 'Block wall, 200 mm', thickness: 200, material: 'Concrete block', color: '#cfc4b4' },
]

export const wallType = (id: WallType['id']) => WALL_TYPES.find((row) => row.id === id) ?? WALL_TYPES[0]

/** `at` is the middle of the opening, measured along the wall from a. A door hangs at its a end and swings to the left of a to b unless told otherwise. */
export type Opening = { id: string; kind: 'door' | 'window'; at: number; width: number; height: number; sill: number; hinge?: 'a' | 'b'; side?: 'left' | 'right' }
/** `thickness` is set when the wall is not the standard thickness of its type, as on a measured drawing. */
export type Wall = { kind: 'wall'; id: string; level: string; type: WallType['id']; thickness?: number; a: Pt; b: Pt; height: number; openings: Opening[] }
export type Slab = { kind: 'slab'; id: string; level: string; points: Pt[]; thickness: number }
export type Roof = { kind: 'roof'; id: string; level: string; a: Pt; b: Pt; shape: 'flat' | 'mono' | 'gable'; pitch: number; ridge: 'x' | 'y'; thickness: number; base: number }
export type Column = { kind: 'column'; id: string; level: string; at: Pt; width: number; depth: number; height: number; material: 'Steel' | 'Concrete' }
export type Beam = { kind: 'beam'; id: string; level: string; a: Pt; b: Pt; width: number; depth: number; top: number; material: 'Steel' | 'Concrete' }
export type Item = Wall | Slab | Roof | Column | Beam
export type Level = { id: string; name: string; height: number }
/** A room name written on the plan. The room itself is whatever the walls around this point enclose. */
export type Label = { id: string; level: string; at: Pt; name: string }
/** A PDF page laid under a level. `origin` is where the page's top left corner sits in the plan. */
export type Drawing = { id: string; level: string; name: string; page: number; mmPerPt: number; origin: Pt; width: number; height: number }

export type Design = {
  version: 1
  id: string
  name: string
  product: ProductId
  studSpacing: number
  levels: Level[]
  items: Item[]
  labels?: Label[]
  drawings?: Drawing[]
  updatedAt: number
}

export const wallThickness = (wall: Pick<Wall, 'type' | 'thickness'>) => wall.thickness ?? wallType(wall.type).thickness

export const KIND_NAME: Record<Item['kind'] | Opening['kind'], string> = {
  wall: 'Wall', slab: 'Floor', roof: 'Roof', column: 'Column', beam: 'Beam', door: 'Door', window: 'Window',
}

/* ---------- ids ---------- */

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'
/** Ids are valid IFC GlobalIds, so an element keeps its identity each time the design is exported. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(22))
  return GUID_CHARS[bytes[0] % 4] + Array.from(bytes.subarray(1), (byte) => GUID_CHARS[byte % 64]).join('')
}

export function newDesign(name: string, product: ProductId): Design {
  const height = product === 'warehouse' ? 6000 : product === 'pods' ? 2500 : 3000
  return { version: 1, id: newId(), name, product, studSpacing: 600, levels: [{ id: newId(), name: 'Ground floor', height }], items: [], updatedAt: Date.now() }
}

/* ---------- plan geometry ---------- */

export const add = (p: Pt, q: Pt, k = 1): Pt => [p[0] + q[0] * k, p[1] + q[1] * k]
export const sub = (p: Pt, q: Pt): Pt => [p[0] - q[0], p[1] - q[1]]
export const dot = (p: Pt, q: Pt) => p[0] * q[0] + p[1] * q[1]
export const cross = (p: Pt, q: Pt) => p[0] * q[1] - p[1] * q[0]
export const dist = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1])
export const unit = (p: Pt): Pt => {
  const length = Math.hypot(p[0], p[1]) || 1
  return [p[0] / length, p[1] / length]
}
export const left = (d: Pt): Pt => [-d[1], d[0]]
export const same = (p: Pt, q: Pt) => dist(p, q) < 1
export const wallLength = (wall: { a: Pt; b: Pt }) => dist(wall.a, wall.b)

export function polygonArea(points: Pt[]) {
  return Math.abs(points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length]), 0)) / 2
}

export function insidePolygon(p: Pt, points: Pt[]) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Closest point on a segment: how far along it in mm, and how far away. */
export function project(p: Pt, a: Pt, b: Pt) {
  const length = dist(a, b)
  const d = unit(sub(b, a))
  const along = Math.min(length, Math.max(0, dot(sub(p, a), d)))
  const point = add(a, d, along)
  return { along, point, away: dist(p, point) }
}

export function levelBase(design: Design, id: string) {
  let base = 0
  for (const level of design.levels) {
    if (level.id === id) return base
    base += level.height
  }
  return 0
}

/** How far each side of a wall end moves along the wall (away from the joint) so corners meet cleanly. */
function endTrim(wall: Wall, end: 'a' | 'b', walls: Wall[]): { l: number; r: number } {
  const p = wall[end]
  const d = unit(sub(end === 'a' ? wall.b : wall.a, p))
  const n = left(d)
  const half = wallThickness(wall) / 2
  const limit = Math.max(half * 8, 1)
  const spokes: Array<{ d: Pt; half: number; turn: number }> = []
  let host: Wall | null = null
  for (const other of walls) {
    if (other.id === wall.id || wallLength(other) < 1) continue
    const atA = same(other.a, p)
    if (atA || same(other.b, p)) {
      const e = unit(sub(atA ? other.b : other.a, p))
      const turn = (Math.atan2(cross(d, e), dot(d, e)) + Math.PI * 2) % (Math.PI * 2)
      spokes.push({ d: e, half: wallThickness(other) / 2, turn })
    } else if (project(p, other.a, other.b).away < 1) host = other
  }
  const meet = (side: 1 | -1, e: Pt, offset: number) => {
    const turn = cross(d, e)
    if (Math.abs(turn) < 0.08) return 0
    // Where this wall's face meets the other wall's face, measured along this wall.
    const gap = sub(add([0, 0], left(e), offset), add([0, 0], n, side * half))
    return Math.max(-limit, Math.min(limit, cross(gap, e) / turn))
  }
  if (spokes.length) {
    spokes.sort((x, y) => x.turn - y.turn)
    const next = spokes[0]
    const previous = spokes[spokes.length - 1]
    return { l: meet(1, next.d, -next.half), r: meet(-1, previous.d, previous.half) }
  }
  if (host) {
    const e = unit(sub(host.b, host.a))
    const offset = (dot(d, left(e)) >= 0 ? 1 : -1) * (wallThickness(host) / 2)
    return { l: meet(1, e, offset), r: meet(-1, e, offset) }
  }
  return { l: 0, r: 0 }
}

/** Wall outline along its own axis: x offsets of the four corners, start and end, left and right face. */
export type WallEnds = { length: number; half: number; startL: number; startR: number; endL: number; endR: number }

export function wallEnds(wall: Wall, walls: Wall[]): WallEnds {
  const length = wallLength(wall)
  const start = endTrim(wall, 'a', walls)
  const end = endTrim(wall, 'b', walls)
  // Looking back from b, left and right swap.
  return { length, half: wallThickness(wall) / 2, startL: start.l, startR: start.r, endL: length - end.r, endR: length - end.l }
}

/** A point given along the wall and to its left. */
export function onWall(wall: { a: Pt; b: Pt }, along: number, aside = 0): Pt {
  const d = unit(sub(wall.b, wall.a))
  return add(add(wall.a, d, along), left(d), aside)
}

export function wallsOn(design: Design, level: string) {
  return design.items.filter((item): item is Wall => item.kind === 'wall' && item.level === level)
}

/**
 * A roof is one cross-section run along its ridge. In the section, u goes across the ridge and v goes up;
 * `across` and `axis` are the plan directions of u and of the ridge, `origin` is where u is 0.
 */
export function roofPlacement(roof: Roof): { section: Pt[]; run: number; span: number; origin: Pt; axis: Pt; across: Pt } {
  const x0 = Math.min(roof.a[0], roof.b[0])
  const x1 = Math.max(roof.a[0], roof.b[0])
  const y0 = Math.min(roof.a[1], roof.b[1])
  const y1 = Math.max(roof.a[1], roof.b[1])
  const alongX = roof.ridge === 'x'
  const run = alongX ? x1 - x0 : y1 - y0
  const span = alongX ? y1 - y0 : x1 - x0
  const angle = (roof.pitch * Math.PI) / 180
  const slope = Math.tan(angle)
  const t = roof.thickness
  const v = t / Math.cos(angle)
  const rise = (span / 2) * slope
  const section: Pt[] =
    roof.shape === 'flat' ? [[0, 0], [span, 0], [span, t], [0, t]]
    : roof.shape === 'mono' ? [[0, 0], [span, span * slope], [span, span * slope + v], [0, v]]
    : [[0, 0], [span / 2, rise], [span, 0], [span, v], [span / 2, rise + v], [0, v]]
  return alongX
    ? { section, run, span, origin: [x0, y0], axis: [1, 0], across: [0, 1] }
    : { section, run, span, origin: [x1, y0], axis: [0, 1], across: [-1, 0] }
}

/* ---------- openings ---------- */

export const OPENING_GAP = 50

/** Nearest place on the wall where the opening fits, or null when it cannot. */
export function fitOpening(wall: Wall, opening: Omit<Opening, 'id'> & { id?: string }): Opening | null {
  const length = wallLength(wall)
  const half = opening.width / 2
  // Too tall for the wall: it is cut to fit, not lost.
  const height = Math.min(opening.height, wall.height - 50)
  const sill = opening.kind === 'door' ? 0 : Math.min(opening.sill, wall.height - 50 - height)
  if (sill < 0 || height < 100 || opening.width < 100) return null
  // Free stretches between the other openings.
  const taken = wall.openings
    .filter((row) => row.id !== opening.id)
    .map((row) => [row.at - row.width / 2 - OPENING_GAP, row.at + row.width / 2 + OPENING_GAP])
    .sort((x, y) => x[0] - y[0])
  let best: number | null = null
  let from = OPENING_GAP
  for (const [start, end] of [...taken, [length - OPENING_GAP, length]]) {
    if (start - from >= opening.width - 0.5) {
      const at = Math.min(start - half, Math.max(from + half, opening.at))
      if (best === null || Math.abs(at - opening.at) < Math.abs(best - opening.at)) best = at
    }
    from = Math.max(from, end)
  }
  if (best === null) return null
  return { ...opening, id: opening.id ?? newId(), at: Math.round(best * 10) / 10, height, sill }
}

/** Keep every opening inside its wall after the wall changes. Openings that no longer fit are dropped. */
export function refit(wall: Wall): Wall {
  const kept: Opening[] = []
  for (const opening of wall.openings) {
    const fitted = fitOpening({ ...wall, openings: kept }, opening)
    if (fitted) kept.push(fitted)
  }
  return { ...wall, openings: kept }
}

/* ---------- edits (each returns a new design) ---------- */

export function patchItem(design: Design, id: string, patch: Partial<Item>): Design {
  return {
    ...design,
    items: design.items.map((item) => {
      if (item.id !== id) return item
      const next = { ...item, ...patch } as Item
      return next.kind === 'wall' ? refit(next) : next
    }),
  }
}

export function patchOpening(design: Design, id: string, patch: Partial<Opening>): Design {
  return {
    ...design,
    items: design.items.map((item) => {
      if (item.kind !== 'wall') return item
      const opening = item.openings.find((row) => row.id === id)
      if (!opening) return item
      const fitted = fitOpening(item, { ...opening, ...patch })
      return fitted ? { ...item, openings: item.openings.map((row) => (row.id === id ? fitted : row)) } : item
    }),
  }
}

export function removeIds(design: Design, ids: ReadonlySet<string>): Design {
  return {
    ...design,
    items: design.items
      .filter((item) => !ids.has(item.id))
      .map((item) => (item.kind === 'wall' && item.openings.some((row) => ids.has(row.id)) ? { ...item, openings: item.openings.filter((row) => !ids.has(row.id)) } : item)),
  }
}

/** Give a wall new ends. Its openings stay where they stand when only one end moves. */
function reshape(wall: Wall, a: Pt, b: Pt): Wall {
  const openings = a !== wall.a && b !== wall.b ? wall.openings : wall.openings.map((row) => ({ ...row, at: Math.round(project(onWall(wall, row.at), a, b).along * 10) / 10 }))
  return refit({ ...wall, a, b, openings })
}

/** Move the given corners by one step. Joined walls and the floor corners beside them follow. */
export function moveCorners(design: Design, level: string, corners: Pt[], by: Pt, skip: ReadonlySet<string> = new Set()): Design {
  const hit = (p: Pt, reach: number) => corners.some((corner) => dist(corner, p) <= reach)
  const shift = (p: Pt, reach = 1): Pt => (hit(p, reach) ? add(p, by) : p)
  return {
    ...design,
    items: design.items.map((item) => {
      if (item.level !== level || skip.has(item.id)) return item
      if (item.kind === 'wall') {
        const a = shift(item.a)
        const b = shift(item.b)
        return a === item.a && b === item.b ? item : reshape(item, a, b)
      }
      if (item.kind === 'slab' && item.points.some((p) => hit(p, 220))) return { ...item, points: item.points.map((p) => shift(p, 220)) }
      return item
    }),
  }
}

export function moveIds(design: Design, ids: ReadonlySet<string>, by: Pt): Design {
  const corners = new Map<string, Pt[]>()
  const items = design.items.map((item): Item => {
    if (!ids.has(item.id)) return item
    if (item.kind === 'wall') corners.set(item.level, [...(corners.get(item.level) ?? []), item.a, item.b])
    if (item.kind === 'slab') return { ...item, points: item.points.map((p) => add(p, by)) }
    if (item.kind === 'column') return { ...item, at: add(item.at, by) }
    return { ...item, a: add(item.a, by), b: add(item.b, by) }
  })
  let next: Design = { ...design, items }
  for (const [level, points] of corners) next = moveCorners(next, level, points, by, ids)
  // Walls that end against the side of a moved wall grow or shrink to keep touching it.
  const moved = design.items.filter((item): item is Wall => item.kind === 'wall' && ids.has(item.id))
  if (!moved.length) return next
  const follow = (wall: Wall, p: Pt): Pt => {
    const host = moved.find((row) => row.level === wall.level && project(p, row.a, row.b).away < 1 && !same(p, row.a) && !same(p, row.b))
    if (!host) return p
    const d = unit(sub(wall.b, wall.a))
    const e = unit(sub(host.b, host.a))
    const turn = cross(d, e)
    if (Math.abs(turn) < 0.05) return p
    const slide = cross(sub(add(host.a, by), p), e) / turn
    return Math.abs(slide) < 0.05 ? p : add(p, d, slide)
  }
  return {
    ...next,
    items: next.items.map((item) => {
      if (item.kind !== 'wall' || ids.has(item.id)) return item
      const a = follow(item, item.a)
      const b = follow(item, item.b)
      return a === item.a && b === item.b ? item : reshape(item, a, b)
    }),
  }
}

export function duplicateIds(design: Design, ids: ReadonlySet<string>, by: Pt, level?: string): { design: Design; ids: string[] } {
  const copies = design.items.filter((item) => ids.has(item.id)).map((item): Item => {
    const base = { id: newId(), level: level ?? item.level }
    if (item.kind === 'wall') return { ...item, ...base, a: add(item.a, by), b: add(item.b, by), openings: item.openings.map((row) => ({ ...row, id: newId() })) }
    if (item.kind === 'slab') return { ...item, ...base, points: item.points.map((p) => add(p, by)) }
    if (item.kind === 'column') return { ...item, ...base, at: add(item.at, by) }
    return { ...item, ...base, a: add(item.a, by), b: add(item.b, by) }
  })
  return { design: { ...design, items: [...design.items, ...copies] }, ids: copies.map((item) => item.id) }
}

/* ---------- rooms and levels ---------- */

/** Four walls around a rectangle, sharing any wall that already stands there, and a floor under it when asked. */
export function roomItems(design: Design, level: string, from: Pt, to: Pt, wall: { type: WallType['id']; height: number; thickness?: number }, floor?: { thickness: number }): Item[] {
  const x0 = Math.min(from[0], to[0])
  const x1 = Math.max(from[0], to[0])
  const y0 = Math.min(from[1], to[1])
  const y1 = Math.max(from[1], to[1])
  const corners: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  const standing = wallsOn(design, level)
  const items: Item[] = corners
    .map((a, i): Wall => ({ kind: 'wall', id: newId(), level, ...wall, a, b: corners[(i + 1) % 4], openings: [] }))
    .filter((side) => !standing.some((other) => project(side.a, other.a, other.b).away < 1 && project(side.b, other.a, other.b).away < 1))
  if (floor) {
    const out = wallThickness(wall) / 2
    items.unshift({ kind: 'slab', id: newId(), level, points: [[x0 - out, y0 - out], [x1 + out, y0 - out], [x1 + out, y1 + out], [x0 - out, y1 + out]], ...floor })
  }
  return items
}

/** Move the top of an element when it sits within `slack` below the top of its storey. */
function raise(item: Item, storey: number, by: number, slack: number): Item {
  const reaches = (top: number) => top <= storey && storey - top <= slack && top + by > 0
  if (item.kind === 'wall' && reaches(item.height)) return refit({ ...item, height: item.height + by })
  if (item.kind === 'column' && reaches(item.height)) return { ...item, height: item.height + by }
  if (item.kind === 'beam' && reaches(item.top)) return { ...item, top: item.top + by }
  if (item.kind === 'roof' && reaches(item.base)) return { ...item, base: item.base + by }
  return item
}

/** A new level on top of the given one, empty or with the same walls, floors, columns and beams. */
export function addLevelAbove(design: Design, level: string, copy: boolean, given: Partial<Omit<Level, 'id'>> = {}): { design: Design; id: string } {
  const id = newId()
  const at = design.levels.findIndex((row) => row.id === level)
  const below = design.levels[at]
  const next: Design = { ...design, levels: [...design.levels.slice(0, at + 1), { id, name: `Level ${design.levels.length}`, height: below.height, ...given }, ...design.levels.slice(at + 1)] }
  if (!copy) return { design: next, id }
  // The roof stays off the copy: it belongs on the top level only.
  const ids = new Set(design.items.filter((item) => item.level === level && item.kind !== 'roof').map((item) => item.id))
  const floor = Math.max(0, ...design.items.map((item) => (item.kind === 'slab' && item.level === level ? item.thickness : 0)))
  const copied = duplicateIds(next, ids, [0, 0], id)
  const mine = new Set(copied.ids)
  const labels = [...(design.labels ?? []), ...(design.labels ?? []).filter((row) => row.level === level).map((row) => ({ ...row, id: newId(), level: id }))]
  // The new floor hangs below its level, so what stands under it stops at its underside.
  const items = copied.design.items.map((item) => (item.level === level && item.kind !== 'roof' ? raise(item, below.height, -floor, 0) : mine.has(item.id) ? raise(item, below.height, (given.height ?? below.height) - below.height, 600) : item))
  return { design: { ...copied.design, items, labels }, id }
}

export function setLevelHeight(design: Design, level: string, height: number): Design {
  const was = design.levels.find((row) => row.id === level)?.height ?? height
  return {
    ...design,
    levels: design.levels.map((row) => (row.id === level ? { ...row, height } : row)),
    // What reached the top of the storey, or the underside of the floor above, still does.
    items: design.items.map((item) => (item.level === level ? raise(item, was, height - was, 600) : item)),
  }
}

export function removeLevel(design: Design, level: string): Design {
  if (design.levels.length < 2) return design
  const keep = <T extends { level: string }>(rows: T[] | undefined) => rows?.filter((row) => row.level !== level)
  return { ...design, levels: design.levels.filter((row) => row.id !== level), items: keep(design.items)!, labels: keep(design.labels), drawings: keep(design.drawings) }
}

/* ---------- marks ---------- */

const PREFIX: Record<Item['kind'] | Opening['kind'], string> = { wall: 'W', slab: 'F', roof: 'R', column: 'C', beam: 'B', door: 'D', window: 'WN' }

/** W101, D203 and so on: level number then running number, in drawing order. */
export function marksOf(design: Design): Map<string, string> {
  const marks = new Map<string, string>()
  design.levels.forEach((level, index) => {
    const next: Record<string, number> = {}
    const mark = (id: string, kind: Item['kind'] | Opening['kind']) => {
      next[kind] = (next[kind] ?? 0) + 1
      marks.set(id, `${PREFIX[kind]}${index + 1}${String(next[kind]).padStart(2, '0')}`)
    }
    for (const item of design.items) {
      if (item.level !== level.id) continue
      mark(item.id, item.kind)
      if (item.kind === 'wall') for (const opening of item.openings) mark(opening.id, opening.kind)
    }
  })
  return marks
}

/* ---------- a finished example to open and take apart ---------- */

export function exampleDesign(): Design {
  const design = newDesign('Example: two-bedroom unit', 'lgs')
  const level = design.levels[0].id
  const wall = (type: WallType['id'], a: Pt, b: Pt, openings: Array<Omit<Opening, 'id'>> = []): Wall => ({
    kind: 'wall', id: newId(), level, type, a, b, height: 3000, openings: openings.map((row) => ({ ...row, id: newId() })),
  })
  const door = (at: number, width = 900): Omit<Opening, 'id'> => ({ kind: 'door', at, width, height: 2100, sill: 0 })
  const window = (at: number, width = 1500): Omit<Opening, 'id'> => ({ kind: 'window', at, width, height: 1200, sill: 900 })
  design.items = [
    { kind: 'slab', id: newId(), level, points: [[-100, -100], [10900, -100], [10900, 7300], [-100, 7300]], thickness: 200 },
    wall('lgs-ext', [0, 0], [10800, 0], [window(1900), door(4800, 1000), window(8400, 2100)]),
    wall('lgs-ext', [10800, 0], [10800, 7200], [window(3600, 2100)]),
    wall('lgs-ext', [10800, 7200], [0, 7200], [window(2400), window(5400, 600), window(8900)]),
    wall('lgs-ext', [0, 7200], [0, 0], [window(5400)]),
    wall('lgs-int', [3900, 0], [3900, 7200], [door(3000), door(4200)]),
    wall('lgs-int', [0, 3600], [3900, 3600]),
    wall('lgs-int', [3900, 4800], [6600, 4800], [door(1900, 800)]),
    wall('lgs-int', [6600, 4800], [6600, 7200]),
    { kind: 'roof', id: newId(), level, a: [-500, -500], b: [11300, 7700], shape: 'gable', pitch: 12, ridge: 'x', thickness: 200, base: 3000 },
  ]
  return design
}

/** Reject files that are not a design before they reach the editor. */
export function readDesign(value: unknown): Design | null {
  const design = value as Design | null
  if (!design || design.version !== 1 || typeof design.id !== 'string' || typeof design.name !== 'string') return null
  if (!Array.isArray(design.levels) || !design.levels.length || !Array.isArray(design.items)) return null
  const number = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  const point = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every(number)
  const levels = new Set(design.levels.map((level) => level.id))
  if (!design.levels.every((level) => typeof level.name === 'string' && number(level.height) && level.height > 0)) return null
  const valid = design.items.every((item) => {
    if (!item || typeof item.id !== 'string' || !levels.has(item.level)) return false
    if (item.kind === 'wall') return point(item.a) && point(item.b) && number(item.height) && Array.isArray(item.openings) && item.openings.every((row) => number(row.at) && number(row.width) && number(row.height) && number(row.sill))
    if (item.kind === 'slab') return Array.isArray(item.points) && item.points.length > 2 && item.points.every(point) && number(item.thickness)
    if (item.kind === 'roof') return point(item.a) && point(item.b) && number(item.pitch) && number(item.thickness) && number(item.base)
    if (item.kind === 'column') return point(item.at) && number(item.width) && number(item.depth) && number(item.height)
    if (item.kind === 'beam') return point(item.a) && point(item.b) && number(item.width) && number(item.depth) && number(item.top)
    return false
  })
  if (!valid) return null
  // Optional extras are dropped when they are not usable, so an odd one never blocks the design.
  const labels = Array.isArray(design.labels) ? design.labels.filter((row) => row && typeof row.name === 'string' && point(row.at) && levels.has(row.level)) : undefined
  const drawings = Array.isArray(design.drawings) ? design.drawings.filter((row) => row && typeof row.id === 'string' && number(row.mmPerPt) && point(row.origin) && number(row.width) && number(row.height) && levels.has(row.level)) : undefined
  return { ...design, labels, drawings }
}
