import { insidePolygon, marksOf, onWall, polygonArea, project, wallLength, wallsOn, wallThickness, type Design, type Item, type Opening, type Pt, type Wall } from '../model'
import { namedRooms, roomCentre, wallNet } from '../rooms'

const n = (value: number) => String(Math.round(value * 10) / 10)
const at = (p: Pt) => `${n(p[0])},${n(p[1])}`

function openingText(row: Opening, mark: string | undefined) {
  const base = `${mark} at ${n(row.at)} ${n(row.width)}x${n(row.height)}`
  return row.kind === 'window' ? `${base} sill ${n(row.sill)}` : `${base} hinge ${row.hinge ?? 'a'} opens ${row.side ?? 'left'}`
}

function itemText(item: Item, marks: Map<string, string>, external: ReadonlySet<string>) {
  const mark = marks.get(item.id)
  if (item.kind === 'wall') {
    const openings = item.openings.map((row) => openingText(row, marks.get(row.id))).join('; ')
    return `${mark} ${item.type} ${n(wallThickness(item))}${external.has(item.id) ? ' outside' : ''} | ${at(item.a)} to ${at(item.b)} | length ${n(wallLength(item))} height ${n(item.height)}${openings ? ` | ${openings}` : ''}`
  }
  if (item.kind === 'slab') return `${mark} floor ${n(item.thickness)} thick, ${n(polygonArea(item.points) / 1e6)} m2 | ${item.points.map(at).join(' ')}`
  if (item.kind === 'roof') return `${mark} ${item.shape} roof${item.shape === 'flat' ? '' : ` ${n(item.pitch)} deg, ridge along ${item.ridge}`}, base ${n(item.base)}, ${n(item.thickness)} thick | ${at(item.a)} to ${at(item.b)}`
  if (item.kind === 'column') return `${mark} ${item.material} column ${n(item.width)}x${n(item.depth)} height ${n(item.height)} | ${at(item.at)}`
  return `${mark} ${item.material} beam ${n(item.width)}x${n(item.depth)} top ${n(item.top)} | ${at(item.a)} to ${at(item.b)}`
}

/** Doors and windows on the edge of a room. */
function openingsAround(points: Pt[], walls: Wall[]) {
  return walls.flatMap((wall) => {
    const reach = wallThickness(wall) / 2 + 40
    return wall.openings.filter((row) => [reach, -reach].some((aside) => insidePolygon(onWall(wall, row.at, aside), points)))
  })
}

/** Things that are probably mistakes, worded so the person can read them too. */
export function planProblems(design: Design, level: string): string[] {
  const marks = marksOf(design)
  const walls = wallsOn(design, level)
  const problems: string[] = []
  for (const wall of walls) {
    for (const p of [wall.a, wall.b]) {
      let gap = Infinity
      let near: Wall | null = null
      for (const other of walls) {
        if (other.id === wall.id) continue
        const away = project(p, other.a, other.b).away
        if (away < gap) {
          gap = away
          near = other
        }
      }
      // Ends that share a face with a wall of another thickness count as joined.
      if (near && gap > 1 && gap < 600 && gap > Math.abs(wallThickness(near) - wallThickness(wall)) / 2 + 1) problems.push(`${marks.get(wall.id)} stops ${n(gap)} mm from the centre line of ${marks.get(near.id)} at ${at(p)}.`)
    }
    for (const other of walls) {
      if (other.id === wall.id) continue
      for (const p of [other.a, other.b]) {
        const hit = project(p, wall.a, wall.b)
        if (hit.away > 1) continue
        const blocked = wall.openings.find((row) => Math.abs(row.at - hit.along) < row.width / 2 + wallThickness(other) / 2 - 1)
        if (blocked) problems.push(`${marks.get(blocked.id)} in ${marks.get(wall.id)} runs into ${marks.get(other.id)}.`)
      }
    }
  }
  for (const room of namedRooms(design, level)) {
    if (room.area < 1_000_000) continue
    if (!openingsAround(room.points, walls).some((row) => row.kind === 'door')) problems.push(`${room.name || `The room at ${at(roomCentre(room))}`} has no door.`)
  }
  return [...new Set(problems)]
}

/** The whole design in words and numbers, sent with every request so the assistant always works from what is on screen. */
export function describeDesign(design: Design, openLevel: string, selection: ReadonlySet<string>): string {
  const marks = marksOf(design)
  const lines = [`Name: ${design.name}. Product: ${design.product}. Stud spacing ${design.studSpacing}.`]
  design.levels.forEach((level, i) => {
    const items = design.items.filter((item) => item.level === level.id)
    const walls = wallsOn(design, level.id)
    const net = wallNet(walls)
    lines.push('', `Level ${i + 1} "${level.name}", ${n(level.height)} floor to floor${level.id === openLevel ? ', open now' : ''}`)
    if (!items.length) lines.push('Nothing drawn.')
    for (const item of items) lines.push(itemText(item, marks, net.external))
    const rooms = namedRooms(design, level.id)
    if (rooms.length) lines.push('Rooms, clear inside sizes:')
    for (const room of rooms) {
      const xs = room.points.map((p) => p[0])
      const ys = room.points.map((p) => p[1])
      const around = openingsAround(room.points, walls).map((row) => marks.get(row.id))
      lines.push(`- ${room.name || 'No name'}: ${n(Math.max(...xs) - Math.min(...xs))} x ${n(Math.max(...ys) - Math.min(...ys))}, ${n(room.area / 1e6)} m2, middle ${at(roomCentre(room))}, walls ${room.walls.map((id) => marks.get(id)).join(' ')}, openings ${around.join(' ') || 'none'}`)
    }
    const problems = planProblems(design, level.id)
    if (problems.length) lines.push('Check:', ...problems.slice(0, 25).map((row) => `- ${row}`))
    for (const row of design.drawings ?? []) {
      if (row.level === level.id) lines.push(`Drawing under it: ${row.name}, page ${row.page}, covering ${at([row.origin[0], row.origin[1] - row.height * row.mmPerPt])} to ${at([row.origin[0] + row.width * row.mmPerPt, row.origin[1]])}`)
    }
  })
  const picked = [...selection].map((id) => marks.get(id)).filter(Boolean)
  if (picked.length) lines.push('', `Selected on screen: ${picked.join(' ')}`)
  return lines.join('\n')
}
