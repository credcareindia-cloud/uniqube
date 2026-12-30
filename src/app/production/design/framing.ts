import { kgPerM, P } from '@/studio/lib/superstructure/rules'
import { dist, polygonArea, WALL_TYPES, wallLength, wallThickness, wallType, type Design, type Wall } from './model'

/** Millimetres. 600S162: 152.4 mm web, 41.3 mm flange. 362S162 has a 92.1 mm web. */
export const STUD = { web: 152.4, flange: 41.3, lip: 12.7, steel: 1.4 }
const SLIM_WEB = 92.1

/** The wall type's stud, or the 92 mm one when the wall is too thin for it. Null when no stud in the library fits. */
export function studOf(wall: Wall): { section: string; web: number } | null {
  const section = wallType(wall.type).section
  if (!section) return null
  const thickness = wallThickness(wall)
  if (thickness >= STUD.web) return { section, web: STUD.web }
  return thickness >= SLIM_WEB ? { section: section.replace('600S', '362S'), web: SLIM_WEB } : null
}

export type Role = 'stud' | 'jamb' | 'cripple' | 'track' | 'header' | 'sill' | 'nogging'
/** A straight piece in the wall's own elevation: x along the wall, y up. */
export type Member = { role: Role; x0: number; y0: number; x1: number; y1: number }

const cache = new WeakMap<Wall, { spacing: number; members: Member[] }>()

/**
 * Studs, tracks and noggings for a light gauge steel wall, using the spacing and jamb rules of the
 * estimation engine. It is a layout to look at and count, not a structural check.
 */
export function wallFraming(wall: Wall, spacing: number): Member[] {
  if (!studOf(wall)) return []
  const known = cache.get(wall)
  if (known?.spacing === spacing) return known.members

  const length = wallLength(wall)
  const height = wall.height
  const half = STUD.flange / 2
  const members: Member[] = []
  const put = (role: Role, x0: number, y0: number, x1: number, y1: number) => {
    if (Math.hypot(x1 - x0, y1 - y0) > 60) members.push({ role, x0, y0, x1, y1 })
  }
  const openings = [...wall.openings].sort((x, y) => x.at - y.at).map((row) => ({ ...row, x0: row.at - row.width / 2, x1: row.at + row.width / 2, head: row.sill + row.height }))

  // Tracks: the bottom one stops at doors.
  put('track', 0, height, length, height)
  let from = 0
  for (const opening of openings.filter((row) => row.kind === 'door')) {
    put('track', from, 0, opening.x0, 0)
    from = opening.x1
  }
  put('track', from, 0, length, 0)

  // Studs on the module, then the jambs beside each opening.
  const jambs = Math.max(1, Math.round(P('jamb_studs_per_side')))
  const verticals: number[] = []
  const blocked = (x: number) => openings.find((row) => x > row.x0 - STUD.flange * (jambs + 0.5) && x < row.x1 + STUD.flange * (jambs + 0.5))
  const module: number[] = [half]
  for (let x = spacing; x < length - STUD.flange * 1.5; x += spacing) module.push(x)
  if (length > STUD.flange * 2) module.push(length - half)
  for (const x of module) {
    const opening = blocked(x)
    if (!opening) {
      put('stud', x, 0, x, height)
      verticals.push(x)
    } else if (x > opening.x0 && x < opening.x1) {
      put('cripple', x, opening.head, x, height)
      put('cripple', x, 0, x, opening.sill)
    }
  }
  for (const opening of openings) {
    for (let k = 0; k < jambs; k++) {
      for (const x of [opening.x0 - half - k * STUD.flange, opening.x1 + half + k * STUD.flange]) {
        if (x < half || x > length - half) continue
        put('jamb', x, 0, x, height)
        verticals.push(x)
      }
    }
    put('header', opening.x0, opening.head, opening.x1, opening.head)
    if (opening.sill > 0) put('sill', opening.x0, opening.sill, opening.x1, opening.sill)
  }

  // Noggings between neighbouring verticals, except across an opening.
  verticals.sort((x, y) => x - y)
  const rows = Math.max(0, Math.floor((height - 1) / P('nogging_spacing_mm')))
  for (let row = 1; row <= rows; row++) {
    const y = (height * row) / (rows + 1)
    for (let i = 1; i < verticals.length; i++) {
      const x0 = verticals[i - 1] + half
      const x1 = verticals[i] - half
      if (openings.some((opening) => x0 < opening.x1 && x1 > opening.x0 && y > opening.sill - 60 && y < opening.head + 60)) continue
      put('nogging', x0, y, x1, y)
    }
  }
  cache.set(wall, { spacing, members })
  return members
}

export type QuantityRow = { label: string; value: string; note?: string }

const metres = (mm: number) => `${(mm / 1000).toFixed(1)} m`
const square = (mm2: number) => `${(mm2 / 1e6).toFixed(1)} m²`

export function quantities(design: Design): Array<{ title: string; rows: QuantityRow[] }> {
  const walls = design.items.filter((item): item is Wall => item.kind === 'wall')
  const openings = walls.flatMap((wall) => wall.openings)
  const count = (kind: 'door' | 'window') => openings.filter((row) => row.kind === kind).length
  const groups: Array<{ title: string; rows: QuantityRow[] }> = []

  const wallRows = WALL_TYPES.flatMap((type) => {
    const of = walls.filter((wall) => wall.type === type.id)
    if (!of.length) return []
    const net = of.reduce((sum, wall) => sum + wallLength(wall) * wall.height - wall.openings.reduce((cut, row) => cut + row.width * row.height, 0), 0)
    return [{ label: type.name, value: square(net), note: `${of.length} ${of.length === 1 ? 'wall' : 'walls'}, ${metres(of.reduce((sum, wall) => sum + wallLength(wall), 0))} long. Openings taken off.` }]
  })
  if (wallRows.length) groups.push({ title: 'Walls', rows: wallRows })

  const steel = new Map<string, { mm: number; pieces: number }>()
  for (const wall of walls) {
    const section = studOf(wall)?.section
    if (!section) continue
    const total = steel.get(section) ?? { mm: 0, pieces: 0 }
    for (const member of wallFraming(wall, design.studSpacing)) {
      total.mm += Math.hypot(member.x1 - member.x0, member.y1 - member.y0)
      total.pieces += 1
    }
    steel.set(section, total)
  }
  const steelRows = [...steel].map(([section, total]) => ({ label: section, value: `${Math.round((total.mm / 1000) * kgPerM(section)).toLocaleString('en-GB')} kg`, note: `${total.pieces} pieces, ${metres(total.mm)}` }))
  if (steelRows.length) groups.push({ title: `Wall framing at ${design.studSpacing} mm`, rows: steelRows })

  const other: QuantityRow[] = []
  if (count('door')) other.push({ label: 'Doors', value: String(count('door')) })
  if (count('window')) other.push({ label: 'Windows', value: String(count('window')) })
  let floor = 0
  let concrete = 0
  let roof = 0
  let columns = 0
  let beams = 0
  let beamLength = 0
  for (const item of design.items) {
    if (item.kind === 'slab') {
      floor += polygonArea(item.points)
      concrete += polygonArea(item.points) * item.thickness
    }
    if (item.kind === 'roof') {
      const plan = Math.abs((item.b[0] - item.a[0]) * (item.b[1] - item.a[1]))
      roof += item.shape === 'flat' ? plan : plan / Math.cos((item.pitch * Math.PI) / 180)
    }
    if (item.kind === 'column') columns += 1
    if (item.kind === 'beam') {
      beams += 1
      beamLength += dist(item.a, item.b)
    }
  }
  if (floor) other.push({ label: 'Floors', value: square(floor), note: `${(concrete / 1e9).toFixed(1)} m³` })
  if (roof) other.push({ label: 'Roofs, on the slope', value: square(roof) })
  if (columns) other.push({ label: 'Columns', value: String(columns) })
  if (beams) other.push({ label: 'Beams', value: String(beams), note: metres(beamLength) })
  if (other.length) groups.push({ title: 'Other', rows: other })
  return groups
}
