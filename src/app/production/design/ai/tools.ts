import { quantities } from '../framing'
import {
  add, addLevelAbove, cross, dist, dot, duplicateIds, fitOpening, insidePolygon, KIND_NAME, marksOf, moveCorners, moveIds, newId, onWall, OPENING_GAP, patchItem, patchOpening, polygonArea, project,
  removeIds, removeLevel, same, setLevelHeight, sub, unit, wallLength, wallsOn, wallThickness,
  type Design, type Item, type Label, type Level, type Opening, type Pt, type Wall, type WallType,
} from '../model'
import { wallNet } from '../rooms'

/**
 * Carries out what UniQube AI asks for. Each tool takes a design and returns a new one with a short
 * report of what happened, including what did not work, so the assistant can put it right.
 */
export type ToolResult = { design: Design; report: string; selection?: string[]; level?: string }

type Num = number | undefined
type OpeningInput = { kind: Opening['kind']; at?: Num; width?: Num; height?: Num; sill?: Num; hinge?: Opening['hinge']; side?: Opening['side'] }
type WallInput = { x1: number; y1: number; x2: number; y2: number; type?: WallType['id']; thickness?: Num; height?: Num; openings?: OpeningInput[] }
type Change = {
  mark: string; type?: WallType['id']; thickness?: Num; height?: Num; length?: Num; x1?: Num; y1?: Num; x2?: Num; y2?: Num; at?: Num; width?: Num; sill?: Num
  hinge?: Opening['hinge']; side?: Opening['side']; kind?: Opening['kind']; points?: Array<{ x: number; y: number }>; shape?: 'gable' | 'mono' | 'flat'; pitch?: Num; ridge?: 'x' | 'y'
  base?: Num; depth?: Num; top?: Num; material?: 'Steel' | 'Concrete'
}
export type ToolInputs = {
  add_walls: { level?: string; walls: WallInput[] }
  add_rooms: { level?: string; rooms: Array<{ name?: string; x: number; y: number; width: number; depth: number; measure?: 'centre' | 'inside'; type?: WallType['id']; floor?: boolean }> }
  add_openings: { openings: Array<OpeningInput & { wall: string }> }
  add_floors: { level?: string; thickness?: Num; points?: Array<{ x: number; y: number }> }
  add_roof: { level?: string; shape: 'gable' | 'mono' | 'flat'; pitch?: Num; ridge?: 'x' | 'y'; overhang?: Num; thickness?: Num; x1?: Num; y1?: Num; x2?: Num; y2?: Num }
  add_members: {
    level?: string
    columns?: Array<{ x: number; y: number; width?: Num; depth?: Num; height?: Num; material?: 'Steel' | 'Concrete' }>
    beams?: Array<{ x1: number; y1: number; x2: number; y2: number; width?: Num; depth?: Num; top?: Num; material?: 'Steel' | 'Concrete' }>
  }
  change_elements: { changes: Change[] }
  move_elements: { marks: string[]; dx: number; dy: number }
  copy_elements: { marks: string[]; dx: number; dy: number; toLevel?: string }
  delete_elements: { marks: string[] }
  edit_level: { action: 'add' | 'change' | 'delete'; level?: string; name?: string; height?: Num; copy?: boolean }
  name_rooms: { level?: string; rooms: Array<{ x: number; y: number; name: string }> }
  set_design: { name?: string; studSpacing?: number }
  get_quantities: Record<string, never>
  show: { marks?: string[]; level?: string }
}
export type ToolName = keyof ToolInputs

const tidy = (value: number) => Math.round(value * 10) / 10
const pt = (x: number, y: number): Pt => [tidy(x), tidy(y)]
const n = (value: number) => String(tidy(value))
/** Only the fields that were given, so leaving one out never clears what is there. */
const given = <T extends object>(row: T): Partial<T> => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== null)) as Partial<T>

export const DOOR = { width: 900, height: 2100, sill: 0 }
export const WINDOW = { width: 1200, height: 1200, sill: 900 }

/** Bring a wall end onto the centre line it was meant to meet, moving it only along its own direction. */
function meet(wall: { a: Pt; b: Pt }, end: 'a' | 'b', others: Wall[]): Pt {
  const p = wall[end]
  const corner = others.flatMap((row) => [row.a, row.b]).find((q) => dist(p, q) <= 5)
  if (corner) return corner
  const d = unit(sub(wall.b, wall.a))
  let best: Pt = p
  let reach = 130
  for (const other of others) {
    const e = unit(sub(other.b, other.a))
    const turn = cross(d, e)
    if (Math.abs(turn) < 0.2) continue
    const slide = cross(sub(other.a, p), e) / turn
    const q = add(p, d, slide)
    if (Math.abs(slide) >= reach || project(q, other.a, other.b).away > 5) continue
    reach = Math.abs(slide)
    best = pt(q[0], q[1])
  }
  return best
}

/** Put a wall in, leaving out any length where a wall already stands. Openings go into whichever wall is there. */
function layWall(design: Design, wall: Wall): { design: Design; ids: string[]; shared: string[] } {
  const length = wallLength(wall)
  const d = unit(sub(wall.b, wall.a))
  const standing = wallsOn(design, wall.level).filter((other) => Math.abs(cross(d, sub(other.a, wall.a))) < 5 && Math.abs(cross(d, sub(other.b, wall.a))) < 5)
  const covered = standing
    .map((other) => ({ id: other.id, span: [dot(sub(other.a, wall.a), d), dot(sub(other.b, wall.a), d)].sort((x, y) => x - y) }))
    .filter(({ span }) => span[1] > 5 && span[0] < length - 5)
    .sort((x, y) => x.span[0] - y.span[0])
  const pieces: Wall[] = []
  let from = 0
  for (const span of [...covered.map((row) => row.span), [length, length]]) {
    if (span[0] - from > 50) pieces.push({ ...wall, id: newId(), a: from === 0 ? wall.a : add(wall.a, d, from), b: span[0] === length ? wall.b : add(wall.a, d, span[0]), openings: [] })
    from = Math.max(from, span[1])
  }
  return { design: { ...design, items: [...design.items, ...pieces] }, ids: pieces.map((row) => row.id), shared: covered.map((row) => row.id) }
}

/** Put one opening in a wall. The message says when it moved, shrank or did not fit. */
function placeOpening(design: Design, wallId: string, input: OpeningInput): { design: Design; id?: string; problem?: string } {
  const wall = design.items.find((item): item is Wall => item.kind === 'wall' && item.id === wallId)
  if (!wall) return { design, problem: 'the wall is not there' }
  const wanted = { ...(input.kind === 'door' ? DOOR : WINDOW), at: wallLength(wall) / 2, ...given(input) } as Omit<Opening, 'id'>
  if ('wall' in wanted) delete (wanted as { wall?: string }).wall
  const opening = fitOpening(wall, wanted)
  if (!opening) return { design, problem: `a ${input.kind} ${n(wanted.width)} wide and ${n(wanted.height)} high does not fit in a wall ${n(wallLength(wall))} long and ${n(wall.height)} high with ${wall.openings.length} openings` }
  const notes = [
    Math.abs(opening.at - wanted.at) > 5 && `moved from ${n(wanted.at)} to ${n(opening.at)} to fit`,
    Math.abs(opening.height - wanted.height) > 1 && `height cut to ${n(opening.height)}`,
    opening.kind === 'window' && Math.abs(opening.sill - wanted.sill) > 1 && `sill lowered to ${n(opening.sill)}`,
  ].filter(Boolean)
  return { design: { ...design, items: design.items.map((item) => (item.id === wall.id ? { ...wall, openings: [...wall.openings, opening] } : item)) }, id: opening.id, problem: notes.length ? notes.join(', ') : undefined }
}

/** Walls whose type was not said become outside or inside walls by where they stand. */
function settleTypes(design: Design, level: string, ids: string[]): Design {
  if (!ids.length) return design
  const net = wallNet(wallsOn(design, level))
  if (!net.outlines.length) return design
  const mine = new Set(ids)
  return { ...design, items: design.items.map((item) => (item.kind === 'wall' && mine.has(item.id) ? { ...item, type: net.external.has(item.id) ? 'lgs-ext' : 'lgs-int' } : item)) }
}

function boundsOf(points: Pt[]) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

/** `marks` are the marks the assistant was looking at when it asked. */
export type ToolContext = { level: string; marks: ReadonlyMap<string, string> }

export function applyTool<K extends ToolName>(design: Design, name: K, raw: ToolInputs[K], context: ToolContext): ToolResult {
  const problems: string[] = []
  const alive = new Set(design.items.flatMap((item) => (item.kind === 'wall' ? [item.id, ...item.openings.map((row) => row.id)] : [item.id])))
  const byMark = (marks: ReadonlyMap<string, string>, mark: string) => {
    for (const [id, value] of marks) if (value === mark && alive.has(id)) return id
    return undefined
  }
  const current = marksOf(design)
  const find = (mark: string): string | null => {
    const clean = String(mark).trim().toUpperCase()
    const seen = [...context.marks.values()].includes(clean)
    // A mark that was seen and is gone now was deleted: never let it point at another element.
    const id = byMark(context.marks, clean) ?? (seen ? undefined : byMark(current, clean))
    if (!id) problems.push(`${mark} is not in the design.`)
    return id ?? null
  }
  const findAll = (marks: string[]) => new Set(marks.map(find).filter((id): id is string => id !== null))
  const levelOf = (wanted?: string): Level => {
    const open = design.levels.find((row) => row.id === context.level) ?? design.levels[0]
    if (!wanted) return open
    const key = wanted.trim().toLowerCase()
    const found = design.levels.find((row) => row.name.toLowerCase() === key) ?? design.levels[Number(key.match(/^level (\d+)$/)?.[1] ?? 0) - 1]
    if (!found) throw new Error(`There is no level called ${wanted}. Levels: ${design.levels.map((row) => row.name).join(', ')}.`)
    return found
  }
  const finish = (next: Design, done: string, extra: Omit<ToolResult, 'design' | 'report'> = {}): ToolResult => ({ design: next, report: [done, ...(problems.length ? ['Problems:', ...problems.map((row) => `- ${row}`)] : [])].filter(Boolean).join('\n'), ...extra })
  const listed = (next: Design, ids: Iterable<string>) => {
    const marks = marksOf(next)
    return [...ids].map((id) => marks.get(id)).filter(Boolean).join(' ') || 'nothing'
  }

  switch (name) {
    case 'add_walls': {
      const input = raw as ToolInputs['add_walls']
      const level = levelOf(input.level)
      let next = design
      const made: string[] = []
      const untyped: string[] = []
      const openings: string[] = []
      const drafts = input.walls.map((row): Wall => ({ kind: 'wall', id: newId(), level: level.id, type: row.type ?? 'lgs-ext', ...(row.thickness ? { thickness: row.thickness } : {}), a: pt(row.x1, row.y1), b: pt(row.x2, row.y2), height: row.height ?? level.height, openings: [] }))
      const around = [...wallsOn(design, level.id), ...drafts]
      drafts.forEach((draft, i) => {
        const others = around.filter((row) => row !== draft)
        const wall = { ...draft, a: meet(draft, 'a', others), b: meet(draft, 'b', others) }
        const shift = dot(sub(draft.a, wall.a), unit(sub(draft.b, draft.a)))
        if (wallLength(wall) < 50) {
          problems.push(`Wall ${i + 1} in your list has no length.`)
          return
        }
        const laid = layWall(next, wall)
        next = laid.design
        made.push(...laid.ids)
        if (!input.walls[i].type) untyped.push(...laid.ids)
        if (!laid.ids.length) problems.push(`Wall ${i + 1} in your list was not added: a wall already stands there (${listed(next, laid.shared)}).`)
        for (const opening of input.walls[i].openings ?? []) {
          const spot = onWall(wall, (opening.at ?? wallLength(wall) / 2) + shift)
          const host = [...laid.ids, ...laid.shared].map((id) => next.items.find((item) => item.id === id) as Wall).find((row) => project(spot, row.a, row.b).away < 6)
          if (!host) {
            problems.push(`A ${opening.kind} in wall ${i + 1} of your list lies outside that wall.`)
            continue
          }
          const turned = dot(sub(host.b, host.a), sub(wall.b, wall.a)) < 0
          const hinge = opening.hinge ?? 'a'
          const side = opening.side ?? 'left'
          const placed = placeOpening(next, host.id, { ...opening, at: project(spot, host.a, host.b).along, ...(opening.kind === 'door' && turned ? { hinge: hinge === 'a' ? 'b' : 'a', side: side === 'left' ? 'right' : 'left' } : {}) })
          next = placed.design
          if (placed.id) openings.push(placed.id)
          if (placed.problem) problems.push(`${opening.kind} in wall ${i + 1} of your list: ${placed.problem}.`)
        }
      })
      next = settleTypes(next, level.id, untyped)
      return finish(next, `Added walls ${listed(next, made)}${openings.length ? ` with ${listed(next, openings)}` : ''} on ${level.name}.`)
    }

    case 'add_rooms': {
      const input = raw as ToolInputs['add_rooms']
      const level = levelOf(input.level)
      let next = design
      const made: string[] = []
      const untyped: string[] = []
      const labels: Label[] = []
      for (const room of input.rooms) {
        const inside = room.measure === 'inside'
        const type = room.type ?? 'lgs-ext'
        const half = inside ? wallThickness({ type }) / 2 : 0
        const x0 = room.x - half
        const y0 = room.y - half
        const x1 = room.x + room.width + half
        const y1 = room.y + room.depth + half
        const corners = [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
        corners.forEach((a, i) => {
          const laid = layWall(next, { kind: 'wall', id: '', level: level.id, type, a, b: corners[(i + 1) % 4], height: level.height, openings: [] })
          next = laid.design
          made.push(...laid.ids)
          if (!room.type && !inside) untyped.push(...laid.ids)
        })
        if (room.floor) {
          const out = wallThickness({ type }) / 2
          next = { ...next, items: [{ kind: 'slab', id: newId(), level: level.id, thickness: 200, points: [pt(x0 - out, y0 - out), pt(x1 + out, y0 - out), pt(x1 + out, y1 + out), pt(x0 - out, y1 + out)] }, ...next.items] }
        }
        if (room.name) labels.push({ id: newId(), level: level.id, at: pt((x0 + x1) / 2, (y0 + y1) / 2), name: room.name })
      }
      next = settleTypes({ ...next, labels: [...(next.labels ?? []), ...labels] }, level.id, untyped)
      return finish(next, `Added ${input.rooms.length} rooms on ${level.name} with walls ${listed(next, made)}. They have no doors or windows yet.`)
    }

    case 'add_openings': {
      const input = raw as ToolInputs['add_openings']
      let next = design
      const made: string[] = []
      for (const row of input.openings) {
        const id = find(row.wall)
        if (!id) continue
        const placed = placeOpening(next, id, row)
        next = placed.design
        if (placed.id) made.push(placed.id)
        if (placed.problem) problems.push(`${row.kind} in ${row.wall}: ${placed.problem}.`)
      }
      return finish(next, `Added ${listed(next, made)}.`)
    }

    case 'add_floors': {
      const input = raw as ToolInputs['add_floors']
      const level = levelOf(input.level)
      const outlines = input.points ? [input.points.map((p) => pt(p.x, p.y))] : wallNet(wallsOn(design, level.id)).outlines
      if (!outlines.length) return finish(design, `No floor added: the walls on ${level.name} do not close into a building. Close them or give the corner points.`)
      const slabs: Item[] = []
      for (const points of outlines) {
        const area = polygonArea(points)
        const standing = design.items.find((item) => item.kind === 'slab' && item.level === level.id && Math.abs(polygonArea(item.points) - area) < area * 0.02 && insidePolygon(points[0].map((v, i) => v + (points[2][i] - v) * 0.01) as Pt, item.points))
        if (standing) problems.push(`${current.get(standing.id)} already covers this area, so no second floor was added there.`)
        else slabs.push({ kind: 'slab', id: newId(), level: level.id, points, thickness: input.thickness ?? 200 })
      }
      const next = slabs.length ? { ...design, items: [...slabs, ...design.items] } : design
      return finish(next, `Added floors: ${listed(next, slabs.map((row) => row.id))}.`)
    }

    case 'add_roof': {
      const input = raw as ToolInputs['add_roof']
      const level = levelOf(input.level)
      const walls = wallsOn(design, level.id)
      const corners = [input.x1, input.y1, input.x2, input.y2]
      const outline = wallNet(walls).outlines.flat()
      if (corners.some((value) => value === undefined) && !walls.length) return finish(design, `No roof added: there are no walls on ${level.name}. Give the corners.`)
      const box = corners.every((value) => value !== undefined)
        ? boundsOf([[input.x1!, input.y1!], [input.x2!, input.y2!]])
        : boundsOf(outline.length ? outline : walls.flatMap((wall) => [wall.a, wall.b]))
      const over = input.overhang ?? 400
      const a = pt(box.x0 - over, box.y0 - over)
      const b = pt(box.x1 + over, box.y1 + over)
      const roof: Item = { kind: 'roof', id: newId(), level: level.id, a, b, shape: input.shape, pitch: input.pitch ?? 12, ridge: input.ridge ?? (b[0] - a[0] >= b[1] - a[1] ? 'x' : 'y'), thickness: input.thickness ?? 200, base: level.height }
      if (design.items.some((item) => item.kind === 'roof' && item.level === level.id && Math.min(item.b[0], b[0]) - Math.max(item.a[0], a[0]) > 1000 && Math.min(item.b[1], b[1]) - Math.max(item.a[1], a[1]) > 1000)) problems.push('It overlaps another roof on this level.')
      if (level.id !== design.levels[design.levels.length - 1].id) problems.push(`${level.name} is not the top level.`)
      const next = { ...design, items: [...design.items, roof] }
      return finish(next, `Added roof ${listed(next, [roof.id])}.`)
    }

    case 'add_members': {
      const input = raw as ToolInputs['add_members']
      const level = levelOf(input.level)
      const items: Item[] = [
        ...(input.columns ?? []).map((row): Item => ({ kind: 'column', id: newId(), level: level.id, at: pt(row.x, row.y), width: row.width ?? 200, depth: row.depth ?? 200, height: row.height ?? level.height, material: row.material ?? 'Steel' })),
        ...(input.beams ?? []).map((row): Item => ({ kind: 'beam', id: newId(), level: level.id, a: pt(row.x1, row.y1), b: pt(row.x2, row.y2), width: row.width ?? 200, depth: row.depth ?? 300, top: row.top ?? level.height, material: row.material ?? 'Steel' })),
      ].filter((item) => item.kind !== 'beam' || dist(item.a, item.b) > 50)
      const next = items.length ? { ...design, items: [...design.items, ...items] } : design
      return finish(next, `Added ${listed(next, items.map((row) => row.id))}.`)
    }

    case 'change_elements': {
      const input = raw as ToolInputs['change_elements']
      let next = design
      const changed: string[] = []
      for (const row of input.changes) {
        const id = find(row.mark)
        if (!id) continue
        const result = changeOne(next, id, row)
        if (result.problem) problems.push(`${row.mark}: ${result.problem}`)
        if (result.design !== next) changed.push(id)
        next = result.design
      }
      return finish(next, `Changed ${listed(next, changed)}.`)
    }

    case 'move_elements': {
      const input = raw as ToolInputs['move_elements']
      const ids = findAll(input.marks)
      if (!ids.size) return finish(design, 'Nothing moved.')
      const by: Pt = [input.dx, input.dy]
      let next = moveIds(design, ids, by)
      for (const item of design.items) {
        if (item.kind !== 'wall') continue
        const along = dot(by, unit(sub(item.b, item.a)))
        for (const row of item.openings) {
          if (!ids.has(row.id) || ids.has(item.id)) continue
          const before = next
          next = patchOpening(next, row.id, { at: row.at + along })
          if (before === next || Math.abs(along) < 1) problems.push(`${current.get(row.id)} sits in ${current.get(item.id)} and can only move along it.`)
        }
      }
      problems.push(...lostOpenings(design, next, current))
      return finish(next, `Moved ${listed(next, ids)} by ${n(input.dx)}, ${n(input.dy)}.`)
    }

    case 'copy_elements': {
      const input = raw as ToolInputs['copy_elements']
      const ids = findAll(input.marks)
      const by: Pt = [input.dx, input.dy]
      const target = input.toLevel ? levelOf(input.toLevel) : null
      const copied = duplicateIds(design, ids, by, target?.id)
      let next = copied.design
      const made = [...copied.ids]
      for (const item of design.items) {
        if (item.kind !== 'wall' || ids.has(item.id)) continue
        for (const row of item.openings) {
          if (!ids.has(row.id)) continue
          const { id: _old, ...rest } = row
          const placed = placeOpening(next, item.id, { ...rest, at: row.at + dot(by, unit(sub(item.b, item.a))) })
          next = placed.design
          if (placed.id) made.push(placed.id)
          if (placed.problem) problems.push(`Copy of ${current.get(row.id)}: ${placed.problem}.`)
        }
      }
      return finish(next, `Copied to ${listed(next, made)}.`)
    }

    case 'delete_elements': {
      const ids = findAll((raw as ToolInputs['delete_elements']).marks)
      const next = ids.size ? removeIds(design, ids) : design
      return finish(next, `Deleted ${[...ids].map((id) => current.get(id)).join(' ') || 'nothing'}. Marks after them have moved up.`)
    }

    case 'edit_level': {
      const input = raw as ToolInputs['edit_level']
      const level = levelOf(input.level)
      if (input.action === 'add') {
        const top = input.level ? level : design.levels[design.levels.length - 1]
        const added = addLevelAbove(design, top.id, Boolean(input.copy), given({ name: input.name, height: input.height }))
        const roofs = design.items.filter((item) => item.kind === 'roof' && item.level === top.id)
        problems.push(...changedOpenings(design, added.design, current))
        const outside = input.copy ? wallNet(wallsOn(added.design, added.id)).external : new Set<string>()
        const marks = marksOf(added.design)
        const hanging = added.design.items.flatMap((item) => (item.kind === 'wall' && outside.has(item.id) ? item.openings.filter((row) => row.kind === 'door').map((row) => marks.get(row.id)) : []))
        if (hanging.length) problems.push(`Outside doors ${hanging.join(' ')} were copied up and open to nothing. Make them windows, unless there is a balcony.`)
        if (roofs.length) problems.push(`Roof ${roofs.map((row) => current.get(row.id)).join(' ')} is still on ${top.name}, under the new level.`)
        return finish(added.design, `Added ${added.design.levels.find((row) => row.id === added.id)?.name} above ${top.name}${input.copy ? ` with ${added.design.items.filter((item) => item.level === added.id).length} copied elements` : ''}. It is open now.`, { level: added.id })
      }
      if (input.action === 'delete') {
        if (design.levels.length < 2) return finish(design, 'The only level cannot be deleted. Delete its elements instead.')
        const at = design.levels.indexOf(level)
        return finish(removeLevel(design, level.id), `Deleted ${level.name} and everything on it.`, { level: context.level === level.id ? design.levels[at === 0 ? 1 : at - 1].id : undefined })
      }
      let next = input.height ? setLevelHeight(design, level.id, input.height) : design
      problems.push(...changedOpenings(design, next, current))
      if (input.name) next = { ...next, levels: next.levels.map((row) => (row.id === level.id ? { ...row, name: input.name! } : row)) }
      return finish(next, `Changed ${level.name}. Walls and roofs that reached the top of the storey still do.`)
    }

    case 'name_rooms': {
      const input = raw as ToolInputs['name_rooms']
      const level = levelOf(input.level)
      const { rooms } = wallNet(wallsOn(design, level.id))
      let labels = design.labels ?? []
      for (const row of input.rooms) {
        const at = pt(row.x, row.y)
        const room = rooms.find((entry) => insidePolygon(at, entry.points))
        if (!room) {
          problems.push(`${row.name}: the point is not inside a closed room.`)
          continue
        }
        labels = [...labels.filter((label) => label.level !== level.id || !insidePolygon(label.at, room.points)), { id: newId(), level: level.id, at, name: row.name }]
      }
      return finish({ ...design, labels }, 'Room names written.')
    }

    case 'set_design': {
      const input = raw as ToolInputs['set_design']
      return finish({ ...design, ...given({ name: input.name?.trim().slice(0, 120) || undefined, studSpacing: input.studSpacing }) }, 'Design settings changed.')
    }

    case 'get_quantities':
      return finish(design, quantities(design).map((group) => `${group.title}\n${group.rows.map((row) => `- ${row.label}: ${row.value}${row.note ? ` (${row.note})` : ''}`).join('\n')}`).join('\n') || 'Nothing is drawn yet.')

    case 'show': {
      const input = raw as ToolInputs['show']
      const ids = [...findAll(input.marks ?? [])]
      const host = design.items.find((item) => ids.includes(item.id) || (item.kind === 'wall' && item.openings.some((row) => ids.includes(row.id))))
      const level = host?.level ?? (input.level ? levelOf(input.level).id : undefined)
      return finish(design, 'Shown.', { selection: ids, level })
    }
  }
  throw new Error(`There is no tool called ${String(name)}.`)
}

/** Openings that a wall change squeezed out. */
function lostOpenings(before: Design, after: Design, marks: ReadonlyMap<string, string>): string[] {
  const kept = new Set(after.items.flatMap((item) => (item.kind === 'wall' ? item.openings.map((row) => row.id) : [])))
  return before.items.flatMap((item) => (item.kind === 'wall' ? item.openings.filter((row) => !kept.has(row.id)).map((row) => `${marks.get(row.id)} no longer fits in ${marks.get(item.id)} and was removed.`) : []))
}

/** Openings lost or cut lower because their wall got lower. */
function changedOpenings(before: Design, after: Design, marks: ReadonlyMap<string, string>): string[] {
  const now = new Map(after.items.flatMap((item): Array<[string, Opening]> => (item.kind === 'wall' ? item.openings.map((row): [string, Opening] => [row.id, row]) : [])))
  const cut = before.items.flatMap((item) => (item.kind === 'wall' ? item.openings : [])).filter((row) => now.has(row.id) && now.get(row.id)!.height < row.height - 1)
  return [...lostOpenings(before, after, marks), ...cut.map((row) => `${marks.get(row.id)} was cut to ${n(now.get(row.id)!.height)} high to fit its lower wall.`)]
}

const FIELDS: Record<Item['kind'] | Opening['kind'], ReadonlyArray<keyof Change>> = {
  wall: ['type', 'thickness', 'height', 'length', 'x1', 'y1', 'x2', 'y2'],
  door: ['at', 'width', 'height', 'hinge', 'side', 'kind', 'sill'],
  window: ['at', 'width', 'height', 'sill', 'kind', 'hinge', 'side'],
  slab: ['thickness', 'points'],
  roof: ['shape', 'pitch', 'ridge', 'base', 'thickness', 'x1', 'y1', 'x2', 'y2'],
  column: ['x1', 'y1', 'width', 'depth', 'height', 'material'],
  beam: ['x1', 'y1', 'x2', 'y2', 'width', 'depth', 'top', 'material'],
}

function changeOne(design: Design, id: string, change: Change): { design: Design; problem?: string } {
  const { mark: _mark, ...rest } = change
  const fields = given(rest)
  const wall = design.items.find((item): item is Wall => item.kind === 'wall' && item.openings.some((row) => row.id === id))
  const item = design.items.find((row) => row.id === id)
  const kind = wall ? wall.openings.find((row) => row.id === id)!.kind : item!.kind
  const unknown = Object.keys(fields).filter((key) => !FIELDS[kind].includes(key as keyof Change))
  const notes = unknown.length ? [`a ${KIND_NAME[kind].toLowerCase()} has no ${unknown.join(', ')}.`] : []
  const done = (next: Design): { design: Design; problem?: string } => ({ design: next, problem: notes.join(' ') || undefined })

  if (wall) {
    const old = wall.openings.find((row) => row.id === id)!
    const wanted = { ...old, ...given({ at: change.at, width: change.width, height: change.height, sill: change.sill, hinge: change.hinge, side: change.side, kind: change.kind }) }
    if (change.kind && change.kind !== old.kind) Object.assign(wanted, change.kind === 'door' ? { sill: 0, height: change.height ?? DOOR.height } : { sill: change.sill ?? WINDOW.sill, height: change.height ?? WINDOW.height })
    const fitted = fitOpening(wall, wanted)
    if (!fitted) return { design, problem: `does not fit: the wall is ${n(wallLength(wall))} long and ${n(wall.height)} high, and needs ${OPENING_GAP} mm beside each opening.` }
    if (Math.abs(fitted.at - wanted.at) > 5) notes.push(`moved to ${n(fitted.at)} to fit.`)
    return done(patchOpening(design, id, wanted))
  }

  if (!item) return { design, problem: 'is not in the design.' }
  const marks = marksOf(design)
  if (item.kind === 'wall') {
    let next = design
    const a = pt(change.x1 ?? item.a[0], change.y1 ?? item.a[1])
    const b = pt(change.x2 ?? item.b[0], change.y2 ?? item.b[1])
    if (dist(a, b) < 50) return { design, problem: 'would have no length.' }
    const moved = !same(a, item.a) || !same(b, item.b)
    next = patchItem(next, id, {
      ...(moved ? { a, b } : {}),
      ...given({ height: change.height }),
      ...(change.type ? { type: change.type, thickness: change.thickness } : change.thickness ? { thickness: change.thickness } : {}),
    } as Partial<Item>)
    if (change.length) {
      const now = next.items.find((row) => row.id === id) as Wall
      next = moveCorners(next, now.level, [now.b], sub(onWall(now, change.length), now.b))
    }
    notes.push(...lostOpenings(design, next, marks))
    return done(next)
  }
  if (item.kind === 'slab') return done(patchItem(design, id, given({ thickness: change.thickness, points: change.points?.map((p) => pt(p.x, p.y)) }) as Partial<Item>))
  if (item.kind === 'column') {
    const at = pt(change.x1 ?? item.at[0], change.y1 ?? item.at[1])
    return done(patchItem(design, id, { at, ...given({ width: change.width, depth: change.depth, height: change.height, material: change.material }) } as Partial<Item>))
  }
  const ends = { a: pt(change.x1 ?? item.a[0], change.y1 ?? item.a[1]), b: pt(change.x2 ?? item.b[0], change.y2 ?? item.b[1]) }
  if (item.kind === 'roof') return done(patchItem(design, id, { ...ends, ...given({ shape: change.shape, pitch: change.pitch, ridge: change.ridge, base: change.base, thickness: change.thickness }) } as Partial<Item>))
  return done(patchItem(design, id, { ...ends, ...given({ width: change.width, depth: change.depth, top: change.top, material: change.material }) } as Partial<Item>))
}
