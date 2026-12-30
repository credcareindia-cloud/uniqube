import { marksOf, onWall, wallEnds, wallsOn, wallThickness, type Design, type Drawing, type Pt } from '../model'
import { drawPage, openDrawing } from '../pdf/files'

const LONG_SIDE = 1500

export type Area = { x1?: number; y1?: number; x2?: number; y2?: number; walls?: boolean }

/** A picture of the drawing for the assistant: the page, a grid in plan millimetres, and the model over it. */
export async function drawingView(design: Design, drawing: Drawing, area: Area): Promise<{ image?: string; note: string }> {
  const pdf = await openDrawing(drawing)
  if (!pdf) return { note: 'The PDF file is not in this browser any more. Ask the person to open the drawing again.' }
  const k = drawing.mmPerPt
  const page = { x0: drawing.origin[0], y0: drawing.origin[1] - drawing.height * k, x1: drawing.origin[0] + drawing.width * k, y1: drawing.origin[1] }
  const walls = wallsOn(design, drawing.level)
  const corners = [area.x1, area.y1, area.x2, area.y2]
  let box = page
  if (corners.every((value) => typeof value === 'number')) {
    const [x1, y1, x2, y2] = corners as number[]
    box = { x0: Math.min(x1, x2), y0: Math.min(y1, y2), x1: Math.max(x1, x2), y1: Math.max(y1, y2) }
  } else if (walls.length) {
    const points = walls.flatMap((wall) => [wall.a, wall.b])
    const pad = 2500
    box = { x0: Math.min(...points.map((p) => p[0])) - pad, y0: Math.min(...points.map((p) => p[1])) - pad, x1: Math.max(...points.map((p) => p[0])) + pad, y1: Math.max(...points.map((p) => p[1])) + pad }
  }
  box = { x0: Math.max(page.x0, box.x0), y0: Math.max(page.y0, box.y0), x1: Math.min(page.x1, box.x1), y1: Math.min(page.y1, box.y1) }
  const width = box.x1 - box.x0
  const height = box.y1 - box.y0
  if (width < 200 || height < 200) return { note: `That area is off the page. The page covers x ${Math.round(page.x0)} to ${Math.round(page.x1)} and y ${Math.round(page.y0)} to ${Math.round(page.y1)}.` }

  const perMm = LONG_SIDE / Math.max(width, height)
  const canvas = await drawPage(pdf, drawing.page, perMm * k, { x: (box.x0 - drawing.origin[0]) / k, y: (drawing.origin[1] - box.y1) / k, width: width / k, height: height / k })
  const context = canvas.getContext('2d')!
  const px = (p: Pt): Pt => [(p[0] - box.x0) * perMm, (box.y1 - p[1]) * perMm]

  const step = [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((value) => Math.max(width, height) / value <= 14) ?? 50000
  context.lineWidth = 1
  context.strokeStyle = 'rgba(0,90,220,.22)'
  context.font = '600 15px Arial, sans-serif'
  const label = (text: string, x: number, y: number, color: string) => {
    const w = context.measureText(text).width + 8
    const left = Math.min(canvas.width - w, Math.max(0, x))
    const top = Math.min(canvas.height - 19, Math.max(0, y))
    context.fillStyle = 'rgba(255,255,255,.88)'
    context.fillRect(left, top, w, 19)
    context.fillStyle = color
    context.fillText(text, left + 4, top + 15)
  }
  const xs: number[] = []
  const ys: number[] = []
  for (let x = Math.ceil(box.x0 / step) * step; x <= box.x1; x += step) xs.push(x)
  for (let y = Math.ceil(box.y0 / step) * step; y <= box.y1; y += step) ys.push(y)
  context.beginPath()
  for (const x of xs) {
    context.moveTo(px([x, 0])[0], 0)
    context.lineTo(px([x, 0])[0], canvas.height)
  }
  for (const y of ys) {
    context.moveTo(0, px([0, y])[1])
    context.lineTo(canvas.width, px([0, y])[1])
  }
  context.stroke()

  if (area.walls !== false) {
    const marks = marksOf(design)
    context.lineWidth = 2.5
    context.strokeStyle = '#e07800'
    context.fillStyle = 'rgba(253,150,40,.22)'
    for (const wall of walls) {
      const ends = wallEnds(wall, walls)
      const outline = [onWall(wall, ends.startR, -ends.half), onWall(wall, ends.endR, -ends.half), onWall(wall, ends.endL, ends.half), onWall(wall, ends.startL, ends.half)].map(px)
      context.beginPath()
      outline.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)))
      context.closePath()
      context.fill()
      context.stroke()
      const half = wallThickness(wall) / 2
      for (const row of wall.openings) {
        const sides = [row.at - row.width / 2, row.at + row.width / 2]
        const color = row.kind === 'door' ? '#0a8a3a' : '#0077cc'
        context.save()
        context.strokeStyle = color
        context.lineWidth = 3
        context.beginPath()
        for (const at of sides) {
          const [p, q] = [px(onWall(wall, at, -half - 40)), px(onWall(wall, at, half + 40))]
          context.moveTo(p[0], p[1])
          context.lineTo(q[0], q[1])
        }
        context.stroke()
        context.restore()
        const [x, y] = px(onWall(wall, row.at, half + 120))
        label(marks.get(row.id) ?? '', x - 18, y - 9, color)
      }
      // The mark sits clear of the openings.
      const free = [0.5, 0.25, 0.75, 0.12, 0.88].map((f) => f * ends.length).find((at) => wall.openings.every((row) => Math.abs(row.at - at) > row.width / 2 + 150)) ?? ends.length / 2
      const [x, y] = px(onWall(wall, free))
      if (x > 0 && y > 0 && x < canvas.width && y < canvas.height) label(marks.get(wall.id) ?? '', x - 20, y - 9, '#a34e00')
    }
  }
  for (const x of xs) label(String(x), px([x, 0])[0] + 2, 0, '#0a4fc0')
  for (const y of ys) label(String(y), 0, px([0, y])[1] - 20, '#0a4fc0')

  return {
    image: canvas.toDataURL('image/jpeg', 0.86),
    note: `${drawing.name}, page ${drawing.page}: x ${Math.round(box.x0)} to ${Math.round(box.x1)}, y ${Math.round(box.y0)} to ${Math.round(box.y1)}. Blue grid every ${step} mm with its x and y written along the top and left edge.${area.walls === false || !walls.length ? '' : ' Orange: walls in the model. Green: doors. Blue bars: windows.'}`,
  }
}

/** The drawing at its corrected scale. The first point stays where it is. */
export function rescale(drawing: Drawing, input: { x1: number; y1: number; x2: number; y2: number; length: number }): Drawing | null {
  const now = Math.hypot(input.x2 - input.x1, input.y2 - input.y1)
  const factor = input.length / now
  if (!Number.isFinite(factor) || factor < 0.02 || factor > 50) return null
  return { ...drawing, mmPerPt: drawing.mmPerPt * factor, origin: [input.x1 - (input.x1 - drawing.origin[0]) * factor, input.y1 - (input.y1 - drawing.origin[1]) * factor] }
}
