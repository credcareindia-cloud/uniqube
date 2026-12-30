import type { Pt } from '../model'

/**
 * Everything a PDF page draws, kept with what the estimation reader drops: arcs (door swings),
 * line weight, dashes, fills and layers. Page points, origin top left, y down.
 */
export type Line = { a: Pt; b: Pt; weight: number; dashed: boolean; layer: string }
export type Arc = { centre: Pt; radius: number; from: Pt; to: Pt }
export type Fill = { points: Pt[]; dark: boolean; layer: string }
export type PageLines = { width: number; height: number; lines: Line[]; arcs: Arc[]; fills: Fill[]; images: number }

type Matrix = [number, number, number, number, number, number]
const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]

type Page = {
  getViewport(options: { scale: number }): { width: number; height: number; convertToViewportPoint(x: number, y: number): number[] }
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>
}
type Layers = { getGroup(id: string): { name?: string | null } | null; isVisible(group: unknown): boolean } | null

const MAX_LINES = 120_000

/** 0 is black, 1 is white. Colours arrive as "#rrggbb" or as numbers. */
function brightness(args: unknown): number {
  const list = Array.isArray(args) ? args : [args]
  if (typeof list[0] === 'string') {
    const hex = /^#([0-9a-f]{6})/i.exec(list[0])
    if (!hex) return 0
    const value = parseInt(hex[1], 16)
    return (0.3 * (value >> 16) + 0.59 * ((value >> 8) & 255) + 0.11 * (value & 255)) / 255
  }
  const numbers = list.map(Number).filter(Number.isFinite)
  if (numbers.length < 3) return numbers[0] ?? 0
  const top = Math.max(...numbers) > 1 ? 255 : 1
  return (0.3 * numbers[0] + 0.59 * numbers[1] + 0.11 * numbers[2]) / top
}

export async function readLines(page: Page, OPS: Record<string, number>, layers: Layers = null): Promise<PageLines> {
  const viewport = page.getViewport({ scale: 1 })
  const operators = await page.getOperatorList()
  const lines: Line[] = []
  const fills: Fill[] = []
  const curves: Pt[][] = []
  const seen = new Map<string, Line>()
  let images = 0

  const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const paints = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const pictures = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat])

  type State = { ctm: Matrix; width: number; dashed: boolean; fill: number; stroke: number }
  let state: State = { ctm: [1, 0, 0, 1, 0, 0], width: 1, dashed: false, fill: 0, stroke: 0 }
  const stack: State[] = []
  const marked: Array<{ layer: string; hidden: boolean } | null> = []
  const setDash = (value: unknown) => {
    const dashes = Array.isArray(value) ? value : []
    state = { ...state, dashed: dashes.some((n) => Number(n) > 0) }
  }

  const layerNow = () => {
    let layer = ''
    for (const entry of marked) {
      if (entry?.hidden) return null
      if (entry) layer = entry.layer
    }
    return layer
  }

  const draw = (buffer: ArrayLike<number>, op: number) => {
    const layer = layerNow()
    if (layer === null) return
    const stroked = strokes.has(op)
    const painted = paints.has(op) && state.fill < 0.97
    // A clip path, or white laid over other lines to hide them, draws nothing.
    if ((!stroked || state.stroke > 0.97) && !painted) return
    const { ctm } = state
    const weight = stroked ? state.width * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) : 0
    const view = (x: number, y: number): Pt => {
      const [vx, vy] = viewport.convertToViewportPoint(ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5])
      return [vx, vy]
    }
    const line = (a: Pt, b: Pt) => {
      if (lines.length >= MAX_LINES || Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.2) return
      const ends = [a, b].map((p) => `${Math.round(p[0] * 20)}:${Math.round(p[1] * 20)}`).sort()
      const key = ends.join('|')
      const known = seen.get(key)
      if (known) {
        // Drawn twice, often a fill and then its outline: the heavier one is what shows.
        known.weight = Math.max(known.weight, weight)
        known.dashed &&= stroked && state.dashed
        return
      }
      const row: Line = { a, b, weight, dashed: stroked && state.dashed, layer }
      seen.set(key, row)
      lines.push(row)
    }
    let at: Pt = [0, 0]
    let start: Pt = [0, 0]
    let path: Pt[] = []
    let curve: Pt[] = []
    const endCurve = () => {
      if (curve.length) curves.push(curve)
      curve = []
    }
    const flush = () => {
      endCurve()
      if (painted && path.length > 2) fills.push({ points: path, dark: state.fill < 0.6, layer })
      path = []
    }
    for (let i = 0; i < buffer.length; ) {
      const step = buffer[i++]
      if (step === 0) {
        flush()
        at = start = view(buffer[i++], buffer[i++])
        path = [at]
      } else if (step === 1) {
        endCurve()
        const to = view(buffer[i++], buffer[i++])
        line(at, to)
        at = to
        path.push(to)
      } else if (step === 2 || step === 3) {
        const c1 = view(buffer[i++], buffer[i++])
        const c2 = step === 2 ? view(buffer[i++], buffer[i++]) : c1
        const to = view(buffer[i++], buffer[i++])
        if (!curve.length) curve.push(at)
        for (let k = 1; k <= 6; k++) {
          const t = k / 6
          const u = 1 - t
          const mix = (n: 0 | 1) => (step === 2 ? u * u * u * at[n] + 3 * u * u * t * c1[n] + 3 * u * t * t * c2[n] + t * t * t * to[n] : u * u * at[n] + 2 * u * t * c1[n] + t * t * to[n])
          curve.push([mix(0), mix(1)])
        }
        at = to
        path.push(to)
      } else if (step === 4) {
        line(at, start)
        endCurve()
        at = start
      } else break
    }
    flush()
  }

  for (let i = 0; i < operators.fnArray.length; i++) {
    const fn = operators.fnArray[i]
    const args = operators.argsArray[i] as unknown[] | null
    if (fn === OPS.save) stack.push(state)
    else if (fn === OPS.restore) state = stack.pop() ?? state
    else if (fn === OPS.transform && args?.length === 6) state = { ...state, ctm: mul(state.ctm, args as Matrix) }
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(state)
      const matrix = args?.[0] as ArrayLike<number> | null
      if (matrix?.length === 6) state = { ...state, ctm: mul(state.ctm, Array.from(matrix) as Matrix) }
    } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state
    else if (fn === OPS.setLineWidth) state = { ...state, width: Number(args?.[0]) || 0 }
    else if (fn === OPS.setDash) setDash(args?.[0])
    else if (fn === OPS.setGState) {
      for (const [key, value] of (Array.isArray(args?.[0]) ? args![0] : []) as Array<[string, unknown]>) {
        if (key === 'LW') state = { ...state, width: Number(value) || 0 }
        if (key === 'D') setDash(Array.isArray(value) ? value[0] : null)
      }
    } else if (fn === OPS.setFillRGBColor || fn === OPS.setFillGray) state = { ...state, fill: brightness(args) }
    else if (fn === OPS.setStrokeRGBColor || fn === OPS.setStrokeGray) state = { ...state, stroke: brightness(args) }
    // A hatch or pattern fill: treat as a mid tone, it marks material.
    else if (fn === OPS.setFillColorN) state = { ...state, fill: 0.5 }
    else if (fn === OPS.beginMarkedContent) marked.push(null)
    else if (fn === OPS.beginMarkedContentProps) {
      const props = args?.[1] as { id?: string } | null
      const group = args?.[0] === 'OC' && props?.id ? (layers?.getGroup(props.id) ?? null) : null
      marked.push(group ? { layer: group.name ?? '', hidden: !layers!.isVisible(props) } : null)
    } else if (fn === OPS.endMarkedContent) marked.pop()
    else if (pictures.has(fn)) images += 1
    else if (fn === OPS.constructPath && args) {
      const buffer = Array.isArray(args[1]) ? (args[1][0] as ArrayLike<number> | null) : null
      if (buffer && typeof buffer.length === 'number') draw(buffer, Number(args[0]))
    }
  }

  const arcs = [...curves, ...bentRuns(lines)].flatMap((points) => fitArc(points) ?? [])
  return { width: viewport.width, height: viewport.height, lines, arcs, fills, images }
}

/** Many CAD exports draw an arc as short straight pieces. Follow pieces that keep bending the same way. */
function bentRuns(lines: Line[]): Pt[][] {
  const short = lines.filter((line) => Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1]) < 14)
  const key = (p: Pt) => `${Math.round(p[0] * 10)}:${Math.round(p[1] * 10)}`
  const at = new Map<string, number[]>()
  short.forEach((line, i) => {
    for (const p of [line.a, line.b]) at.set(key(p), [...(at.get(key(p)) ?? []), i])
  })
  const used = new Set<number>()
  const runs: Pt[][] = []
  const turn = (p: Pt, q: Pt, r: Pt) => {
    const a = Math.atan2(q[1] - p[1], q[0] - p[0])
    const b = Math.atan2(r[1] - q[1], r[0] - q[0])
    return ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  }
  const extend = (points: Pt[], bend: number) => {
    for (;;) {
      const p = points[points.length - 2]
      const q = points[points.length - 1]
      let found = false
      for (const i of at.get(key(q)) ?? []) {
        if (used.has(i)) continue
        const r = key(short[i].a) === key(q) ? short[i].b : short[i].a
        const angle = turn(p, q, r)
        if (Math.abs(angle) < 0.004 || Math.abs(angle) > 0.5 || (bend && Math.sign(angle) !== bend)) continue
        used.add(i)
        points.push(r)
        bend = Math.sign(angle)
        found = true
        break
      }
      if (!found) return bend
    }
  }
  short.forEach((line, i) => {
    if (used.has(i)) return
    used.add(i)
    const points: Pt[] = [line.a, line.b]
    const bend = extend(points, 0)
    points.reverse()
    extend(points, -bend)
    if (points.length >= 5) runs.push(points)
  })
  return runs
}

/** A door swing is about a quarter circle. Anything that is not a clean arc of 35 to 200 degrees is ignored. */
function fitArc(points: Pt[]): Arc | null {
  if (points.length < 4) return null
  const [p, q, r] = [points[0], points[points.length >> 1], points[points.length - 1]]
  const d = 2 * (p[0] * (q[1] - r[1]) + q[0] * (r[1] - p[1]) + r[0] * (p[1] - q[1]))
  if (Math.abs(d) < 1e-6) return null
  const [pp, qq, rr] = [p, q, r].map((v) => v[0] * v[0] + v[1] * v[1])
  const centre: Pt = [(pp * (q[1] - r[1]) + qq * (r[1] - p[1]) + rr * (p[1] - q[1])) / d, (pp * (r[0] - q[0]) + qq * (p[0] - r[0]) + rr * (q[0] - p[0])) / d]
  const radius = Math.hypot(p[0] - centre[0], p[1] - centre[1])
  if (radius < 3 || radius > 600) return null
  if (points.some((v) => Math.abs(Math.hypot(v[0] - centre[0], v[1] - centre[1]) - radius) > radius * 0.02 + 0.1)) return null
  let sweep = 0
  for (let i = 1; i < points.length; i++) {
    const a = Math.atan2(points[i - 1][1] - centre[1], points[i - 1][0] - centre[0])
    const b = Math.atan2(points[i][1] - centre[1], points[i][0] - centre[0])
    sweep += ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  }
  const degrees = (Math.abs(sweep) * 180) / Math.PI
  return degrees > 35 && degrees < 200 ? { centre, radius, from: p, to: r } : null
}
