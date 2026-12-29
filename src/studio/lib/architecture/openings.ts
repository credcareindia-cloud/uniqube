/**
 * Doors and windows. The client's door and window schedule wins: it gives every type, size and
 * quantity, and its tags on the plan say which wall each one is in. Without a schedule, the gaps in
 * the walls are used. Either way the result is one list the team can correct.
 */
import type { GeoText } from '../geometryCore'
import type { EngineResult, OpeningList, OpeningRow, PtMm, Wall } from '../foundation/types'

const TAG = /^(?:[A-Z]{0,2}[DWVGL])[\s-]?\d{1,3}[A-Z]?$/i
const NUMBER = /^\d[\d,]*(?:\.\d+)?$/
/** A tag bubble sits beside its opening, never this far from it. */
const TAG_REACH_MM = 1800

export interface TextPage {
  key: string
  sheet: string
  texts: GeoText[]
}

const clean = (text: string) => text.replace(/[^A-Z0-9]/gi, '').toUpperCase()
const key = (rows: Array<Omit<OpeningRow, 'id' | 'marks'>>) => rows.map((row) => [row.tag, row.kind, row.widthMm, row.heightMm, row.qty, row.external].join()).join(';')

/** Changes when the drawing gives different doors or windows, so old corrections are not kept on a new plan. */
export const openingsKey = (list: OpeningList | null | undefined) => (list ? key(list.rows) : '')

export const isDoubleDoor = (row: Pick<OpeningRow, 'description' | 'widthMm'>) => /DOUBLE/i.test(row.description) || (!/SINGLE/i.test(row.description) && row.widthMm >= 1200)

/** The price list row for a door or window, from what the schedule says it is. */
export function openingRate(row: OpeningRow): string {
  if (row.rate) return row.rate
  const text = row.description.toUpperCase()
  if (row.kind === 'window') {
    if (/SLID/.test(text)) return 'window-sliding'
    return /HUNG|HINGE|CASEMENT|AWNING|TILT/.test(text) || row.widthMm < 1800 ? 'window-hinged' : 'window-sliding'
  }
  if (/GLAZ|GLASS/.test(text) && !/VISION|SANDWICH|PANEL/.test(text)) return 'door-glazed'
  if (isDoubleDoor(row)) return 'door-double'
  return row.external && !/SANDWICH|PANEL|SOLID|FLUSH|SINGLE/.test(text) ? 'door-glazed' : 'door-panelled'
}

type Size = Pick<OpeningRow, 'tag' | 'kind' | 'description' | 'widthMm' | 'heightMm' | 'qty'>

function toMm(value: number) {
  return value > 0 && value < 12 ? Math.round(value * 1000) : Math.round(value)
}

/** The rows of a door and window schedule on a sheet: tag, description, width, height, quantity. */
export function readSchedule(texts: GeoText[]): Size[] {
  const level = texts.filter((item) => Math.abs(item.angle) < 0.1 && item.text.trim())
  let best: Size[] = []
  for (const head of level.filter((item) => /^(?:QTY\.?|QUANTITY|NOS?\.?|NUMBER)$/i.test(item.text.trim()))) {
    const near = (a: GeoText, b: GeoText) => Math.abs(a.y - b.y) <= Math.max(a.h, b.h, 4) * 0.8
    const header = level.filter((item) => near(item, head) && item.x < head.x && head.x - item.x < 600).sort((a, b) => a.x - b.x)
    const words = header.map((item) => item.text.toUpperCase()).join(' ')
    if (!/WIDTH|HEIGHT|SIZE/.test(words)) continue
    const heightFirst = /HEIGHT.*WIDTH/.test(words)
    const below = level.filter((item) => item.y > head.y + 2 && TAG.test(item.text.trim()) && item.x < head.x && item.x > (header[0]?.x ?? 0) - 40).sort((a, b) => a.y - b.y)
    const column = below[0]
    if (!column) continue
    const tags = below.filter((item) => Math.abs(item.x - column.x) < 14)
    const rows: Size[] = []
    tags.forEach((tag, i) => {
      const top = i ? (tags[i - 1].y + tag.y) / 2 : (head.y + tag.y) / 2
      const bottom = tags[i + 1] ? (tag.y + tags[i + 1].y) / 2 : tag.y + (tag.y - top)
      const cells = level.filter((item) => item !== tag && item.y > top && item.y < bottom && item.x > tag.x && item.x < head.x + 40)
      const line = cells.filter((item) => near(item, tag)).sort((a, b) => a.x - b.x)
      const count = line.find((item) => Math.abs(item.x - head.x) < Math.max(14, head.w) && /^\d{1,3}$/.test(item.text.trim()))
      const sizes = line
        .filter((item) => item !== count && item.x < head.x - 8)
        .flatMap((item) => {
          const parts = item.text.split(/\s*[x×*]\s*/i).map((part) => part.replace(/mm$/i, '').trim())
          return parts.every((part) => NUMBER.test(part)) ? parts.map((part) => ({ x: item.x - item.w / 2, mm: toMm(Number(part.replace(/,/g, ''))) })) : []
        })
        .filter((item) => item.mm >= 300 && item.mm <= 9000)
      if (sizes.length < 2) return
      const [first, second] = sizes
      const description = cells
        .filter((item) => item.x < first.x && !NUMBER.test(item.text.trim()))
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((item) => item.text.trim())
        .join(' ')
      const code = clean(tag.text)
      const kind = /WINDOW|LOUV/i.test(description) ? 'window' : /DOOR|SHUTTER/i.test(description) ? 'door' : /D/.test(code.replace(/\d.*$/, '')) ? 'door' : 'window'
      rows.push({ tag: code, kind, description, widthMm: heightFirst ? second.mm : first.mm, heightMm: heightFirst ? first.mm : second.mm, qty: count ? Number(count.text) : 0 })
    })
    if (rows.length > best.length) best = rows
  }
  return best.filter((row, i) => best.findIndex((other) => other.tag === row.tag) === i)
}

/** Page points to plan millimetres, from the room names written on both sheets. */
export function alignSheet(texts: GeoText[], rooms: EngineResult['rooms']): ((p: { x: number; y: number }) => PtMm) | null {
  const unique = <T,>(items: T[], name: (item: T) => string) => items.filter((item) => items.filter((other) => name(other) === name(item)).length === 1)
  const named = unique(rooms.filter((room) => room.labelPoint && room.label !== 'UNLABELLED'), (room) => clean(room.label))
  const written = unique(texts.filter((item) => item.text.trim().length > 3), (item) => clean(item.text))
  let pairs = named.flatMap((room) => {
    const match = written.find((item) => clean(item.text) === clean(room.label))
    return match ? [{ p: match, m: room.labelPoint! }] : []
  })
  for (;;) {
    if (pairs.length < 3) return null
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
    const c = { px: mean(pairs.map((q) => q.p.x)), py: mean(pairs.map((q) => q.p.y)), mx: mean(pairs.map((q) => q.m.x)), my: mean(pairs.map((q) => q.m.y)) }
    const spread = pairs.reduce((sum, q) => sum + (q.p.x - c.px) ** 2 + (q.p.y - c.py) ** 2, 0)
    if (spread <= 0) return null
    const scale = pairs.reduce((sum, q) => sum + (q.p.x - c.px) * (q.m.x - c.mx) + (q.p.y - c.py) * (q.m.y - c.my), 0) / spread
    if (!(scale > 0)) return null
    const at = (p: { x: number; y: number }) => ({ x: c.mx + (p.x - c.px) * scale, y: c.my + (p.y - c.py) * scale })
    const off = pairs.map((q) => Math.hypot(at(q.p).x - q.m.x, at(q.p).y - q.m.y))
    const worst = Math.max(...off)
    if (worst <= 900) return at
    pairs = pairs.filter((_, i) => off[i] !== worst)
  }
}

function distanceTo(wall: Wall, p: PtMm) {
  const along = wall.axis === 'h' ? p.x : p.y
  const across = Math.abs((wall.axis === 'h' ? p.y : p.x) - wall.pos)
  return Math.hypot(Math.max(0, across - wall.thickness / 2), Math.max(0, wall.a - along, along - wall.b))
}

function nearestWall(walls: Wall[], p: PtMm) {
  return walls.map((wall) => ({ wall, off: distanceTo(wall, p) })).sort((a, b) => a.off - b.off)[0] ?? null
}

/** The gaps in the measured walls as a list, for a plan without a schedule. */
export function openingsFromPlan(walls: Wall[]): OpeningList {
  const rows = new Map<string, OpeningRow>()
  for (const wall of walls) {
    for (const item of wall.openings) {
      const widthMm = Math.round(item.width / 50) * 50
      const id = `${item.type}-${wall.isExternal ? 'out' : 'in'}-${widthMm}`
      const name = item.type === 'gap' ? 'Open way, no door' : item.type === 'window' ? (widthMm >= 1800 ? 'Sliding window' : 'Hinged window') : widthMm >= 1200 ? 'Double door' : wall.isExternal ? 'Glazed door' : 'Panelled door'
      const row = rows.get(id) ?? { id, tag: '', kind: item.type, description: name, widthMm, heightMm: null, qty: 0, external: wall.isExternal, marks: [] }
      const mid = item.position + item.width / 2
      row.marks.push(wall.axis === 'h' ? { x: Math.round(mid), y: Math.round(wall.pos) } : { x: Math.round(wall.pos), y: Math.round(mid) })
      row.qty += 1
      rows.set(id, row)
    }
  }
  return { from: 'plan', sheet: null, wholeBuilding: false, rows: [...rows.values()].sort((a, b) => a.kind.localeCompare(b.kind) || Number(b.external) - Number(a.external) || a.widthMm - b.widthMm) }
}

/** Doors and windows for a measured plan, from the schedule when the drawings have one. */
export function findOpenings(plan: Pick<EngineResult, 'walls' | 'rooms' | 'level'>, pages: TextPage[]): OpeningList {
  const found = pages.map((page) => ({ page, rows: readSchedule(page.texts) })).sort((a, b) => b.rows.length - a.rows.length)[0]
  if (!found?.rows.length) return openingsFromPlan(plan.walls)
  const known = new Set(found.rows.map((row) => row.tag))

  let placed: Array<{ tag: string; p: PtMm; wall: Wall; off: number }> = []
  for (const page of pages) {
    const tags = page.texts.filter((item) => known.has(clean(item.text)))
    if (!tags.length) continue
    const at = alignSheet(page.texts, plan.rooms)
    if (!at) continue
    const here = tags.flatMap((item) => {
      const p = at(item)
      const near = nearestWall(plan.walls, p)
      return near && near.off <= TAG_REACH_MM ? [{ tag: clean(item.text), p: { x: Math.round(p.x), y: Math.round(p.y) }, wall: near.wall, off: near.off }] : []
    })
    if (here.length > placed.length) placed = here
  }

  const rows: OpeningRow[] = []
  let onPlan = 0
  let listed = 0
  for (const size of found.rows) {
    const marks = placed.filter((item) => item.tag === size.tag).sort((a, b) => a.off - b.off)
    const qty = size.qty || marks.length || 1
    const used = marks.slice(0, qty)
    onPlan += used.length
    listed += qty
    // Windows are always in outside walls. A door the tags do not place goes with the ones they do.
    const outside = used.filter((item) => size.kind === 'window' || item.wall.isExternal)
    const inside = used.filter((item) => !outside.includes(item))
    const guessOutside = size.kind === 'window' || (used.length ? outside.length > inside.length : /EXTERNAL|ENTRANCE|MAIN/i.test(size.description))
    const left = qty - used.length
    const add = (external: boolean, items: typeof used) => {
      const count = items.length + (external === guessOutside ? left : 0)
      if (count > 0) rows.push({ ...size, id: `${size.tag}-${external ? 'out' : 'in'}`, qty: count, external, marks: items.map((item) => item.p) })
    }
    add(true, outside)
    add(false, inside)
  }
  return { from: 'schedule', sheet: found.page.sheet, wholeBuilding: listed > 0 && onPlan < listed * 0.7, rows, planRows: openingsFromPlan(plan.walls).rows }
}

/** The measured walls with exactly the doors and windows on the list, each on the wall it belongs to. */
export function wallsWithOpenings(walls: Wall[], list: OpeningList): Wall[] {
  const out = walls.map((wall) => ({ ...wall, openings: [] as Wall['openings'] }))
  for (const row of list.rows) {
    row.marks.slice(0, Math.max(0, row.qty)).forEach((p) => {
      const side = out.filter((wall) => wall.isExternal === row.external)
      const near = nearestWall(side.length ? side : out, p)
      if (!near) return
      const { wall } = near
      const along = wall.axis === 'h' ? p.x : p.y
      const position = Math.round(Math.max(wall.a, Math.min(wall.b - row.widthMm, along - row.widthMm / 2)))
      wall.openings.push({ id: `${wall.id}-O${wall.openings.length + 1}`, wallId: wall.id, type: row.kind, width: row.widthMm, position, height: row.heightMm, tag: row.tag || undefined, name: row.description })
    })
  }
  for (const wall of out) {
    wall.openings.sort((a, b) => a.position - b.position)
    const total = wall.openings.reduce((sum, item) => sum + item.width, 0)
    wall.solidLength = Math.max(0, Math.round(wall.length - total))
    wall.openingRatio = Math.round(Math.min(1, total / Math.max(1, wall.length)) * 1000) / 1000
  }
  return out
}

/** The plan as every later step measures it: the drawing's openings, or the team's corrected list. */
export function withOpenings(plan: EngineResult, corrected?: { base: string; rows: OpeningRow[] } | null): EngineResult {
  const own = plan.openings ?? openingsFromPlan(plan.walls)
  const list = corrected && corrected.base === openingsKey(own) ? { ...own, rows: corrected.rows } : own
  return { ...plan, openings: list, walls: wallsWithOpenings(plan.walls, list) }
}
