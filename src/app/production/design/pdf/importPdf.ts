import * as pdfjs from 'pdfjs-dist'
import { extractGeometryFromPage, type OpsTable, type PageGeometry, type PageLike } from '@/studio/lib/geometryCore'
import { readSchedule } from '@/studio/lib/architecture/openings'
import { applyTool, DOOR, WINDOW } from '../ai/tools'
import { fitOpening, newId, onWall, sub, unit, wallLength, wallsOn, wallType, type Design, type Drawing, type Item, type Pt, type Wall, type WallType } from '../model'
import { wallNet } from '../rooms'
import { checkScale, readScales, type Scale } from './dimensions'
import type { PdfDoc } from './files'
import { readLines, type PageLines } from './lines'
import { readPlan, type FoundPlan, type FoundWall } from './readPlan'

export type SheetSize = ReturnType<typeof readSchedule>[number]
export type ReadPage = {
  number: number
  title: string
  lines: PageLines
  geo: PageGeometry
  scales: Scale[]
  schedule: SheetSize[]
  /** Hardly any lines: the page is a picture and cannot be measured. */
  scan: boolean
  /** Higher is more likely to be the plan the person wants. */
  score: number
}

const MM_PER_PT = 25.4 / 72
const PLAN = /\b(floor|storey|level|layout|general arrangement|unit|villa|apartment|typical)\b.*\bplan\b|\bplan\b.*\b(ground|first|second|floor|level)\b|\bfloor plan\b/i
const NOT_PLAN = /\b(roof|reflected|ceiling|electrical|lighting|power|plumbing|drainage|hvac|mechanical|foundation|footing|framing|structural|site|location|setting|landscap\w*|section|elevation|detail|schedule|perspective|cover|slab)\b/i

export async function readPage(pdf: PdfDoc, number: number): Promise<ReadPage> {
  const page = await pdf.getPage(number)
  const geo = await extractGeometryFromPage(page as unknown as PageLike, pdfjs.OPS as unknown as OpsTable)
  const layers = await pdf.getOptionalContentConfig().catch(() => null)
  const lines = await readLines(page as unknown as Parameters<typeof readLines>[0], pdfjs.OPS as unknown as Record<string, number>, layers as unknown as Parameters<typeof readLines>[2])
  const scan = lines.images > 0 && lines.lines.length < 150
  let scales = readScales(lines, geo.dimensions)
  if (!scales.length) scales = geo.scaleCandidates.filter((row) => row.method === 'stated').slice(0, 2).map((row) => checkScale(lines, geo.dimensions, row.mmPerPt))
  const titles = geo.texts.map((row) => ({ text: row.text.trim(), h: row.h })).filter((row) => row.text.length > 5 && row.text.length < 60 && /\b(plan|elevations?|sections?|schedules?|details?)\b/i.test(row.text)).sort((x, y) => y.h - x.h)
  const title = titles[0]?.text ?? ''
  const reading = scales[0] ? readPlan(lines, geo.texts, scales[0]) : null
  const plan = reading?.plans[0]
  const metres = plan ? Math.min(250, plan.length / 1000) : 0
  const openings = plan ? plan.walls.reduce((sum, wall) => sum + wall.openings.length, 0) : 0
  const score = (metres + Math.min(60, openings * 3) + (plan?.outlines.length ? 20 : 0) + (scan ? 5 : 0)) * (PLAN.test(title) && !NOT_PLAN.test(title) ? 1.6 : NOT_PLAN.test(title) ? 0.3 : 1)
  return { number, title, lines, geo, scales, schedule: readSchedule(geo.texts), scan, score }
}

export const typedScale = (page: ReadPage, ratio: number) => checkScale(page.lines, page.geo.dimensions, ratio * MM_PER_PT)
export const readAt = (page: ReadPage, scale: Scale): FoundPlan[] => readPlan(page.lines, page.geo.texts, scale).plans
export const ratioOf = (scale: Pick<Scale, 'mmPerPt'>) => Math.round((scale.mmPerPt / MM_PER_PT) * 10) / 10

export type BuildOptions = {
  outside: WallType['id']
  inside: WallType['id']
  doorHeight: number
  windowHeight: number
  sill: number
  floor: boolean
  roof: boolean
  schedule: SheetSize[]
}

/** Shift that lays most of the new walls over the ones below. Zero when nothing lines up. */
function alignment(walls: FoundWall[], below: Wall[]): Pt {
  const axis = (i: 0 | 1) => {
    const lines = (list: Array<{ a: Pt; b: Pt }>) => list.filter((row) => Math.abs(unit(sub(row.b, row.a))[i]) < 0.02).map((row) => ({ at: row.a[i], length: wallLength(row) }))
    const mine = lines(walls)
    const theirs = lines(below)
    let best = 0
    let score = 0
    for (const x of mine) for (const y of theirs) {
      const by = y.at - x.at
      const total = mine.reduce((sum, row) => sum + Math.min(row.length, Math.max(0, ...theirs.filter((other) => Math.abs(other.at - row.at - by) < 30).map((other) => other.length))), 0)
      if (total > score + 1 || (Math.abs(total - score) <= 1 && Math.abs(by) < Math.abs(best))) {
        score = total
        best = by
      }
    }
    return score > mine.reduce((sum, row) => sum + row.length, 0) * 0.35 ? Math.round(best * 10) / 10 : 0
  }
  return [axis(0), axis(1)]
}

const shift = (p: Pt, by: Pt): Pt => [Math.round((p[0] + by[0]) * 10) / 10, Math.round((p[1] + by[1]) * 10) / 10]

/** Puts a measured plan on a level of a design, with the page under it. */
export function buildPlan(design: Design, level: string, plan: FoundPlan | null, page: ReadPage, file: string, mmPerPt: number, options: BuildOptions, leftOut: ReadonlySet<string>): { design: Design; drawing: Drawing } {
  const storey = design.levels.find((row) => row.id === level)!
  const index = design.levels.indexOf(storey)
  const found = plan?.walls.filter((wall) => !leftOut.has(wall.id)) ?? []
  const below = index > 0 ? wallsOn(design, design.levels[index - 1].id) : []
  const by: Pt = found.length && below.length ? alignment(found, below) : [0, 0]
  const sizes = new Map(options.schedule.map((row) => [row.tag, row]))

  const walls = found.map((row): Wall => {
    const type = row.external ? options.outside : options.inside
    const wall: Wall = { kind: 'wall', id: row.id, level, type, a: shift(row.a, by), b: shift(row.b, by), height: storey.height, openings: [] }
    // The measured thickness is kept, unless it only differs by drawing tolerance.
    if (Math.abs(wallType(type).thickness - row.thickness) > 3) wall.thickness = Math.round(row.thickness)
    for (const opening of row.openings) {
      const listed = opening.tag ? sizes.get(opening.tag) : undefined
      const height = listed?.heightMm ?? (opening.kind === 'door' ? options.doorHeight : options.windowHeight)
      // Tall windows start lower, so their heads line up with the doors.
      const sill = opening.kind === 'door' ? 0 : listed ? Math.max(0, Math.min(options.sill, options.doorHeight - height)) : options.sill
      const fitted = fitOpening(wall, { kind: opening.kind, at: opening.at, width: opening.width, height, sill, ...(opening.hinge ? { hinge: opening.hinge } : {}), ...(opening.side ? { side: opening.side } : {}) })
      if (fitted) wall.openings.push(fitted)
    }
    return wall
  })
  const items: Item[] = [...walls]
  if (options.floor) for (const points of wallNet(walls).outlines) items.unshift({ kind: 'slab', id: newId(), level, points, thickness: 200 })
  for (const column of plan?.columns ?? []) items.push({ kind: 'column', id: newId(), level, at: shift(column.at, by), width: Math.round(column.width), depth: Math.round(column.depth), height: storey.height, material: 'Concrete' })

  const drawing: Drawing = {
    id: newId(), level, name: file, page: page.number, mmPerPt,
    origin: plan ? shift(plan.origin, by) : [0, Math.round(page.lines.height * mmPerPt)],
    width: page.lines.width, height: page.lines.height,
  }
  let next: Design = {
    ...design,
    items: [...design.items, ...items],
    labels: [...(design.labels ?? []), ...(plan?.rooms ?? []).filter((row) => row.name).map((row) => ({ id: newId(), level, at: shift(row.at, by), name: row.name }))],
    drawings: [...(design.drawings ?? []).filter((row) => row.level !== level), drawing],
  }
  if (options.roof && walls.length) next = applyTool(next, 'add_roof', { shape: 'gable' }, { level, marks: new Map() }).design
  return { design: next, drawing }
}

export const DEFAULTS: BuildOptions = { outside: 'lgs-ext', inside: 'lgs-int', doorHeight: DOOR.height, windowHeight: WINDOW.height, sill: WINDOW.sill, floor: true, roof: false, schedule: [] }

/** A stretch of a found wall as a shape on the page, for the preview. The whole wall when no stretch is given. */
export function outlineOnPage(plan: FoundPlan, wall: FoundWall, mmPerPt: number, from = -wall.thickness / 2, to = wallLength(wall) + wall.thickness / 2): Pt[] {
  const half = wall.thickness / 2
  return [onWall(wall, from, -half), onWall(wall, to, -half), onWall(wall, to, half), onWall(wall, from, half)].map((q): Pt => [(q[0] - plan.origin[0]) / mmPerPt, (plan.origin[1] - q[1]) / mmPerPt])
}
