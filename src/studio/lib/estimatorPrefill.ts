/**
 * Prefill estimator fields from reliable project, request, and drawing sources.
 * Assumed usual values stay marked assumed. Stated and measured areas stay distinct.
 */
import type { GeoText } from './geometryCore'
import type { JobInputs, ProjectContext } from '../types'

/** Used until someone types a value in Settings. They are written into Settings, so nothing is hidden. */
export const ASSUMED: Array<{ key: keyof JobInputs; field: string; label: string; value: number; unit: string }> = [
  { key: 'doorHeightMm', field: 'doorHeight', label: 'Door height', value: 2100, unit: 'mm' },
  { key: 'windowHeightMm', field: 'windowHeight', label: 'Window height', value: 1200, unit: 'mm' },
  { key: 'plinthAboveNglMm', field: 'plinth', label: 'Plinth', value: 450, unit: 'mm' },
  { key: 'soilBearingKpa', field: 'soil', label: 'Soil bearing', value: 150, unit: 'kPa' },
  { key: 'lineLoadKnM', field: 'lineLoad', label: 'Wall load per floor', value: 40, unit: 'kN/m' },
  { key: 'coolingWm2', field: 'cooling', label: 'Cooling', value: 180, unit: 'W/m²' },
]

export type InputSourceKind = 'typed' | 'request' | 'project' | 'drawing' | 'measured' | 'assumed' | 'accepted'

export interface InputSource {
  kind: InputSourceKind
  label: string
}

export interface DrawingFacts {
  client: string | null
  clientLabel: string | null
  location: string | null
  locationLabel: string | null
  buildingName: string | null
  buildingLabel: string | null
  statedGfaM2: number | null
  statedGfaText: string | null
  statedGfaSheet: string | null
  statedGfaUncertain: boolean
  statedGfaCandidates: Array<{ m2: number; text: string; sheet: string }>
  floorHeightMm: number | null
  floorHeightNote: string | null
  storeys: number | null
  floorPlans: Array<{ name: string; pageNumber: number; sheet: string; statedGfaM2: number | null }>
  doorHeightsMm: number[]
  windowHeightsMm: number[]
  scheduleSheet: string | null
  statedScale: string | null
  sheets: string[]
}

export interface SheetFact {
  drawingNo: string | null
  title: string | null
  project: string[]
  levels: Array<{ label: string; mm: number }>
  statedAreas: Array<{ text: string; m2: number }>
  texts: Array<Pick<GeoText, 'text' | 'x' | 'y' | 'w' | 'h'> | { text: string }>
  schedule: Array<{ tag: string; kind: string; heightMm: number | null }>
  pageNumber: number
  fileName: string
  scaleNotes?: string[]
}

export interface ProjectPrefillMeta {
  client?: string | null
  location?: string | null
  name?: string | null
}

export interface EssentialItem {
  id: string
  title: string
  detail: string
  field?: string
  action?: 'client' | 'scale' | 'gfa' | 'assumed' | 'commercials' | 'rates' | 'location' | 'floors'
}

const LABEL = /^(DATE|REV\.?|SCALE|DRAWING TITLE|DRAWING NO\.?|DRAWN|CHECKED|APPROVED|STATUS|INT\. REV\.?|PROJECT|CLIENT|CONSULTANT|COPYRIGHT.*|SUPPLIER.*|KEY PLAN.*|No\.|REVISION DETAILS)$/i
const PLACE = /\b(ISLAND|CITY|EMIRATE|DUBAI|SHARJAH|ABU DHABI|AJMAN|FUJAIRAH|RAS AL KHAIMAH|UMM AL QUWAIN)\b/i
const STUDIO_HEIGHTS = new Set([0, 3000, 3500, 3600])
const BUILT_UP = /\b(BUILT[- ]?UP(?:\s+AREA)?|GROSS FLOOR(?:\s+AREA)?|GROSS AREA|\bGFA\b)\b/i

const emptyFacts = (): DrawingFacts => ({
  client: null,
  clientLabel: null,
  location: null,
  locationLabel: null,
  buildingName: null,
  buildingLabel: null,
  statedGfaM2: null,
  statedGfaText: null,
  statedGfaSheet: null,
  statedGfaUncertain: false,
  statedGfaCandidates: [],
  floorHeightMm: null,
  floorHeightNote: null,
  storeys: null,
  floorPlans: [],
  doorHeightsMm: [],
  windowHeightsMm: [],
  scheduleSheet: null,
  statedScale: null,
  sheets: [],
})

const clean = (value: string) => value.replace(/\s+/g, ' ').trim()

function sheetName(sheet: SheetFact) {
  return sheet.drawingNo || `${sheet.fileName}, page ${sheet.pageNumber}`
}

function textsOf(sheet: SheetFact) {
  return sheet.texts.map((item) => clean(item.text)).filter(Boolean)
}

function nearbyValue(label: { text: string; x?: number; y?: number }, texts: SheetFact['texts']) {
  const positioned = texts.filter((item): item is Pick<GeoText, 'text' | 'x' | 'y' | 'w' | 'h'> => 'x' in item && 'y' in item)
  if (!positioned.length || label.x == null || label.y == null) return null
  let best: { text: string; dist: number } | null = null
  for (const item of positioned) {
    const text = clean(item.text)
    if (!text || LABEL.test(text) || text === clean(label.text)) continue
    const dy = item.y - label.y
    const dx = item.x - label.x
    if (dy < -8 || dy > 90 || dx < -20 || dx > 260) continue
    const dist = Math.hypot(Math.max(dx, 0), dy * 1.2)
    if (!best || dist < best.dist) best = { text, dist }
  }
  return best?.text ?? null
}

function clientFromSheet(sheet: SheetFact): string | null {
  const positioned = sheet.texts.filter((item): item is Pick<GeoText, 'text' | 'x' | 'y' | 'w' | 'h'> => 'x' in item && 'y' in item)
  const label = positioned.find((item) => /^CLIENT:?$/i.test(clean(item.text)))
  if (label) {
    const value = nearbyValue(label, sheet.texts)
    if (value && !LABEL.test(value) && value.length > 2) return value
  }
  const lines = textsOf(sheet)
  const index = lines.findIndex((line) => /^CLIENT:?$/i.test(line))
  if (index < 0) return null
  for (const line of lines.slice(index + 1, index + 6)) {
    if (LABEL.test(line) || /^PROJECT NAME/i.test(line) || /^DRAWING/i.test(line)) continue
    if (line.length > 3 && !/^\d/.test(line)) return line
  }
  return null
}

function titleLines(sheet: SheetFact) {
  return [...sheet.project.map(clean), ...textsOf(sheet)].filter((line) => {
    if (!line || LABEL.test(line) || line.length < 3 || line.length > 60) return false
    if (/^\d/.test(line) || /^(1\s*:\s*\d+|NTS|A\d{3}|COVER|GROUND FLOOR|ROOF PLAN)/i.test(line)) return false
    if (/COPYRIGHT|PRECEDENCE|CONSENT|DIMENSION/i.test(line)) return false
    return true
  })
}

function locationFromLines(lines: string[]) {
  return lines.find((line) => PLACE.test(line) && !/CLIENT|PROJECT NAME|RESORT AND/i.test(line)) ?? null
}

function buildingFromLines(lines: string[], location: string | null) {
  return lines.find((line) => line !== location && /BUILDING|VILLA|WAREHOUSE|OFFICE|ACCOMMODATION|ADMIN/i.test(line) && !PLACE.test(line)) ?? null
}

function statedAreasFromSheet(sheet: SheetFact) {
  const fromSummary = sheet.statedAreas.filter((area) => BUILT_UP.test(area.text) && area.m2 > 0)
  if (fromSummary.length) return fromSummary
  const found: Array<{ text: string; m2: number }> = []
  for (const line of textsOf(sheet)) {
    const match = line.match(/(BUILT[- ]?UP(?:\s+AREA)?|GROSS FLOOR(?:\s+AREA)?|GROSS AREA|\bGFA\b)\s*[=:]?\s*([\d,.]+)\s*(m\s*[²2]|sqm)?/i)
    if (!match) continue
    const m2 = Number(match[2].replace(/,/g, ''))
    if (m2 > 0) found.push({ text: line, m2 })
  }
  return found
}

const FLOOR_PLAN = /\b(GROUND|FIRST|SECOND|THIRD|FOURTH|FIFTH|1ST|2ND|3RD|4TH|5TH)\s+FLOOR\s+PLAN\b/i
const LEVEL_NAME = /^(GROUND FLOOR|FIRST FLOOR|SECOND FLOOR|THIRD FLOOR|1ST FLOOR|2ND FLOOR|3RD FLOOR|ROOF(?: FLOOR)?|PARAPET)$/i

function floorPlanName(text: string) {
  const match = text.match(FLOOR_PLAN)
  if (!match) return null
  const key = match[1].toUpperCase()
  if (key === 'GROUND') return 'Ground floor'
  if (key === 'FIRST' || key === '1ST') return 'First floor'
  if (key === 'SECOND' || key === '2ND') return 'Second floor'
  if (key === 'THIRD' || key === '3RD') return 'Third floor'
  if (key === 'FOURTH' || key === '4TH') return 'Fourth floor'
  if (key === 'FIFTH' || key === '5TH') return 'Fifth floor'
  return null
}

function occupiedLevelName(label: string) {
  const value = label.trim().toUpperCase()
  if (value === 'GROUND FLOOR') return 'Ground floor'
  if (value === 'FIRST FLOOR' || value === '1ST FLOOR') return 'First floor'
  if (value === 'SECOND FLOOR' || value === '2ND FLOOR') return 'Second floor'
  if (value === 'THIRD FLOOR' || value === '3RD FLOOR') return 'Third floor'
  return null
}

function floorPlansFromSheet(sheet: SheetFact) {
  const found: Array<{ name: string; pageNumber: number; sheet: string; statedGfaM2: number | null }> = []
  const haystack = [sheet.title ?? '', ...textsOf(sheet)]
  for (const line of haystack) {
    const name = floorPlanName(line)
    if (!name || found.some((item) => item.name === name)) continue
    const stated = statedAreasFromSheet(sheet)[0]
    found.push({ name, pageNumber: sheet.pageNumber, sheet: sheetName(sheet), statedGfaM2: stated?.m2 ?? null })
  }
  return found
}

function levelsFromSheet(sheet: SheetFact) {
  if (sheet.levels.length) return sheet.levels
  const lines = textsOf(sheet)
  const levels: Array<{ label: string; mm: number }> = []
  for (let i = 0; i < lines.length; i++) {
    const joined = lines[i].match(/^(GROUND FLOOR|FIRST FLOOR|SECOND FLOOR|THIRD FLOOR|1ST FLOOR|2ND FLOOR|3RD FLOOR|ROOF(?: FLOOR)?|PARAPET)\s*\+?\s*([+-]?\d{1,6}(?:\.\d+)?)$/i)
    if (joined) {
      levels.push({ label: joined[1], mm: Math.round(Number(joined[2])) })
      continue
    }
    if (!LEVEL_NAME.test(lines[i])) continue
    const next = lines[i + 1]
    if (!next || !/^[+-]?\d{1,6}(?:\.\d+)?$/.test(next)) continue
    levels.push({ label: lines[i], mm: Math.round(Number(next)) })
  }
  return levels
}

function floorHeightFromLevels(levels: Array<{ label: string; mm: number }>) {
  const ground = levels.find((level) => /GROUND/i.test(level.label))
  const first = levels.find((level) => /FIRST|1ST/i.test(level.label))
  const roof = levels.find((level) => /^ROOF(?: FLOOR)?$/i.test(level.label))
  if (ground && first && first.mm - ground.mm >= 2000 && first.mm - ground.mm <= 12000) {
    return { mm: first.mm - ground.mm, note: `${ground.label} ${ground.mm} to ${first.label} ${first.mm}` }
  }
  if (ground && roof && roof.mm - ground.mm >= 2000 && roof.mm - ground.mm <= 12000) {
    return { mm: roof.mm - ground.mm, note: `${ground.label} ${ground.mm} to ${roof.label} ${roof.mm}` }
  }
  return null
}

function uniqueHeights(values: Array<number | null | undefined>) {
  return [...new Set(values.filter((value): value is number => typeof value === 'number' && value >= 600 && value <= 6000))].sort((a, b) => a - b)
}

/** Merge sheet readings into one set of drawing facts. Conflicting stated areas stay uncertain. */
export function mergeSheetFacts(sheets: SheetFact[]): DrawingFacts {
  const facts = emptyFacts()
  if (!sheets.length) return facts
  facts.sheets = sheets.map(sheetName)
  const lineCounts = new Map<string, number>()
  for (const sheet of sheets) {
    for (const line of titleLines(sheet)) lineCounts.set(line, (lineCounts.get(line) ?? 0) + 1)
    const client = clientFromSheet(sheet)
    if (client && !facts.client) {
      facts.client = client
      facts.clientLabel = `Drawing title block on ${sheetName(sheet)}`
    }
    const scale = (sheet.scaleNotes ?? []).find((note) => /^1\s*:\s*\d+/.test(note))
      ?? textsOf(sheet).find((note) => /^1\s*:\s*\d+/.test(note))
    if (scale && !facts.statedScale) facts.statedScale = scale.replace(/\s+/g, '')
  }
  const repeated = [...lineCounts.entries()].filter(([, count]) => count >= Math.min(2, sheets.length)).map(([line]) => line)
  const pool = repeated.length ? repeated : [...lineCounts.keys()]
  const location = locationFromLines(pool)
  if (location) {
    facts.location = location
    facts.locationLabel = 'Drawing title block'
  }
  const building = buildingFromLines(pool, location)
  if (building) {
    facts.buildingName = building
    facts.buildingLabel = 'Drawing title block'
  }

  const stated = sheets.flatMap((sheet) => statedAreasFromSheet(sheet).map((area) => ({ m2: Math.round(area.m2 * 100) / 100, text: area.text, sheet: sheetName(sheet) })))
  facts.statedGfaCandidates = stated.filter((area, index) => stated.findIndex((other) => other.m2 === area.m2 && other.sheet === area.sheet) === index)
  const uniqueStated = [...new Set(stated.map((area) => area.m2))]
  if (uniqueStated.length === 1) {
    facts.statedGfaM2 = uniqueStated[0]
    facts.statedGfaText = stated[0].text
    facts.statedGfaSheet = stated[0].sheet
  } else if (uniqueStated.length > 1) {
    facts.statedGfaUncertain = true
    facts.statedGfaText = stated.map((area) => `${area.m2} m² on ${area.sheet}`).join('; ')
  }

  const heights = sheets.map((sheet) => floorHeightFromLevels(levelsFromSheet(sheet))).filter((item): item is { mm: number; note: string } => Boolean(item))
  const uniqueHeightsMm = [...new Set(heights.map((item) => item.mm))]
  if (uniqueHeightsMm.length === 1) {
    facts.floorHeightMm = uniqueHeightsMm[0]
    facts.floorHeightNote = heights[0].note
  }

  facts.floorPlans = sheets.flatMap(floorPlansFromSheet).filter((plan, index, all) => all.findIndex((other) => other.name === plan.name) === index)
  const planStoreys = facts.floorPlans.length
  const levelStoreys = new Set(sheets.flatMap((sheet) => levelsFromSheet(sheet).map((level) => occupiedLevelName(level.label)).filter((label) => label != null))).size
  const storeys = Math.max(planStoreys, levelStoreys)
  if (storeys) facts.storeys = storeys

  const doors = uniqueHeights(sheets.flatMap((sheet) => sheet.schedule.filter((row) => row.kind === 'door').map((row) => row.heightMm)))
  const windows = uniqueHeights(sheets.flatMap((sheet) => sheet.schedule.filter((row) => row.kind === 'window').map((row) => row.heightMm)))
  facts.doorHeightsMm = doors
  facts.windowHeightsMm = windows
  const scheduleSheet = sheets.find((sheet) => sheet.schedule.length)
  if (scheduleSheet) facts.scheduleSheet = sheetName(scheduleSheet)
  return facts
}

export function factsFromPlainPages(pages: Array<{ pageNumber: number; fileName: string; text: string; drawingNo?: string | null; title?: string | null }>): DrawingFacts {
  return mergeSheetFacts(pages.map((page) => ({
    drawingNo: page.drawingNo ?? null,
    title: page.title ?? null,
    project: [],
    levels: [],
    statedAreas: [],
    texts: page.text.split(/\n+/).map((text) => ({ text })),
    schedule: [],
    pageNumber: page.pageNumber,
    fileName: page.fileName,
  })))
}

export function sourceOf(ctx: ProjectContext, key: string): InputSource | null {
  return ctx.inputSources?.[key] ?? null
}

export function isTyped(ctx: ProjectContext, key: string) {
  return sourceOf(ctx, key)?.kind === 'typed'
}

export function isStudioDefaultHeight(heightMm: number) {
  return STUDIO_HEIGHTS.has(heightMm)
}

function mark(sources: Record<string, InputSource>, key: string, source: InputSource) {
  sources[key] = source
}

function assumedValue(key: keyof JobInputs) {
  return ASSUMED.find((item) => item.key === key)?.value ?? null
}

/** Apply reliable prefills. Typed values stay. Stated GFA is recorded, not written over a measured footprint. */
export function applyEstimatorPrefill(ctx: ProjectContext, facts: DrawingFacts | null, meta: ProjectPrefillMeta = {}): ProjectContext {
  const sources = { ...(ctx.inputSources ?? {}) }
  const next: ProjectContext = {
    ...ctx,
    jobInputs: { ...(ctx.jobInputs as JobInputs) },
    floors: ctx.floors.map((floor) => ({ ...floor })),
    inputSources: sources,
    drawingFacts: facts,
  }

  const requestClient = clean(meta.client ?? '')
  if (!next.client.trim() && requestClient && !isTyped(ctx, 'client')) {
    next.client = requestClient
    mark(sources, 'client', { kind: 'request', label: 'Quote request client name' })
  } else if (!next.client.trim() && facts?.client && !isTyped(ctx, 'client')) {
    next.client = facts.client
    mark(sources, 'client', { kind: 'drawing', label: facts.clientLabel ?? 'Drawing title block' })
  } else if (next.client.trim() && !sources.client) {
    mark(sources, 'client', { kind: 'typed', label: 'Already entered on this estimate' })
  }

  const requestLocation = clean(meta.location ?? '')
  if (!next.location.trim() && requestLocation && !isTyped(ctx, 'location')) {
    next.location = requestLocation
    mark(sources, 'location', { kind: 'project', label: 'Project record' })
  } else if (!next.location.trim() && facts?.location && !isTyped(ctx, 'location')) {
    next.location = facts.location
    mark(sources, 'location', { kind: 'drawing', label: facts.locationLabel ?? 'Drawing title block' })
  }

  if (!next.description.trim() && facts?.buildingName) {
    next.description = facts.buildingName
    mark(sources, 'description', { kind: 'drawing', label: facts.buildingLabel ?? 'Drawing title block' })
  }

  if (facts?.floorHeightMm && !isTyped(ctx, 'floorHeight')) {
    const floors = next.floors.filter((floor) => floor.level >= 1)
    const canReplace = floors.every((floor) => isStudioDefaultHeight(floor.heightMm) || sourceOf(ctx, 'floorHeight')?.kind === 'drawing' || sourceOf(ctx, 'floorHeight')?.kind === 'assumed')
    if (canReplace) {
      next.floors = next.floors.map((floor) => (floor.level >= 1 ? { ...floor, heightMm: facts.floorHeightMm! } : floor))
      mark(sources, 'floorHeight', { kind: 'drawing', label: facts.floorHeightNote ? `Elevation levels: ${facts.floorHeightNote}` : 'Drawing levels' })
    }
  } else if (next.floors.some((floor) => floor.level >= 1 && isStudioDefaultHeight(floor.heightMm)) && !sources.floorHeight) {
    mark(sources, 'floorHeight', { kind: 'assumed', label: 'Studio default floor height, not taken from the drawing' })
  }

  const job = next.jobInputs as JobInputs
  if (facts?.doorHeightsMm.length === 1 && (job.doorHeightMm == null || job.doorHeightMm === assumedValue('doorHeightMm') || sourceOf(ctx, 'doorHeightMm')?.kind === 'assumed') && !isTyped(ctx, 'doorHeightMm')) {
    job.doorHeightMm = facts.doorHeightsMm[0]
    mark(sources, 'doorHeightMm', { kind: 'drawing', label: `Door schedule on ${facts.scheduleSheet ?? 'the drawing'}` })
  }
  if (facts?.windowHeightsMm.length === 1 && (job.windowHeightMm == null || job.windowHeightMm === assumedValue('windowHeightMm') || sourceOf(ctx, 'windowHeightMm')?.kind === 'assumed') && !isTyped(ctx, 'windowHeightMm')) {
    job.windowHeightMm = facts.windowHeightsMm[0]
    mark(sources, 'windowHeightMm', { kind: 'drawing', label: `Window schedule on ${facts.scheduleSheet ?? 'the drawing'}` })
  }

  return next
}

/** Usual figures for empty engine inputs. They stay assumed until a person reviews them. */
export function fillAssumedInputs(ctx: ProjectContext): { ctx: ProjectContext; assumed: string[] } {
  const sources = { ...(ctx.inputSources ?? {}) }
  const job = { ...(ctx.jobInputs as JobInputs) }
  const assumed = new Set<string>()
  for (const item of ASSUMED) {
    const current = job[item.key]
    const source = sources[item.key]
    if (current == null) {
      ;(job as unknown as Record<string, number>)[item.key] = item.value
      sources[item.key] = { kind: 'assumed', label: `Usual ${item.label.toLowerCase()} ${item.value} ${item.unit}, not taken from a drawing or report` }
      assumed.add(item.key)
      continue
    }
    if (source?.kind === 'typed' || source?.kind === 'drawing' || source?.kind === 'accepted' || source?.kind === 'request' || source?.kind === 'project') continue
    if (current === item.value) {
      sources[item.key] = source ?? { kind: 'assumed', label: `Usual ${item.label.toLowerCase()} ${item.value} ${item.unit}, not taken from a drawing or report` }
      assumed.add(item.key)
    }
  }
  const floors = ctx.floors.map((floor) => {
    if (floor.level < 1) return floor
    if (floor.heightMm > 0) return floor
    return { ...floor, heightMm: 3600 }
  })
  if (floors.some((floor, i) => floor.heightMm !== ctx.floors[i]?.heightMm) && !sources.floorHeight) {
    sources.floorHeight = { kind: 'assumed', label: 'Usual floor height 3600 mm, not taken from the drawing' }
  }
  return {
    ctx: {
      ...ctx,
      jobInputs: job,
      floors,
      inputSources: sources,
      measured: ctx.measured ? { ...ctx.measured, assumed: [...assumed] } : ctx.measured,
    },
    assumed: [...assumed],
  }
}

export function measuredGfa(ctx: ProjectContext) {
  const levels = ctx.floors.filter((floor) => floor.level >= 1).length
  return (ctx.measured?.footprintM2 ?? 0) * Math.max(1, ctx.measured?.storeys ?? (levels || 1))
}

export function typedGfa(ctx: ProjectContext) {
  return ctx.floors.reduce((sum, floor) => sum + (floor.areaM2 ?? 0), 0)
}

export function estimateStoreys(ctx: ProjectContext) {
  return Math.max(1, ctx.floors.filter((floor) => floor.level >= 1).length)
}

export function sourceStoreys(ctx: ProjectContext) {
  return ctx.drawingFacts?.storeys && ctx.drawingFacts.storeys > 0 ? ctx.drawingFacts.storeys : null
}

export function scopeNeedsReconcile(ctx: ProjectContext) {
  const source = sourceStoreys(ctx)
  if (!source) return false
  if (!ctx.floorScope) return true
  if (ctx.floorScope === 'limited') return false
  return estimateStoreys(ctx) !== source || (ctx.measured?.storeys != null && ctx.measured.storeys !== source)
}

export function buildingCostLabel(ctx: ProjectContext) {
  if (scopeNeedsReconcile(ctx) || ctx.floorScope === 'limited' || (sourceStoreys(ctx) != null && ctx.measured?.storeys != null && ctx.measured.storeys !== sourceStoreys(ctx))) {
    return ctx.floorScope === 'limited' ? 'Limited scope, cost' : 'Measured scope, cost'
  }
  return 'Whole building, cost'
}

export function applyFloorScope(ctx: ProjectContext, choice: 'source' | 'limited'): ProjectContext {
  const source = sourceStoreys(ctx)
  const sources = { ...(ctx.inputSources ?? {}) }
  if (choice === 'limited') {
    sources.floors = { kind: 'typed', label: `Limited scope confirmed: ${estimateStoreys(ctx)} floor${estimateStoreys(ctx) === 1 ? '' : 's'} measured, drawings show ${source ?? 'more'} floor plan${source === 1 ? '' : 's'}` }
    return { ...ctx, floorScope: 'limited', inputSources: sources }
  }
  const count = source ?? estimateStoreys(ctx)
  const floors = []
  for (let level = 1; level <= count; level++) {
    const existing = ctx.floors.find((floor) => floor.level === level)
    floors.push(existing ?? { level, name: level === 1 ? 'Ground floor' : level === 2 ? 'First floor' : level === 3 ? 'Second floor' : `Level ${level - 1}`, heightMm: ctx.floors[ctx.floors.length - 1]?.heightMm || 3500 })
  }
  sources.floors = { kind: 'drawing', label: `${count} floor plan${count === 1 ? '' : 's'} on the drawings` }
  return {
    ...ctx,
    floors: [...ctx.floors.filter((floor) => floor.level < 1), ...floors],
    floorScope: 'matched',
    inputSources: sources,
    rerun: ctx.measured ? true : ctx.rerun,
  }
}

export function gfaMismatch(ctx: ProjectContext) {
  const stated = ctx.drawingFacts?.statedGfaM2 ?? 0
  const measured = measuredGfa(ctx)
  if (!(stated > 0) || !(measured > 0)) return false
  return Math.abs(stated - measured) > 0.5
}

export function provenanceRows(ctx: ProjectContext) {
  const rows: Array<{ key: string; label: string; value: string; source: string }> = []
  const add = (key: string, label: string, value: string) => {
    const source = ctx.inputSources?.[key]
    if (!value || !source) return
    rows.push({ key, label, value, source: source.label })
  }
  add('client', 'Client', ctx.client)
  add('location', 'Location', ctx.location)
  add('description', 'Building', ctx.description)
  if (ctx.drawingFacts?.statedGfaM2) {
    rows.push({
      key: 'statedGfa',
      label: 'Stated built-up area',
      value: `${ctx.drawingFacts.statedGfaM2} m²`,
      source: `${ctx.drawingFacts.statedGfaText ?? 'Drawing'} · ${ctx.drawingFacts.statedGfaSheet ?? 'drawing'}`,
    })
  } else if (ctx.drawingFacts?.statedGfaCandidates?.length) {
    for (const candidate of ctx.drawingFacts.statedGfaCandidates) {
      rows.push({
        key: `statedGfa-${candidate.sheet}-${candidate.m2}`,
        label: 'Stated built-up area',
        value: `${candidate.m2} m²`,
        source: `${candidate.text} · ${candidate.sheet}`,
      })
    }
  }
  const measured = measuredGfa(ctx)
  if (measured > 0) {
    rows.push({ key: 'measuredGfa', label: 'Measured footprint', value: `${Math.round(measured * 100) / 100} m²`, source: 'Measured plan outline' })
  }
  if (ctx.drawingFacts?.floorPlans?.length) {
    rows.push({
      key: 'floorPlans',
      label: 'Floor plans on the drawings',
      value: `${ctx.drawingFacts.floorPlans.length} · ${ctx.drawingFacts.floorPlans.map((plan) => plan.name).join(', ')}`,
      source: ctx.drawingFacts.floorPlans.map((plan) => `${plan.sheet}, page ${plan.pageNumber}`).join('; '),
    })
  }
  const height = ctx.floors.find((floor) => floor.level >= 1)?.heightMm
  if (height) add('floorHeight', 'Floor height', `${height} mm`)
  if (ctx.drawingFacts?.doorHeightsMm.length) {
    rows.push({
      key: 'doorSchedule',
      label: 'Door schedule heights',
      value: `${ctx.drawingFacts.doorHeightsMm.join(', ')} mm`,
      source: ctx.drawingFacts.scheduleSheet ? `Door and window schedule on ${ctx.drawingFacts.scheduleSheet}` : 'Door and window schedule',
    })
  }
  if (ctx.drawingFacts?.windowHeightsMm.length) {
    rows.push({
      key: 'windowSchedule',
      label: 'Window schedule heights',
      value: `${ctx.drawingFacts.windowHeightsMm.join(', ')} mm`,
      source: ctx.drawingFacts.scheduleSheet ? `Door and window schedule on ${ctx.drawingFacts.scheduleSheet}` : 'Door and window schedule',
    })
  }
  return rows
}

export function essentialInputs(ctx: ProjectContext, extras: { scaleUnsure?: boolean; scaleLabel?: string | null; documentsReady?: boolean } = {}): EssentialItem[] {
  const items: EssentialItem[] = []
  if (!ctx.client.trim()) {
    items.push({ id: 'client', title: 'Client', detail: 'No client is on the request or drawing. The offer cannot go without it.', field: 'client', action: 'client' })
  }
  if (scopeNeedsReconcile(ctx)) {
    const source = sourceStoreys(ctx) ?? 0
    const current = estimateStoreys(ctx)
    const plans = ctx.drawingFacts?.floorPlans?.map((plan) => plan.name).join(', ')
    items.push({
      id: 'floors',
      title: 'Floor scope',
      detail: source !== current
        ? `The drawings show ${source} occupied floor plan${source === 1 ? '' : 's'}${plans ? ` (${plans})` : ''}. This estimate currently has ${current} floor${current === 1 ? '' : 's'}. Confirm the source scope before treating a one-floor result as the whole building.`
        : `The drawings show ${source} occupied floor plan${source === 1 ? '' : 's'}${plans ? ` (${plans})` : ''}. Confirm that this estimate covers that floor scope.`,
      action: 'floors',
    })
  }
  if (extras.scaleUnsure) {
    items.push({
      id: 'scale',
      title: 'Drawing scale',
      detail: extras.scaleLabel ? `The plan scale is ${extras.scaleLabel}. Confirm that scale before quantities are treated as checked.` : 'The drawing scale is not certain. Confirm it before quantities are treated as checked.',
      action: 'scale',
    })
  }
  if (gfaMismatch(ctx) && !ctx.gfaChoice) {
    items.push({
      id: 'gfa',
      title: 'Built-up area',
      detail: `The drawing states ${ctx.drawingFacts?.statedGfaM2} m² built-up. The measured footprint is ${Math.round(measuredGfa(ctx) * 100) / 100} m². These are not treated as the same figure.`,
      field: 'gfa',
      action: 'gfa',
    })
  } else if (ctx.drawingFacts?.statedGfaUncertain && !ctx.gfaChoice) {
    items.push({
      id: 'gfa',
      title: 'Built-up area',
      detail: `The drawings state more than one built-up area: ${ctx.drawingFacts.statedGfaText}. The measured footprint is ${Math.round(measuredGfa(ctx) * 100) / 100} m². These figures are not treated as the same.`,
      field: 'gfa',
      action: 'gfa',
    })
  }
  const assumed = ASSUMED.filter((item) => ctx.measured?.assumed?.includes(item.key) || ctx.inputSources?.[item.key]?.kind === 'assumed')
  if (assumed.length) {
    const mixedDoors = (ctx.drawingFacts?.doorHeightsMm.length ?? 0) > 1
    const mixedWindows = (ctx.drawingFacts?.windowHeightsMm.length ?? 0) > 1
    items.push({
      id: 'assumed',
      title: 'Usual values still in use',
      detail: `${assumed.map((item) => `${item.label.toLowerCase()} ${item.value} ${item.unit}`).join(', ')}. These are usual figures, not verified project data.${mixedDoors || mixedWindows ? ' Schedule heights stay as drawn; a usual height is only a fallback where a height is missing.' : ''}`,
      action: 'assumed',
    })
  }
  if (!ctx.commercials.commercialsReviewedAt) {
    items.push({ id: 'commercials', title: 'Commercial review', detail: 'Commercial method and percentages are still provisional. Review them in Advanced settings.', field: 'margin', action: 'commercials' })
  }
  if (!ctx.commercials.ratesReviewedAt) {
    items.push({ id: 'rates', title: 'Rate review', detail: 'Steel, site and logistics rates have not been reviewed for this estimate.', action: 'rates' })
  }
  if (extras.documentsReady === false) {
    items.push({ id: 'documents', title: 'Documents', detail: 'Drawings are not ready yet. Measurement waits until a PDF finishes reading.' })
  }
  return items
}

export function applyGfaChoice(ctx: ProjectContext, choice: 'stated' | 'measured', statedM2?: number): ProjectContext {
  const sources = { ...(ctx.inputSources ?? {}) }
  const stated = statedM2 ?? ctx.drawingFacts?.statedGfaM2 ?? 0
  if (choice === 'stated' && stated > 0) {
    const candidate = ctx.drawingFacts?.statedGfaCandidates?.find((item) => item.m2 === stated)
    const floorsAbove = ctx.floors.filter((floor) => floor.level >= 1)
    const count = Math.max(1, floorsAbove.length)
    const each = Math.round((stated / count) * 100) / 100
    sources.gfa = { kind: 'drawing', label: `${candidate?.text ?? ctx.drawingFacts?.statedGfaText ?? 'Stated built-up area'} on ${candidate?.sheet ?? ctx.drawingFacts?.statedGfaSheet ?? 'the drawing'}` }
    return {
      ...ctx,
      gfaChoice: 'stated',
      inputSources: sources,
      floors: ctx.floors.map((floor) => (floor.level >= 1 ? { ...floor, areaM2: each } : floor)),
    }
  }
  sources.gfa = { kind: 'measured', label: 'Measured plan outline, kept distinct from the stated built-up area' }
  return {
    ...ctx,
    gfaChoice: 'measured',
    inputSources: sources,
    floors: ctx.floors.map((floor) => (floor.level >= 1 ? { ...floor, areaM2: undefined } : floor)),
  }
}

export function acceptAssumedInputs(ctx: ProjectContext): ProjectContext {
  const sources = { ...(ctx.inputSources ?? {}) }
  for (const item of ASSUMED) {
    if (sources[item.key]?.kind === 'assumed' || ctx.measured?.assumed?.includes(item.key)) {
      sources[item.key] = { kind: 'accepted', label: `Usual ${item.label.toLowerCase()} accepted for this estimate, still not a verified project figure` }
    }
  }
  return {
    ...ctx,
    inputSources: sources,
    measured: ctx.measured ? { ...ctx.measured, assumed: [] } : ctx.measured,
  }
}

export function markTypedInputs(before: ProjectContext, after: ProjectContext): ProjectContext {
  const sources = { ...(after.inputSources ?? before.inputSources ?? {}) }
  const typed = (key: string, changed: boolean, label: string) => {
    if (changed) sources[key] = { kind: 'typed', label }
  }
  typed('client', before.client !== after.client, 'Entered in Settings')
  typed('location', before.location !== after.location, 'Entered in Settings')
  typed('buildingType', before.buildingType !== after.buildingType, 'Entered in Settings')
  const beforeHeight = before.floors.find((floor) => floor.level >= 1)?.heightMm
  const afterHeight = after.floors.find((floor) => floor.level >= 1)?.heightMm
  typed('floorHeight', beforeHeight !== afterHeight, 'Entered in Settings')
  typed('gfa', typedGfa(before) !== typedGfa(after) && typedGfa(after) > 0, 'Entered in Settings')
  const keys: Array<keyof JobInputs> = ['doorHeightMm', 'windowHeightMm', 'plinthAboveNglMm', 'soilBearingKpa', 'lineLoadKnM', 'coolingWm2']
  for (const key of keys) typed(key, before.jobInputs?.[key] !== after.jobInputs?.[key], 'Entered in Settings')
  const assumed = (after.measured?.assumed ?? []).filter((key) => sources[key]?.kind === 'assumed')
  return { ...after, inputSources: sources, measured: after.measured ? { ...after.measured, assumed } : after.measured }
}

export function normalizeInputSources(value: unknown): Record<string, InputSource> | undefined {
  if (!value || typeof value !== 'object') return undefined
  const out: Record<string, InputSource> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (!item || typeof item !== 'object') continue
    const row = item as Partial<InputSource>
    if (!row.kind || !row.label) continue
    out[key] = { kind: row.kind, label: String(row.label) }
  }
  return Object.keys(out).length ? out : undefined
}

export function normalizeDrawingFacts(value: unknown): DrawingFacts | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<DrawingFacts>
  return {
    ...emptyFacts(),
    ...row,
    doorHeightsMm: Array.isArray(row.doorHeightsMm) ? row.doorHeightsMm.filter((item) => Number.isFinite(item)) : [],
    windowHeightsMm: Array.isArray(row.windowHeightsMm) ? row.windowHeightsMm.filter((item) => Number.isFinite(item)) : [],
    sheets: Array.isArray(row.sheets) ? row.sheets.filter((item) => typeof item === 'string') : [],
    statedGfaUncertain: Boolean(row.statedGfaUncertain),
    statedGfaCandidates: Array.isArray(row.statedGfaCandidates) ? row.statedGfaCandidates.filter((item) => item && Number.isFinite(item.m2)) : [],
    floorPlans: Array.isArray(row.floorPlans) ? row.floorPlans.filter((item) => item && typeof item.name === 'string') : [],
    storeys: Number.isFinite(Number(row.storeys)) && Number(row.storeys) > 0 ? Number(row.storeys) : null,
  }
}
