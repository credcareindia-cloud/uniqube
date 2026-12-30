import { add, cross, dist, dot, insidePolygon, left, polygonArea, project, sub, unit, wallLength, wallsOn, wallThickness, type Design, type Pt, type Wall } from './model'

/** A closed space between walls. `points` is its clear outline, face to face; `walls` are the walls around it. */
export type Room = { points: Pt[]; walls: string[]; area: number }
export type WallNet = {
  rooms: Room[]
  /** Outer faces of each closed building, one outline per building. */
  outlines: Pt[][]
  external: Set<string>
}

type Edge = { from: number; to: number; wall: string; half: number }

const NEAR = 2

/** Splits walls where they meet, then walks round every loop. Loose wall ends do not break the loops. */
export function wallNet(walls: Wall[]): WallNet {
  const solid = walls.filter((wall) => wallLength(wall) > 20)
  const nodes: Pt[] = []
  const nodeAt = (p: Pt) => {
    const known = nodes.findIndex((q) => dist(p, q) < NEAR)
    if (known >= 0) return known
    nodes.push(p)
    return nodes.length - 1
  }

  let edges: Edge[] = []
  for (const wall of solid) {
    const length = wallLength(wall)
    const cuts = [0, length]
    for (const other of solid) {
      if (other === wall) continue
      for (const p of [other.a, other.b]) {
        const near = project(p, wall.a, wall.b)
        if (near.away < NEAR) cuts.push(near.along)
      }
      const hit = crossing(wall, other)
      if (hit !== null) cuts.push(hit)
    }
    cuts.sort((x, y) => x - y)
    const d = unit(sub(wall.b, wall.a))
    let from = nodeAt(wall.a)
    for (const cut of cuts.slice(1)) {
      const to = cut === length ? nodeAt(wall.b) : nodeAt(add(wall.a, d, cut))
      if (to !== from) edges.push({ from, to, wall: wall.id, half: wallThickness(wall) / 2 })
      from = to
    }
  }

  // Walls of different thickness that run on from each other share a face, not a centre line. Join such ends.
  const degree = new Map<number, number>()
  for (const edge of edges) for (const node of [edge.from, edge.to]) degree.set(node, (degree.get(node) ?? 0) + 1)
  const loose = [...degree].filter(([, count]) => count === 1).map(([node]) => node)
  for (const node of loose) {
    const mine = edges.find((edge) => edge.from === node || edge.to === node)!
    let best = -1
    for (const other of loose) {
      if (other === node || dist(nodes[node], nodes[other]) >= (best < 0 ? mine.half + 30 : dist(nodes[node], nodes[best]))) continue
      if (edges.some((edge) => (edge.from === node && edge.to === other) || (edge.to === node && edge.from === other))) continue
      best = other
    }
    if (best >= 0) edges = edges.map((edge) => ({ ...edge, from: edge.from === node ? best : edge.from, to: edge.to === node ? best : edge.to }))
  }

  // Walls that lead nowhere cannot bound a room.
  for (;;) {
    const count = new Map<number, number>()
    for (const edge of edges) for (const node of [edge.from, edge.to]) count.set(node, (count.get(node) ?? 0) + 1)
    const kept = edges.filter((edge) => edge.from !== edge.to && count.get(edge.from)! > 1 && count.get(edge.to)! > 1)
    if (kept.length === edges.length) break
    edges = kept
  }

  // Each edge is walked once in each direction with the space it bounds on its left.
  const halves = edges.flatMap((edge) => [edge, { ...edge, from: edge.to, to: edge.from }])
  const leaving = new Map<number, number[]>()
  halves.forEach((half, i) => leaving.set(half.from, [...(leaving.get(half.from) ?? []), i]))
  const angle = (half: Edge) => Math.atan2(nodes[half.to][1] - nodes[half.from][1], nodes[half.to][0] - nodes[half.from][0])
  for (const list of leaving.values()) list.sort((x, y) => angle(halves[x]) - angle(halves[y]))
  const next = (i: number) => {
    const list = leaving.get(halves[i].to)!
    return list[(list.indexOf(i ^ 1) - 1 + list.length) % list.length]
  }

  const rooms: Room[] = []
  const outlines: Pt[][] = []
  const external = new Set<string>()
  const walked = new Set<number>()
  for (let start = 0; start < halves.length; start++) {
    if (walked.has(start)) continue
    const loop: Edge[] = []
    for (let i = start; !walked.has(i); i = next(i)) {
      walked.add(i)
      loop.push(halves[i])
    }
    const centre = loop.map((half) => nodes[half.from])
    const signed = centre.reduce((sum, p, i) => sum + cross(p, centre[(i + 1) % centre.length]), 0) / 2
    if (Math.abs(signed) < 10_000) continue
    const faces = offsetLoop(loop, nodes)
    if (signed < 0) {
      outlines.push(faces.reverse())
      for (const half of loop) external.add(half.wall)
    } else {
      const area = polygonArea(faces)
      if (area > 50_000) rooms.push({ points: faces, walls: [...new Set(loop.map((half) => half.wall))], area })
    }
  }
  outlines.sort((x, y) => polygonArea(y) - polygonArea(x))
  return { rooms, outlines, external }
}

function crossing(wall: Wall, other: Wall): number | null {
  const d = unit(sub(wall.b, wall.a))
  const e = unit(sub(other.b, other.a))
  const turn = cross(d, e)
  if (Math.abs(turn) < 0.05) return null
  const gap = sub(other.a, wall.a)
  const along = cross(gap, e) / turn
  const across = cross(gap, d) / turn
  return along > NEAR && along < wallLength(wall) - NEAR && across > NEAR && across < wallLength(other) - NEAR ? along : null
}

/** The loop moved to the wall faces on its left. */
function offsetLoop(loop: Edge[], nodes: Pt[]): Pt[] {
  const sides = loop
    .map((half) => {
      const d = unit(sub(nodes[half.to], nodes[half.from]))
      return { d, from: add(nodes[half.from], left(d), half.half), to: add(nodes[half.to], left(d), half.half) }
    })
  const out: Pt[] = []
  sides.forEach((side, i) => {
    const before = sides[(i - 1 + sides.length) % sides.length]
    const turn = cross(before.d, side.d)
    if (Math.abs(turn) < 0.02) {
      // Straight on: only a step in thickness leaves a corner.
      if (dist(before.to, side.from) > 1) out.push(before.to, side.from)
      return
    }
    out.push(add(before.from, before.d, cross(sub(side.from, before.from), side.d) / turn))
  })
  return out.map(([x, y]): Pt => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])
}

/** The rooms of a level with the names written in them. */
export function namedRooms(design: Design, level: string): Array<Room & { name: string }> {
  const { rooms } = wallNet(wallsOn(design, level))
  const labels = (design.labels ?? []).filter((row) => row.level === level)
  return rooms.map((room) => ({ ...room, name: labels.filter((row) => insidePolygon(row.at, room.points)).map((row) => row.name).join(', ') }))
}

/** A point well inside a room, for its name. */
export function roomCentre(room: Pick<Room, 'points'>): Pt {
  const { points } = room
  let twice = 0
  let x = 0
  let y = 0
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    const c = cross(p, q)
    twice += c
    x += (p[0] + q[0]) * c
    y += (p[1] + q[1]) * c
  })
  const centre: Pt = [x / (3 * twice), y / (3 * twice)]
  if (insidePolygon(centre, points)) return centre
  // An L or U shape can have its centre outside: take the middle of the widest clear stretch across it.
  let best: Pt = points[0]
  let width = 0
  const ys = points.map((p) => p[1])
  for (let k = 1; k < 8; k++) {
    const at = Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * k) / 8
    const hits = points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length]
      return p[1] > at !== q[1] > at ? [p[0] + ((at - p[1]) / (q[1] - p[1])) * (q[0] - p[0])] : []
    }).sort((m, n) => m - n)
    for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > width) {
      width = hits[i + 1] - hits[i]
      best = [(hits[i] + hits[i + 1]) / 2, at]
    }
  }
  return best
}

export const along = (p: Pt, from: Pt, d: Pt) => dot(sub(p, from), d)
