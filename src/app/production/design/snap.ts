import { add, cross, dist, dot, project, sub, unit, wallsOn, type Design, type Pt } from './model'

export type Snap = { point: Pt; hint?: string; guides: Array<[Pt, Pt]> }

type SnapInput = {
  design: Design
  level: string
  /** Last fixed point of the shape being drawn. */
  from?: Pt
  /** Other points already placed in this shape. */
  points?: Pt[]
  /** Snap distance in millimetres at the current zoom. */
  reach: number
  grid: number
  /** Shift: keep to 45 degree steps. */
  straight?: boolean
  /** Elements being dragged should not snap to themselves. */
  ignore?: ReadonlySet<string>
}

const round = (value: number, step: number) => (step > 0 ? Math.round(value / step) * step : value)

export function snap(raw: Pt, { design, level, from, points = [], reach, grid, straight, ignore }: SnapInput): Snap {
  const walls = wallsOn(design, level).filter((wall) => !ignore?.has(wall.id))
  const corners: Pt[] = [...walls.flatMap((wall) => [wall.a, wall.b]), ...points]
  for (const item of design.items) {
    if (item.level !== level || ignore?.has(item.id)) continue
    if (item.kind === 'column') corners.push(item.at)
    if (item.kind === 'beam') corners.push(item.a, item.b)
  }

  // 1. A corner, column or beam end always wins.
  let corner: Pt | null = null
  for (const p of corners) if (dist(p, raw) <= reach && (!corner || dist(p, raw) < dist(corner, raw))) corner = p
  if (corner && !(from && dist(corner, from) < 1)) return { point: corner, hint: points.length > 1 && dist(corner, points[0]) < 1 ? 'Close the shape' : 'Corner', guides: [] }

  // 2. Direction from the last point: locked with Shift, otherwise when nearly square.
  let direction: Pt | null = null
  if (from) {
    const v = sub(raw, from)
    const angle = Math.atan2(v[1], v[0])
    const step = straight ? Math.PI / 4 : Math.PI / 2
    const near = Math.round(angle / step) * step
    if (straight || Math.abs(angle - near) < 0.07) direction = [Math.round(Math.cos(near) * 1e6) / 1e6, Math.round(Math.sin(near) * 1e6) / 1e6]
  }

  // 3. A wall line, crossed along the locked direction when there is one.
  for (const wall of walls) {
    const near = project(raw, wall.a, wall.b)
    if (near.away > reach) continue
    if (from && direction) {
      const along = unit(sub(wall.b, wall.a))
      const turn = cross(direction, along)
      if (Math.abs(turn) > 0.05) {
        const hit = add(from, direction, cross(sub(wall.a, from), along) / turn)
        if (dist(hit, near.point) < reach * 3 && project(hit, wall.a, wall.b).away < 1) return { point: hit, hint: 'On wall', guides: [[from, hit]] }
      }
      continue
    }
    const length = dist(wall.a, wall.b)
    if (Math.abs(near.along - length / 2) < reach) return { point: [(wall.a[0] + wall.b[0]) / 2, (wall.a[1] + wall.b[1]) / 2], hint: 'Middle of wall', guides: [] }
    return { point: add(wall.a, unit(sub(wall.b, wall.a)), Math.min(length, round(near.along, grid))), hint: 'On wall', guides: [] }
  }

  // 4. In line with another corner.
  const lineX = corners.filter((p) => Math.abs(p[0] - raw[0]) <= reach).sort((p, q) => Math.abs(p[0] - raw[0]) - Math.abs(q[0] - raw[0]))[0]
  const lineY = corners.filter((p) => Math.abs(p[1] - raw[1]) <= reach).sort((p, q) => Math.abs(p[1] - raw[1]) - Math.abs(q[1] - raw[1]))[0]

  if (from && direction) {
    const length = Math.max(0, dot(sub(raw, from), direction))
    let point = add(from, direction, round(length, grid))
    const guides: Array<[Pt, Pt]> = []
    let hint: string | undefined
    if (lineX && Math.abs(direction[0]) > 0.5 && Math.abs(lineX[0] - from[0]) > 1) {
      point = add(from, direction, (lineX[0] - from[0]) / direction[0])
      guides.push([lineX, point])
      hint = 'In line'
    } else if (lineY && Math.abs(direction[1]) > 0.5 && Math.abs(lineY[1] - from[1]) > 1) {
      point = add(from, direction, (lineY[1] - from[1]) / direction[1])
      guides.push([lineY, point])
      hint = 'In line'
    }
    guides.push([from, point])
    return { point, hint, guides }
  }

  const point: Pt = [lineX ? lineX[0] : round(raw[0], grid), lineY ? lineY[1] : round(raw[1], grid)]
  const guides: Array<[Pt, Pt]> = []
  if (lineX) guides.push([lineX, point])
  if (lineY) guides.push([lineY, point])
  return { point, hint: guides.length ? 'In line' : undefined, guides }
}
