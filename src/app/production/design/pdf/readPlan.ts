import type { GeoText } from '@/studio/lib/geometryCore'
import { add, cross, dist, dot, insidePolygon, left, newId, polygonArea, project, sub, unit, type Pt, type Wall } from '../model'
import { wallNet } from '../rooms'
import type { Scale } from './dimensions'
import type { PageLines } from './lines'

/**
 * Walls, doors, windows and columns measured from the lines of a plan. A wall is two parallel lines a wall
 * thickness apart; an opening is a break in it that a door swing, glazing lines or a tag explains.
 * Nothing is guessed from a picture, so the result is as exact as the drawing and its scale.
 */
export type FoundOpening = { kind: 'door' | 'window'; at: number; width: number; hinge?: 'a' | 'b'; side?: 'left' | 'right'; tag?: string; /** The drawing shows what it is. */ sure: boolean }
export type FoundWall = { id: string; a: Pt; b: Pt; thickness: number; openings: FoundOpening[]; external: boolean }
export type FoundColumn = { at: Pt; width: number; depth: number }
export type FoundPlan = {
  walls: FoundWall[]
  columns: FoundColumn[]
  /** Outer faces of the building. Empty when the outside walls do not close. */
  outlines: Pt[][]
  rooms: Array<{ name: string; at: Pt; area: number }>
  /** Plan millimetres of the page's top left corner. */
  origin: Pt
  length: number
}
export type Reading = { plans: FoundPlan[]; swingsLeft: number; leftOut: number }

const THIN = 60
const THICK = 450
const LONG = 350
const DOOR_MAX = 3500

type Interval = [number, number]
type Piece = { s: number; e: number; weight: number }
type Row = { at: number; parts: Array<{ s: number; e: number; pieces: Piece[] }> }
type Strip = { o: number; t: number; s: number; e: number; weight: number }
type Axis = { d: Pt; n: Pt; rows: Row[]; strips: Strip[] }
type Run = { axis: Axis; o: number; t: number; solids: Interval[]; openings: Array<FoundOpening & { s: number; e: number }>; a: number; b: number }

const overlap = (a: Interval, b: Interval) => Math.min(a[1], b[1]) - Math.max(a[0], b[0])

function merge(list: Interval[], gap: number): Interval[] {
  const out: Interval[] = []
  for (const [s, e] of [...list].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1]
    if (last && s - last[1] <= gap) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}

function subtract([s, e]: Interval, cuts: Interval[]): Interval[] {
  let left: Interval[] = [[s, e]]
  for (const cut of cuts) left = left.flatMap(([a, b]): Interval[] => (overlap([a, b], cut) <= 0 ? [[a, b]] : ([[a, cut[0]], [cut[1], b]] as Interval[]).filter(([x, y]) => y > x)))
  return left
}

export function readPlan(page: PageLines, texts: GeoText[], scale: Pick<Scale, 'mmPerPt' | 'drafting'>): Reading {
  const k = scale.mmPerPt
  const { drafting } = scale
  // Thicknesses written on the drawing, such as 90 and 230, say which pairs of lines are walls.
  const small = texts.filter((row) => /^\d{2,3}$/.test(row.text.trim())).map((row) => Number(row.text)).filter((value) => value >= THIN && value <= 320)
  const written = [...new Set(small)].filter((value) => small.filter((other) => other === value).length >= 3)
  /** Drawings are written to about a hundredth of a point; some only to a tenth. */
  const fine = Math.max(3, 0.12 * k)
  const mm = (p: Pt): Pt => [p[0] * k, -p[1] * k]

  const all = page.lines.filter((line) => !drafting.has(line)).map((line) => ({ a: mm(line.a), b: mm(line.b), weight: line.weight, dashed: line.dashed, layer: line.layer, length: dist(line.a, line.b) * k }))
  const plain = all.filter((line) => !line.dashed && line.length >= 30)
  // CAD layers settle what is a wall when the drawing kept them.
  const layered = plain.filter((line) => /wall|partition|mur\b|a-?wal/i.test(line.layer) && !/patt|hatch|text|dim|cab|finish/i.test(line.layer))
  const source = layered.reduce((sum, line) => sum + line.length, 0) > 15_000 ? layered : plain

  const axes = directions(source).map((d): Axis => ({ d, n: left(d), rows: rowsAlong(source, d, fine), strips: [] }))
  findStrips(axes, fine, written)
  const finishRows = axes.map((axis) => (source === plain ? axis.rows : rowsAlong(plain, axis.d, fine)))
  axes.forEach((axis, i) => axis.strips.forEach((strip) => coverFinishes(strip, finishRows[i])))

  const strips = axes.flatMap((axis) => axis.strips.map((strip) => ({ ...strip, axis })))
  const columns = findColumns(page, k, strips)
  const arcs = page.arcs.map((arc) => ({ centre: mm(arc.centre), radius: arc.radius * k, from: mm(arc.from), to: mm(arc.to), used: false })).filter((arc) => arc.radius > 350 && arc.radius < 2600)
  const tags = texts
    .filter((row) => /^[A-Z]{0,3}[DW][A-Z]?[\s.-]?\d{1,3}[A-Z]?$/i.test(row.text.trim()))
    .map((row) => ({ text: row.text.replace(/[^A-Z0-9]/gi, '').toUpperCase(), at: mm([row.x, row.y]), used: false }))

  /** Where other walls and columns cross this line, as stretches along it. */
  const blocksOn = (axis: Axis, o: number, t: number) => {
    const blocks: Array<{ s: number; e: number; centre: number | null }> = []
    for (const other of strips) {
      const turn = cross(axis.d, other.axis.d)
      if (Math.abs(turn) < 0.2) continue
      // Meeting point of the two centre lines, measured along each.
      const p = add(add([0, 0], axis.n, o), [0, 0])
      const q = add([0, 0], other.axis.n, other.o)
      const gap = sub(q, p)
      const mine = cross(gap, other.axis.d) / turn
      const theirs = cross(gap, axis.d) / turn
      const slack = t / 2 / Math.abs(turn) + 40
      if (theirs < other.s - slack || theirs > other.e + slack) continue
      const half = other.t / 2 / Math.abs(turn)
      blocks.push({ s: mine - half, e: mine + half, centre: mine })
    }
    for (const column of columns) {
      const across = Math.abs(dot(column.at, axis.n) - o)
      const reach = (Math.abs(axis.d[0]) * column.width + Math.abs(axis.d[1]) * column.depth) / 2
      const deep = (Math.abs(axis.n[0]) * column.width + Math.abs(axis.n[1]) * column.depth) / 2
      if (across < deep) blocks.push({ s: dot(column.at, axis.d) - reach, e: dot(column.at, axis.d) + reach, centre: null })
    }
    return blocks.sort((x, y) => x.s - y.s)
  }

  const swing = (run: Pick<Run, 'axis' | 'o' | 't'>, [s, e]: Interval) => {
    const width = e - s
    const near = arcs.flatMap((arc) => {
      const across = dot(arc.centre, run.axis.n) - run.o
      if (Math.abs(across) > run.t / 2 + 120) return []
      const at = dot(arc.centre, run.axis.d)
      const end = Math.abs(at - s) < 130 ? 'a' : Math.abs(at - e) < 130 ? 'b' : null
      if (!end) return []
      const tip = [arc.from, arc.to].map((p) => dot(p, run.axis.n) - run.o).sort((x, y) => Math.abs(y) - Math.abs(x))[0]
      return [{ arc, end: end as 'a' | 'b', side: tip > 0 ? ('left' as const) : ('right' as const) }]
    })
    const single = near.find((row) => row.arc.radius > width * 0.75 && row.arc.radius < width * 1.15)
    if (single) return { hinge: single.end, side: single.side, arcs: [single.arc] }
    const pair = (['a', 'b'] as const).map((end) => near.find((row) => row.end === end && row.arc.radius > width * 0.25 && row.arc.radius < width * 0.75))
    if (pair[0] && pair[1] && Math.abs(pair[0].arc.radius + pair[1].arc.radius - width) < width * 0.2) return { hinge: undefined, side: pair[0].side, arcs: [pair[0].arc, pair[1].arc] }
    return null
  }

  const plainAxis = new Map(axes.map((axis, i) => [axis, finishRows[i]]))
  /** Lines that run along the wall inside its thickness: glazing. */
  const glazed = (axis: Axis, o: number, t: number, [s, e]: Interval) => {
    const width = e - s
    const along = plainAxis.get(axis)!.filter((row) => Math.abs(row.at - o) <= t / 2 + fine && merge(row.parts.filter((part) => overlap([part.s, part.e], [s, e]) > 0).map((part): Interval => [Math.max(s, part.s), Math.min(e, part.e)]), 60).reduce((sum, part) => sum + part[1] - part[0], 0) > width * 0.75)
    // One line along one face is the edge of something standing there.
    return along.some((row) => Math.abs(row.at - o) < t / 2 - 8) || (along.some((row) => row.at > o) && along.some((row) => row.at < o))
  }
  const jambs = (axis: Axis, o: number, t: number) =>
    plain.flatMap((line) => {
      if (line.length > t * 2.5 || line.length < t * 0.55 || Math.abs(dot(unit(sub(line.b, line.a)), axis.d)) > 0.05) return []
      const across = [dot(line.a, axis.n) - o, dot(line.b, axis.n) - o]
      return overlap([Math.min(...across), Math.max(...across)], [-t / 2, t / 2]) > t * 0.5 ? [dot(line.a, axis.d)] : []
    })

  const opening = (run: Pick<Run, 'axis' | 'o' | 't'>, gap: Interval): (FoundOpening & { s: number; e: number }) | null => {
    const width = gap[1] - gap[0]
    if (width < 300) return null
    const base = { s: gap[0], e: gap[1], at: 0, width: Math.round(width) }
    const door = width <= DOOR_MAX ? swing(run, gap) : null
    if (door) {
      door.arcs.forEach((arc) => (arc.used = true))
      return { ...base, kind: 'door', hinge: door.hinge, side: door.side, sure: true }
    }
    if (width <= 9000 && glazed(run.axis, run.o, run.t, gap)) return { ...base, kind: 'window', sure: true }
    return null
  }

  const runs: Run[] = []
  for (const axis of axes) {
    const lanes: Strip[][] = []
    for (const strip of [...axis.strips].sort((x, y) => y.e - y.s - (x.e - x.s))) {
      const lane = lanes.find(([head]) => Math.abs(head.o - strip.o) <= fine * 2 && Math.abs(head.t - strip.t) <= fine * 3)
      if (lane) lane.push(strip)
      else lanes.push([strip])
    }
    for (const lane of lanes) {
      const weight = lane.reduce((sum, strip) => sum + strip.e - strip.s, 0)
      const o = lane.reduce((sum, strip) => sum + strip.o * (strip.e - strip.s), 0) / weight
      const t = lane.reduce((sum, strip) => sum + strip.t * (strip.e - strip.s), 0) / weight
      const blocks = blocksOn(axis, o, t)
      const crossed = blocks.map((block): Interval => [block.s, block.e])
      const solids = merge(lane.map((strip): Interval => [strip.s, strip.e]), fine)
      const sides = jambs(axis, o, t)
      const framed = ([s, e]: Interval) => sides.some((at) => Math.abs(at - s) < 20) && sides.some((at) => Math.abs(at - e) < 20)
      const tagged = ([s, e]: Interval) => tags.some((tag) => Math.abs(dot(tag.at, axis.n) - o) < 1200 && Math.abs(dot(tag.at, axis.d) - (s + e) / 2) < (e - s) * 0.3)
      let run: Run | null = null
      const close = () => {
        if (run) runs.push(run)
        run = null
      }
      for (const solid of solids) {
        if (!run) {
          run = { axis, o, t, solids: [solid], openings: [], a: solid[0], b: solid[1] }
          continue
        }
        const now: Run = run
        const gaps = subtract([now.b, solid[0]], crossed).filter(([s, e]) => e - s > 15)
        const found: Run['openings'] = []
        const through = gaps.every((gap) => {
          if (gap[1] - gap[0] < 250) return true
          const known = opening(now, gap)
          if (known) found.push(known)
          // A clear break of door width, with nothing drawn in it.
          else if (gap[1] - gap[0] >= 550 && (gap[1] - gap[0] <= 1300 || (gap[1] - gap[0] <= 4200 && framed(gap)) || (gap[1] - gap[0] <= 7000 && tagged(gap)))) found.push({ kind: 'door', s: gap[0], e: gap[1], at: 0, width: Math.round(gap[1] - gap[0]), sure: false })
          else return false
          return true
        })
        if (through) {
          now.openings.push(...found)
          now.solids.push(solid)
          now.b = Math.max(now.b, solid[1])
        } else {
          close()
          run = { axis, o, t, solids: [solid], openings: [], a: solid[0], b: solid[1] }
        }
      }
      close()
      // Ends: run on to the centre line of the wall they meet, over an opening when one fills the space between.
      for (const row of runs.filter((entry) => entry.axis === axis && entry.o === o)) {
        for (const end of ['a', 'b'] as const) {
          const from = row[end]
          const ahead = blocks
            .filter((block) => block.centre !== null)
            .map((block) => ({ block, face: end === 'b' ? block.s - from : from - block.e, centre: end === 'b' ? block.centre! - from : from - block.centre! }))
            .filter((entry) => entry.centre > -(entry.block.e - entry.block.s) / 2 - 35)
            .sort((x, y) => (x.face < 0 ? Math.abs(x.centre) : x.face) - (y.face < 0 ? Math.abs(y.centre) : y.face))[0]
          if (!ahead) continue
          if (ahead.face <= 45) row[end] = ahead.block.centre!
          else if (ahead.face > 45 && ahead.face <= DOOR_MAX) {
            const gap: Interval = end === 'b' ? [from, ahead.block.s] : [ahead.block.e, from]
            const known = opening(row, gap)
            if (known) {
              row.openings.push(known)
              row[end] = ahead.block.centre!
            }
          }
        }
      }
    }
  }

  // Openings drawn over a wall whose face lines run straight through.
  for (const run of runs) {
    const { axis, o, t } = run
    const sides = jambs(axis, o, t)
    if (!sides.length) continue
    const jamb = (x: number) => sides.some((at) => Math.abs(at - x) < 25)
    const free = (gap: Interval) => !run.openings.some((row) => overlap([row.s, row.e], gap) > 20)
    for (const arc of arcs) {
      if (arc.used || Math.abs(dot(arc.centre, axis.n) - o) > t / 2 + 120) continue
      const at = dot(arc.centre, axis.d)
      for (const gap of [[at, at + arc.radius], [at - arc.radius, at]] as Interval[]) {
        const s = nearest(sides, gap[0], 130)
        const e = nearest(sides, gap[1], 130)
        if (s === null || e === null || e - s < 400 || s < run.a - 50 || e > run.b + 50 || !free([s, e])) continue
        const known = opening(run, [s, e])
        if (known?.kind === 'door') {
          run.openings.push(known)
          break
        }
      }
    }
    const inner = plainAxis.get(axis)!.filter((row) => Math.abs(row.at - o) < t / 2 - Math.max(12, t * 0.12))
    for (const gap of merge(inner.flatMap((row) => row.parts.map((part): Interval => [part.s, part.e])), 40)) {
      const width = gap[1] - gap[0]
      if (width < 300 || width > 6000 || width > (run.b - run.a) * 0.92 || !jamb(gap[0]) || !jamb(gap[1]) || gap[0] < run.a || gap[1] > run.b || !free(gap)) continue
      run.openings.push({ kind: 'window', s: gap[0], e: gap[1], at: 0, width: Math.round(width), sure: true })
    }
  }

  // Tags beside openings name them, and settle doors that are drawn like windows (sliding doors) or left blank.
  const spots = runs.flatMap((run) => run.openings.map((row) => ({ row, at: add(add([0, 0], run.axis.d, (row.s + row.e) / 2), run.axis.n, run.o) })))
  const pairs = tags.flatMap((tag) => spots.map((spot) => ({ tag, spot, away: dist(tag.at, spot.at) }))).filter((pair) => pair.away < Math.max(1500, pair.spot.row.width / 2 + 900)).sort((x, y) => x.away - y.away)
  for (const { tag, spot } of pairs) {
    if (tag.used || spot.row.tag) continue
    const kind = /^[A-Z]*D/.test(tag.text) ? 'door' : 'window'
    if (spot.row.sure && spot.row.kind === 'door' && kind === 'window') continue
    tag.used = true
    Object.assign(spot.row, { tag: tag.text, kind, sure: true })
  }

  const capped = (run: Run, at: number) => jambs(run.axis, run.o, run.t).some((x) => Math.abs(x - at) < 30)
  const { plans, leftOut } = assemble(runs, columns, axes, capped)
  for (const plan of plans) nameRooms(plan, texts, k)
  return { plans, leftOut, swingsLeft: arcs.filter((arc) => !arc.used && plans.some((plan) => plan.outlines.some((outline) => insidePolygon(sub(arc.centre, [-plan.origin[0], -plan.origin[1]]), outline)))).length }
}

function nearest(values: number[], at: number, reach: number): number | null {
  let best: number | null = null
  for (const value of values) if (Math.abs(value - at) <= reach && (best === null || Math.abs(value - at) < Math.abs(best - at))) best = value
  return best
}

type Seg = { a: Pt; b: Pt; weight: number; length: number }

/** The directions walls run in, taken from the longer lines. */
function directions(lines: Seg[]): Pt[] {
  const list = lines
    .filter((line) => line.length >= 400)
    .map((line) => {
      let angle = Math.atan2(line.b[1] - line.a[1], line.b[0] - line.a[0])
      if (angle < -0.004) angle += Math.PI
      if (angle > Math.PI - 0.004) angle -= Math.PI
      return { angle, length: line.length }
    })
    .sort((x, y) => x.angle - y.angle)
  const groups: Array<{ sum: number; length: number }> = []
  let last = -10
  for (const row of list) {
    if (row.angle - last < 0.004) {
      const group = groups[groups.length - 1]
      group.sum += row.angle * row.length
      group.length += row.length
    } else groups.push({ sum: row.angle * row.length, length: row.length })
    last = row.angle
  }
  return groups
    .filter((group) => group.length > 1500)
    .sort((x, y) => y.length - x.length)
    .slice(0, 24)
    .map((group): Pt => {
      const angle = group.sum / group.length
      // Square to the sheet unless it clearly is not.
      if (Math.abs(angle) < 0.003) return [1, 0]
      if (Math.abs(angle - Math.PI / 2) < 0.003) return [0, 1]
      // Most angled walls are at 15 degree steps. Rounding in the file shifts short lines slightly off them.
      const step = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12)
      const settled = Math.abs(angle - step) < 0.0035 ? step : angle
      return [Math.cos(settled), Math.sin(settled)]
    })
}

/** Lines in one direction, gathered into rows that lie on the same line. */
function rowsAlong(lines: Seg[], d: Pt, fine: number): Row[] {
  const n = left(d)
  const reach = Math.abs(d[0] * d[1]) > 1e-6 ? fine * 1.6 : fine
  const list = lines
    // Short lines are allowed the angle that rounding their ends can cause.
    .filter((line) => Math.abs(cross(unit(sub(line.b, line.a)), d)) < Math.min(0.02, Math.max(0.005, fine / line.length)))
    .map((line) => {
      const ends = [dot(line.a, d), dot(line.b, d)]
      return { at: (dot(line.a, n) + dot(line.b, n)) / 2, s: Math.min(...ends), e: Math.max(...ends), weight: line.weight }
    })
    .sort((x, y) => x.at - y.at)
  const rows: Row[] = []
  let group: typeof list = []
  const flush = () => {
    if (!group.length) return
    const total = group.reduce((sum, row) => sum + row.e - row.s, 0)
    const parts: Row['parts'] = []
    for (const row of [...group].sort((x, y) => x.s - y.s)) {
      const last = parts[parts.length - 1]
      if (last && row.s - last.e <= fine) {
        last.pieces.push(row)
        last.e = Math.max(last.e, row.e)
      } else parts.push({ s: row.s, e: row.e, pieces: [row] })
    }
    rows.push({ at: group.reduce((sum, row) => sum + row.at * (row.e - row.s), 0) / total, parts })
    group = []
  }
  for (const row of list) {
    if (group.length && row.at - group[0].at > reach) flush()
    group.push(row)
  }
  flush()
  return rows
}

/** How heavy a line is over a stretch: the pen that covers at least half of it. */
function penOver(part: Row['parts'][number], s: number, e: number): number {
  if (part.pieces.length === 1) return part.pieces[0].weight
  const covered: Interval[] = []
  for (const piece of [...part.pieces].sort((x, y) => y.weight - x.weight)) {
    if (overlap([piece.s, piece.e], [s, e]) <= 0) continue
    covered.push([Math.max(s, piece.s), Math.min(e, piece.e)])
    if (merge(covered, 0).reduce((sum, row) => sum + row[1] - row[0], 0) >= (e - s) * 0.5) return piece.weight
  }
  return 0
}

/** Pairs of facing lines that are walls, best evidence first. */
function findStrips(axes: Axis[], fine: number, written: number[]) {
  const widest = written.length ? Math.min(THICK, Math.max(written.length > 1 ? 0 : 280, Math.max(...written) * 1.35 + 20)) : THICK
  const isWritten = (t: number) => written.some((value) => Math.abs(value - t) < 7)
  type Cand = Strip & { axis: Axis; clear: boolean; sides: [Row['parts'][number], Row['parts'][number]] }
  const candidates: Cand[] = []
  const apart = Math.max(5, fine * 1.8)
  for (const axis of axes) {
    const rows = axis.rows.map((row) => ({ at: row.at, parts: row.parts.filter((part) => part.e - part.s >= THIN * 0.5) })).filter((row) => row.parts.length)
    // Stairs, tiles and tables: five or more lines at one spacing.
    const steps = new Set<Row['parts'][number]>()
    rows.forEach((row, i) => {
      for (const part of row.parts) {
        if (steps.has(part)) continue
        const chain = [part]
        let at = row.at
        let gap = 0
        for (let j = i + 1; j < rows.length; j++) {
          const step = rows[j].at - at
          if (step > THICK * 1.1 || (gap && step > gap * 1.06)) break
          if (gap && step < gap * 0.94) continue
          const next = rows[j].parts.find((other) => Math.abs(other.s - part.s) < 80 && Math.abs(other.e - part.e) < 80)
          if (!next) continue
          gap ||= step
          chain.push(next)
          at = rows[j].at
        }
        if (chain.length >= (gap > 240 ? 4 : 5)) chain.forEach((entry) => steps.add(entry))
      }
    })
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const t = rows[j].at - rows[i].at
        if (t < THIN) continue
        if (t > widest) break
        for (const p of rows[i].parts) {
          if (steps.has(p)) continue
          for (const q of rows[j].parts) {
            if (steps.has(q)) continue
            const s = Math.max(p.s, q.s)
            const e = Math.min(p.e, q.e)
            if (e - s < 40) continue
            const inner = rows.some((row, n) => n !== i && n !== j && ((rows[i].at - row.at > apart && rows[i].at - row.at <= 45) || (row.at - rows[j].at > apart && row.at - rows[j].at <= 45)) && row.parts.reduce((sum, part) => sum + Math.max(0, overlap([part.s, part.e], [s, e])), 0) > (e - s) * 0.7)
            if (inner && t + 80 < THICK && !(isWritten(t) && e - s > 1500)) continue
            /** The heaviest line that makes up a face: a board line can sit just outside the structure. */
            const face = (from: number, step: 1 | -1, own: number) => {
              let weight = own
              for (let n = from + step; n >= 0 && n < rows.length && Math.abs(rows[n].at - rows[from].at) <= 45; n += step) {
                for (const part of rows[n].parts) if (overlap([part.s, part.e], [s, e]) > (e - s) * 0.5) weight = Math.max(weight, penOver(part, s, e))
              }
              return weight
            }
            const between = rows.slice(i + 1, j).some((row) => row.at - rows[i].at > 45 && rows[j].at - row.at > 45 && row.parts.reduce((sum, part) => sum + Math.max(0, overlap([part.s, part.e], [s, e])), 0) > (e - s) * 0.5)
            candidates.push({ axis, o: (rows[i].at + rows[j].at) / 2, t, s, e, weight: Math.min(face(i, 1, penOver(p, s, e)), face(j, -1, penOver(q, s, e))), clear: !between, sides: [p, q] })
          }
        }
      }
    }
  }
  const pen = wallPen(candidates.filter((row) => row.clear && row.e - row.s >= LONG * 2 && row.e - row.s > row.t * 3))
  const heavy = (weight: number) => weight === 0 || weight >= pen * 0.7
  const drawn = candidates.flatMap((row): Cand[] => {
    if (heavy(row.weight)) return [row]
    // A wall face often runs on as a thinner line, over a window for one. Keep the stretches that are wall on both sides.
    const [p, q] = row.sides.map((side) => merge(side.pieces.filter((piece) => heavy(piece.weight)).map((piece): Interval => [piece.s, piece.e]), fine))
    return p.flatMap((a) => q.flatMap((b): Cand[] => {
      const s = Math.max(a[0], b[0], row.s)
      const e = Math.min(a[1], b[1], row.e)
      return e - s >= 40 ? [{ ...row, s, e, weight: pen }] : []
    }))
  })
  const long = drawn.filter((row) => row.e - row.s >= LONG && row.e - row.s > row.t * 1.2)
  const usual = new Map<number, number>()
  for (const row of long) if (row.clear) usual.set(Math.round(row.t / 10), (usual.get(Math.round(row.t / 10)) ?? 0) + row.e - row.s)
  const seen = (t: number) => [-1, 0, 1].reduce((sum, step) => sum + (usual.get(Math.round(t / 10) + step) ?? 0), 0)
  const most = Math.max(1, ...long.map((row) => seen(row.t)))
  const common = (t: number) => (isWritten(t) ? most * 1.5 : seen(t))
  const weights = long.filter((row) => row.clear && common(row.t) > most * 0.3).map((row) => ({ weight: row.weight, length: row.e - row.s })).sort((x, y) => x.weight - y.weight)
  let half = weights.reduce((sum, row) => sum + row.length, 0) * 0.6
  const usualPen = weights.find((row) => (half -= row.length) <= 0)?.weight ?? 0
  // A written thickness that takes in another, such as brick veneer over its frame, is the whole wall.
  const score = (row: Cand) => (row.e - row.s) * (0.25 + common(row.t) / most) * (isWritten(row.t) ? 1 + row.t / 300 : 1) * (usualPen > 0 ? 0.15 + 0.85 * Math.min(1, row.weight / usualPen) ** 2 : 1)

  for (const row of long.sort((x, y) => score(y) - score(x))) {
    const cuts = row.axis.strips
      // Overlapping an accepted wall, or filling the space between two of them.
      .filter((other) => Math.abs(other.o - row.o) < (other.t + row.t) / 2 + fine)
      .map((other): Interval => [other.s - 1, other.e + 1])
    for (const [s, e] of subtract([row.s, row.e], cuts)) if (e - s >= LONG && e - s > row.t * 1.2) row.axis.strips.push({ o: row.o, t: row.t, s, e, weight: row.weight })
  }
  // Short pieces, such as the nib beside a door, count only in line with a wall already found.
  for (const row of drawn) {
    if (row.e - row.s >= LONG && row.e - row.s > row.t * 1.2) continue
    const mates = row.axis.strips.filter((other) => Math.abs(other.o - row.o) <= fine * 2 && Math.abs(other.t - row.t) <= fine * 2)
    if (!mates.length || row.axis.strips.some((other) => Math.abs(other.o - row.o) < (other.t + row.t) / 2 - fine && overlap([other.s, other.e], [row.s, row.e]) > 0)) continue
    if (mates.some((other) => Math.max(other.s - row.e, row.s - other.e) < 6000)) row.axis.strips.push({ o: row.o, t: row.t, s: row.s, e: row.e, weight: row.weight })
  }
}

/** The pen walls are drawn with, when the drawing keeps thinner ones for fittings and tiles. 0 when it does not. */
function wallPen(rows: Strip[]): number {
  const total = rows.reduce((sum, row) => sum + row.e - row.s, 0)
  let heavier = 0
  for (const row of [...rows].sort((x, y) => y.weight - x.weight)) {
    heavier += row.e - row.s
    if (heavier > 12_000 && heavier > total * 0.2) return row.weight
  }
  return 0
}

/** Board or plaster lines just outside the wall belong to its thickness. */
function coverFinishes(strip: Strip, rows: Row[]) {
  const length = strip.e - strip.s
  const covers = (row: Row) => row.parts.reduce((sum, part) => sum + Math.max(0, overlap([part.s, part.e], [strip.s, strip.e])), 0) > length * 0.7
  let low = strip.o - strip.t / 2
  let high = strip.o + strip.t / 2
  const [first, last] = [low, high]
  for (const row of rows) if (row.at > last + 5 && row.at - last <= 40 && covers(row)) high = Math.max(high, row.at)
  for (const row of rows) if (row.at < first - 5 && first - row.at <= 40 && covers(row)) low = Math.min(low, row.at)
  strip.o = (low + high) / 2
  strip.t = high - low
}

function findColumns(page: PageLines, k: number, strips: Array<Strip & { axis: Axis }>): FoundColumn[] {
  const out: FoundColumn[] = []
  for (const fill of page.fills) {
    if (!fill.dark || fill.points.length > 6) continue
    const xs = fill.points.map((p) => p[0] * k)
    const ys = fill.points.map((p) => -p[1] * k)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const width = Math.round(x1 - x0)
    const depth = Math.round(y1 - y0)
    if (width < 140 || depth < 140 || width > 1300 || depth > 1300 || Math.max(width, depth) > Math.min(width, depth) * 4) continue
    if (Math.abs(polygonArea(xs.map((x, i): Pt => [x, ys[i]])) - width * depth) > width * depth * 0.03) continue
    const at: Pt = [(x0 + x1) / 2, (y0 + y1) / 2]
    // A filled piece of wall is not a column.
    if (strips.some((strip) => Math.abs(dot(at, strip.axis.n) - strip.o) < 15 && Math.abs(Math.abs(strip.axis.n[0]) * width + Math.abs(strip.axis.n[1]) * depth - strip.t) < 15)) continue
    if (out.some((row) => dist(row.at, at) < 50)) continue
    out.push({ at, width, depth })
  }
  return out
}

/** Turns runs into walls that share corners, and sorts them into separate buildings. */
function assemble(runs: Run[], columns: FoundColumn[], axes: Axis[], capped: (run: Run, at: number) => boolean): { plans: FoundPlan[]; leftOut: number } {
  const point = (run: Run, at: number): Pt => add(add([0, 0], run.axis.d, at), run.axis.n, run.o)
  let walls = runs
    .filter((run) => run.b - run.a > 100)
    .map((run) => ({ run, id: newId(), a: point(run, run.a), b: point(run, run.b), t: run.t, length: run.b - run.a }))
  if (!walls.length) return { plans: [], leftOut: 0 }

  const asWall = (row: (typeof walls)[number]): Wall => ({ kind: 'wall', id: row.id, level: '', type: 'lgs-ext', thickness: row.t, a: row.a, b: row.b, height: 1, openings: [] })
  const touches = (p: Pt, q: (typeof walls)[number], reach: number) => project(p, q.a, q.b).away < reach
  const group = () => {
    const parent = walls.map((_, i) => i)
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])))
    walls.forEach((p, i) => walls.forEach((q, j) => {
      if (j <= i) return
      const parallel = Math.abs(cross(p.run.axis.d, q.run.axis.d)) < 0.05
      const reach = parallel ? (p.t + q.t) / 4 + 30 : 15
      if ([p.a, p.b].some((e) => touches(e, q, reach)) || [q.a, q.b].some((e) => touches(e, p, reach))) parent[root(i)] = root(j)
    }))
    const groups = new Map<number, typeof walls>()
    walls.forEach((row, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), row]))
    return [...groups.values()]
  }

  const total = walls.length
  // Two pieces of furniture side by side look like a wall, but a wall that stops in a room has an end drawn across it.
  const meets = (p: Pt, row: (typeof walls)[number]) => walls.some((other) => other !== row && touches(p, other, other.t / 2 + 5)) || columns.some((column) => dist(column.at, p) < Math.max(column.width, column.depth))
  walls = walls.filter((row) => row.run.openings.length || ((meets(row.a, row) || capped(row.run, row.run.a)) && (meets(row.b, row) || capped(row.run, row.run.b))))
  if (!walls.length) return { plans: [], leftOut: total }
  const usual = new Map<number, number>()
  for (const row of walls) usual.set(Math.round(row.t / 20), (usual.get(Math.round(row.t / 20)) ?? 0) + row.length)
  const top = Math.max(...usual.values())
  const rare = (t: number) => [-1, 0, 1].reduce((sum, step) => sum + (usual.get(Math.round(t / 20) + step) ?? 0), 0) < top * 0.06

  const plans: FoundPlan[] = []
  let kept = 0
  /** Two walls in one line with a gap between them. */
  const runsOn = (p: (typeof walls)[number], q: (typeof walls)[number]) =>
    p.run.axis === q.run.axis && Math.abs(p.run.o - q.run.o) < 25 && Math.abs(p.t - q.t) < 15 && Math.max(q.run.a - p.run.b, p.run.a - q.run.b) < 3500
  const parts = group()
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (sum(parts[i]) < 2500 || sum(parts[j]) < 2500) continue
      if (!parts[i].some((p) => parts[j].some((q) => runsOn(p, q)))) continue
      parts[i] = [...parts[i], ...parts[j]]
      parts.splice(j, 1)
      j = i
    }
  }
  const groups = parts.map((rows) => ({ rows, net: wallNet(rows.map(asWall)) }))
  const mains = groups.filter((entry) => entry.net.outlines.length && polygonArea(entry.net.outlines[0]) > 4e6)
  const loose = groups.filter((entry) => !mains.includes(entry))
  for (const main of mains) {
    const outline = main.net.outlines[0]
    // A building inside another one's outline is a room or a fitting drawn free of the walls, not a second plan.
    const middle = main.rows[0].a
    if (mains.some((other) => other !== main && insidePolygon(middle, other.net.outlines[0]))) loose.push(main)
    else plans.push({ walls: [], columns: [], outlines: main.net.outlines, rooms: [], origin: [0, 0], length: 0 })
    if (plans.length && plans[plans.length - 1].outlines === main.net.outlines) {
      const plan = plans[plans.length - 1]
      const inside = (row: (typeof walls)[number]) => insidePolygon(add(row.a, sub(row.b, row.a), 0.5), outline)
      const joined = [
        // Wall ends that hang outside the building are usually extension lines, furniture that hangs inside is thin or odd.
        ...main.rows.filter((row) => main.net.external.has(row.id) || main.net.rooms.some((room) => room.walls.includes(row.id)) || (inside(row) && !(rare(row.t) && row.length < 1500 && !row.run.openings.length))),
        ...groups.filter((entry) => entry !== main && !mains.includes(entry)).flatMap((entry) => entry.rows.filter((row) => inside(row) && row.length >= 600 && !rare(row.t))),
      ]
      kept += joined.length
      finish(plan, joined, columns.filter((column) => insidePolygon(column.at, outline)), axes)
    }
  }
  if (!plans.length) {
    // Nothing closes. Offer the largest connected set so there is something to correct.
    const largest = groups.sort((x, y) => sum(y.rows) - sum(x.rows))[0]
    if (sum(largest.rows) > 5000) {
      const plan: FoundPlan = { walls: [], columns: [], outlines: [], rooms: [], origin: [0, 0], length: 0 }
      finish(plan, largest.rows, [], axes)
      plans.push(plan)
      kept = largest.rows.length
    }
  }
  walls = []
  const worth = (plan: FoundPlan) => plan.length * (1 + plan.walls.reduce((count, wall) => count + wall.openings.length, 0) / 4)
  return { plans: plans.sort((x, y) => worth(y) - worth(x)), leftOut: total - kept }

  function sum(rows: typeof walls) {
    return rows.reduce((length, row) => length + row.length, 0)
  }
}

/** Moves the plan to its own origin, takes out drafting noise, and measures openings along each wall. */
function finish(plan: FoundPlan, rows: Array<{ run: Run; id: string; a: Pt; b: Pt; t: number; length: number }>, columns: FoundColumn[], axes: Axis[]) {
  const min: Pt = [Math.min(...rows.flatMap((row) => [row.a[0], row.b[0]])), Math.min(...rows.flatMap((row) => [row.a[1], row.b[1]]))]
  const grid = ([0, 1] as const).map((n) => {
    // Centre lines square to this direction. If nearly all sit on a 10, 5 or 2.5 mm step, the rest is rounding.
    const values = rows.filter((row) => Math.abs(row.a[n] - row.b[n]) < 1).map((row) => row.a[n] - min[n])
    for (const step of [10, 5, 2.5]) {
      const slack = Math.min(step * 0.3, 1.6)
      if (values.length > 3 && values.filter((v) => Math.abs(v / step - Math.round(v / step)) * step <= slack).length >= values.length * 0.9) return step
    }
    return 0.5
  })
  const isSquare = (axis: Axis) => Math.abs(axis.d[0] * axis.d[1]) < 1e-6
  const square = axes.every((axis) => !rows.some((row) => row.run.axis === axis) || isSquare(axis))
  /** Straight walls sit on the step. Where an angled wall meets one, a value well off the step is real, not rounding. */
  const settle = (value: number, step: number, sure: boolean) => {
    const near = Math.round(value / step) * step
    return sure || Math.abs(value - near) <= Math.min(step * 0.3, 1.8) ? near : Math.round(value * 10) / 10
  }
  const place = (p: Pt, axis: Axis): Pt => [settle(p[0] - min[0], grid[0], square || axis.d[0] === 0), settle(p[1] - min[1], grid[1], square || axis.d[1] === 0)]
  const corners = rows.filter((row) => isSquare(row.run.axis)).flatMap((row) => [row.a, row.b].map((p) => ({ from: p, to: place(p, row.run.axis) })))
  const settled = (p: Pt, axis: Axis): Pt => (isSquare(axis) ? place(p, axis) : (corners.find((corner) => dist(corner.from, p) < 15)?.to ?? place(p, axis)))
  const thick = (t: number) => (Math.abs(t - Math.round(t / 5) * 5) < 1.6 ? Math.round(t / 5) * 5 : Math.round(t))
  // Openings are measured from the drawing's own faces, so they keep their size when a wall end settles.
  const size = (w: number) => (Math.abs(w - Math.round(w / 10) * 10) < 2.6 ? Math.round(w / 10) * 10 : Math.round(w))

  plan.origin = [-min[0], -min[1]]
  plan.walls = rows.map((row): FoundWall => {
    const a = settled(row.a, row.run.axis)
    const b = settled(row.b, row.run.axis)
    const openings = row.run.openings
      .map(({ s, e, ...opening }): FoundOpening => ({ ...opening, width: size(e - s), at: Math.round(((s + e) / 2 - row.run.a + dot(sub([row.a[0] - min[0], row.a[1] - min[1]], a), row.run.axis.d)) * 2) / 2 }))
      .sort((x, y) => x.at - y.at)
    return { id: row.id, a, b, thickness: thick(row.t), openings, external: false }
  })
  plan.columns = columns.map((column) => ({ ...column, at: [Math.round(column.at[0] - min[0]), Math.round(column.at[1] - min[1])] }))
  plan.length = rows.reduce((length, row) => length + row.length, 0)
  const net = wallNet(plan.walls.map((wall) => ({ ...wall, kind: 'wall', level: '', type: 'lgs-ext', height: 1, openings: [] })))
  plan.outlines = net.outlines
  for (const wall of plan.walls) wall.external = net.external.has(wall.id)
  plan.rooms = net.rooms.map((room) => ({ name: '', at: room.points[0], area: room.area, points: room.points }) as FoundPlan['rooms'][number])
}

const NOT_ROOMS = /^(up|dn|down|north|scale|plan|section|elevation|detail|typ|typical|note|notes|slope|fall|void|ffl|sfl|ssl|level|lvl|ref|rev|key|legend|wd|wm|fr|ref\.|tv|ac|db|see|by|others?|tiles?|tiled|carpet|concrete|timber|vinyl|robe|shlvs|shelves|post|col)\b/i

function nameRooms(plan: FoundPlan, texts: GeoText[], k: number) {
  const words = texts
    .filter((row) => Math.abs(Math.sin(row.angle)) < 0.2 && /^[A-Za-z][A-Za-z0-9 .&/'()-]{2,40}$/.test(row.text.trim()) && /[A-Za-z]{3}/.test(row.text) && !/^[A-Z]{1,3}-?\d+/.test(row.text.trim()) && !NOT_ROOMS.test(row.text.trim()))
    .map((row) => ({ text: row.text.trim(), at: [row.x * k + plan.origin[0], -row.y * k + plan.origin[1]] as Pt, h: row.h }))
  plan.rooms = plan.rooms.flatMap((room) => {
    const { points } = room as unknown as { points: Pt[] }
    const inside = words.filter((word) => insidePolygon(word.at, points))
    if (!inside.length) return []
    const tall = Math.max(...inside.map((word) => word.h))
    // Lines set close under each other are one name. An open space can hold several.
    const names: Array<{ words: typeof inside }> = []
    for (const word of inside.filter((row) => row.h > tall * 0.85).sort((x, y) => y.at[1] - x.at[1])) {
      const above = names.find(({ words: set }) => {
        const last = set[set.length - 1]
        return set.length < 3 && last.at[1] - word.at[1] < word.h * k * 1.9 && last.at[1] - word.at[1] > word.h * k * 0.5 && Math.abs(last.at[0] - word.at[0]) < word.h * k * 4
      })
      if (above) above.words.push(word)
      else names.push({ words: [word] })
    }
    return names.slice(0, 6).map(({ words: set }, i) => ({
      name: set.map((word) => word.text).join(' ').toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase()),
      at: set[0].at.map(Math.round) as Pt,
      area: i ? 0 : room.area,
    }))
  })
}
