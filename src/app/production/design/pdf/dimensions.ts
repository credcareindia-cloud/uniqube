import type { GeoDimension } from '@/studio/lib/geometryCore'
import type { Pt } from '../model'
import type { Line, PageLines } from './lines'

/**
 * Finds the drawing's scale by trying each likely one against every written dimension, and keeps the one
 * most of them agree with. The dimension and extension lines it matched are then known, so they are not
 * mistaken for walls.
 */
export type Measured = { value: number; /** Length on the page, points. */ length: number; a: Pt; b: Pt }
export type Scale = {
  mmPerPt: number
  label: string
  /** Written dimensions that agree, out of those that sit on a line. */
  agree: number
  total: number
  /** Largest gap between a written dimension that agrees and its drawn length, mm. */
  worst: number
  measured: Measured[]
  /** Dimension lines, ticks and extension lines. */
  drafting: Set<Line>
}

const MM = 25.4 / 72
const RATIOS = [1, 2, 5, 10, 20, 25, 30, 40, 50, 60, 75, 80, 100, 120, 125, 150, 200, 250, 300, 400, 500, 1000]
const FEET: Array<[number, string]> = [[12, '1" = 1\''], [16, '3/4" = 1\''], [24, '1/2" = 1\''], [32, '3/8" = 1\''], [48, '1/4" = 1\''], [64, '3/16" = 1\''], [96, '1/8" = 1\''], [128, '3/32" = 1\''], [192, '1/16" = 1\'']]

type Pair = { l: number; r: number; length: number; centred: boolean }
type Band = { offset: number; pieces: Line[]; marks: number[]; pairs: Pair[]; weight: number }
type Entry = { dim: GeoDimension; bands: Band[] }

const parallel = (line: Line, ux: number, uy: number) => Math.abs((line.b[0] - line.a[0]) * uy - (line.b[1] - line.a[1]) * ux) <= 0.02 * Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1])

function bandsFor(dim: GeoDimension, lines: Line[]): Band[] {
  const ux = Math.cos(dim.angle)
  const uy = Math.sin(dim.angle)
  const reach = Math.max(dim.h * 3.2, 10)
  const along = (p: Pt) => (p[0] - dim.x) * ux + (p[1] - dim.y) * uy
  const across = (p: Pt) => -(p[0] - dim.x) * uy + (p[1] - dim.y) * ux
  const near: Array<{ line: Line; s: number; e: number; offset: number }> = []
  for (const line of lines) {
    const offset = (across(line.a) + across(line.b)) / 2
    if (Math.abs(offset) > reach || !parallel(line, ux, uy)) continue
    const [s, e] = [along(line.a), along(line.b)].sort((x, y) => x - y)
    if (e - s > 1) near.push({ line, s, e, offset })
  }
  near.sort((x, y) => x.offset - y.offset)
  const groups: Array<typeof near> = []
  for (const row of near) {
    const last = groups[groups.length - 1]
    if (last && row.offset - last[0].offset < 0.6) last.push(row)
    else groups.push([row])
  }
  const gap = Math.max(dim.w * 1.7, 6)
  return groups.flatMap((group): Band[] => {
    // The stretch of line the text sits on, joined across the break some styles leave for the text.
    group.sort((x, y) => x.s - y.s)
    let stretch: typeof group = []
    let end = -Infinity
    let best: typeof group = []
    const covers = (list: typeof group) => list.length > 0 && list[0].s < dim.w * 0.6 && Math.max(...list.map((row) => row.e)) > -dim.w * 0.6
    for (const row of [...group, null]) {
      if (!row || row.s - end > gap) {
        if (covers(stretch)) best = stretch
        stretch = []
      }
      if (row) {
        stretch.push(row)
        end = Math.max(row.e, stretch.length > 1 ? end : row.e)
      }
    }
    if (!best.length) return []
    const [lo, hi] = [best[0].s, Math.max(...best.map((row) => row.e))]
    const offset = best[0].offset
    const found = best.flatMap((row) => [row.s, row.e])
    for (const line of lines) {
      const [p, q] = [across(line.a) - offset, across(line.b) - offset]
      if (Math.min(p, q) > 0.8 || Math.max(p, q) < -0.8 || Math.abs(p - q) < 0.5) continue
      const at = along(line.a) + (along(line.b) - along(line.a)) * Math.min(1, Math.max(0, p / (p - q)))
      if (at > lo - 1 && at < hi + 1) found.push(at)
    }
    found.sort((x, y) => x - y)
    const marks = found.filter((at, i) => !i || at - found[i - 1] > 0.05)
    const lefts = marks.filter((at) => at < 0).slice(-8)
    const rights = marks.filter((at) => at > 0).slice(0, 8)
    const pairs = lefts.flatMap((l) => rights.map((r): Pair => ({ l, r, length: r - l, centred: Math.abs(l + r) < Math.max(3, (r - l) * 0.12) }))).filter((pair) => pair.length > 3)
    return pairs.length ? [{ offset, pieces: best.map((row) => row.line), marks, pairs, weight: Math.min(...best.map((row) => row.line.weight)) }] : []
  })
}

const slack = (length: number) => 0.2 + length * 0.0015

/** The pair on one dimension that fits a scale, taking the line nearest its text. */
function fit(entry: Entry, mmPerPt: number): { band: Band; pair: Pair } | null {
  const want = entry.dim.valueMm / mmPerPt
  let best: { band: Band; pair: Pair; cost: number } | null = null
  for (const band of entry.bands) {
    for (const pair of band.pairs) {
      const off = Math.abs(pair.length - want)
      if (off > slack(want)) continue
      const cost = Math.abs(band.offset) + off * 4 + (pair.centred ? 0 : 6)
      if (!best || cost < best.cost) best = { band, pair, cost }
    }
  }
  return best
}

export function readScales(page: PageLines, dimensions: GeoDimension[]): Scale[] {
  const lines = page.lines.filter((line) => !line.dashed)
  const entries = dimensions
    .slice(0, 500)
    .map((dim): Entry => ({ dim, bands: bandsFor(dim, lines) }))
    .filter((entry) => entry.bands.length)
  if (!entries.length) return []

  const tries = new Map<number, string>()
  for (const ratio of RATIOS) tries.set(ratio * MM, `1:${ratio}`)
  for (const [ratio, label] of FEET) tries.set(ratio * MM, label)
  const own = entries.flatMap((entry) => entry.bands.flatMap((band) => band.pairs.filter((pair) => pair.centred && pair.length > 25).map((pair) => entry.dim.valueMm / pair.length))).sort((x, y) => x - y)
  let last = 0
  for (const mmPerPt of own) {
    if (mmPerPt < last * 1.002 || [...tries.keys()].some((known) => Math.abs(known - mmPerPt) < known * 0.002)) continue
    last = mmPerPt
    tries.set(mmPerPt, `about 1:${Math.round(mmPerPt / MM)}`)
    if (tries.size > 600) break
  }
  const rated = [...tries].map(([mmPerPt, label]) => {
    let score = 0
    for (const entry of entries) {
      const found = fit(entry, mmPerPt)
      // Short dimensions fit many scales by luck, so they say little.
      if (found) score += (found.pair.centred ? 1 : 0.35) * Math.min(1, found.pair.length / 30)
    }
    return { mmPerPt, label, score: score * (label.startsWith('about') ? 0.8 : 1) }
  })
  rated.sort((x, y) => y.score - x.score)
  const top = rated.filter((row) => row.score > 0.5 && row.score > rated[0].score * 0.35).slice(0, 3)
  return top.map((row) => describe(row.mmPerPt, row.label, entries, lines))
}

/** A scale the user or a note on the sheet gave, checked against the written dimensions. */
export function checkScale(page: PageLines, dimensions: GeoDimension[], mmPerPt: number): Scale {
  const lines = page.lines.filter((line) => !line.dashed)
  const entries = dimensions.slice(0, 500).map((dim): Entry => ({ dim, bands: bandsFor(dim, lines) })).filter((entry) => entry.bands.length)
  const ratio = mmPerPt / MM
  return { ...describe(mmPerPt, `1:${Math.round(ratio * 10) / 10}`, entries, lines), mmPerPt }
}

function describe(start: number, label: string, entries: Entry[], lines: Line[]): Scale {
  let mmPerPt = start
  let found = entries.flatMap((entry) => {
    const match = fit(entry, mmPerPt)
    return match ? [{ entry, ...match }] : []
  })
  const long = found.filter((row) => row.pair.length > 40)
  if (long.length) {
    const fitted = long.reduce((sum, row) => sum + row.entry.dim.valueMm, 0) / long.reduce((sum, row) => sum + row.pair.length, 0)
    // Printed "fit to page", the sheet is slightly off its named scale; the dimensions are right.
    if (label.startsWith('about') || Math.abs(fitted / start - 1) > 0.0012) {
      mmPerPt = fitted
      found = entries.flatMap((entry) => {
        const match = fit(entry, mmPerPt)
        return match ? [{ entry, ...match }] : []
      })
    }
  }

  const drafting = new Set<Line>()
  const measured = found.map(({ entry, band, pair }): Measured => {
    const { dim } = entry
    const ux = Math.cos(dim.angle)
    const uy = Math.sin(dim.angle)
    const place = (at: number): Pt => [dim.x + ux * at - uy * band.offset, dim.y + uy * at + ux * band.offset]
    return { value: dim.valueMm, length: pair.length, a: place(pair.l), b: place(pair.r) }
  })
  found.forEach(({ band }) => band.pieces.forEach((line) => drafting.add(line)))
  const ends = found.flatMap(({ band }, i) => [measured[i].a, measured[i].b].map((p) => ({ p, ux: Math.cos(found[i].entry.dim.angle), uy: Math.sin(found[i].entry.dim.angle), weight: Math.max(band.weight, 0.05) })))
  for (const line of lines) {
    if (drafting.has(line)) continue
    for (const { p, ux, uy, weight } of ends) {
      const s = -(line.a[0] - p[0]) * uy + (line.a[1] - p[1]) * ux
      const e = -(line.b[0] - p[0]) * uy + (line.b[1] - p[1]) * ux
      const [low, high] = s < e ? [s, e] : [e, s]
      // It reaches the dimension line and stops just past it.
      if (low > 1 || high < -1 || high - low < 1 || Math.min(-low, high) > 9) continue
      if (line.weight > weight * 1.7 + 0.05) continue
      // A long line that ends at a dimension is more likely the wall it measures.
      if ((high - low) * mmPerPt > 5000) continue
      const at = Math.min(1, Math.max(0, s / (s - e)))
      if (Math.abs((line.a[0] + (line.b[0] - line.a[0]) * at - p[0]) * ux + (line.a[1] + (line.b[1] - line.a[1]) * at - p[1]) * uy) > 0.8) continue
      drafting.add(line)
      break
    }
  }
  return { mmPerPt, label, agree: found.length, total: entries.length, worst: Math.max(0, ...found.map((row) => Math.abs(row.pair.length * mmPerPt - row.entry.dim.valueMm))), measured, drafting }
}
