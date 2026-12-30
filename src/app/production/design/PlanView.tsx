import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { dist, onWall, polygonArea, sub, unit, wallEnds, wallLength, wallsOn, wallThickness, wallType, type Design, type Drawing, type Item, type Opening, type Pt, type Wall } from './model'
import type { Editor } from './useEditor'

const INK = '#010127'
const ORANGE = '#fdaa48'
const SNAP_PX = 11

type View = { x: number; y: number; scale: number }

export const mm = (value: number) => Math.round(value).toLocaleString('en-GB')
const path = (points: Pt[]) => points.map((p) => p.join(',')).join(' ')
/** Wall's own axes (along, to the left) written as an SVG transform. */
const wallAxes = (wall: Wall) => {
  const d = unit(sub(wall.b, wall.a))
  return `matrix(${d[0]} ${d[1]} ${-d[1]} ${d[0]} ${wall.a[0]} ${wall.a[1]})`
}

export function planBounds(items: Item[]): { min: Pt; max: Pt } | null {
  const points = items.flatMap((item): Pt[] => (item.kind === 'slab' ? item.points : item.kind === 'column' ? [item.at] : [item.a, item.b]))
  if (!points.length) return null
  return { min: [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))], max: [Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))] }
}

export function PlanView({ editor, dimensions, drawing }: { editor: Editor; dimensions: boolean; drawing?: Drawing }) {
  const box = useRef<HTMLDivElement>(null)
  const sheet = useDrawing(drawing)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View>({ x: 5000, y: 4000, scale: 0.05 })
  const pan = useRef<{ x: number; y: number; view: View; moved: boolean; id: string | null } | null>(null)
  const [panning, setPanning] = useState(false)
  const { design, level, tool, selection, cursor, points, ghosts, hover } = editor

  const fit = useCallback(() => {
    const page = editor.saved.drawings?.find((row) => row.level === level)
    const bounds = planBounds(editor.saved.items.filter((item) => item.level === level))
      ?? (page ? { min: [page.origin[0], page.origin[1] - page.height * page.mmPerPt] as Pt, max: [page.origin[0] + page.width * page.mmPerPt, page.origin[1]] as Pt } : planBounds(editor.saved.items))
    if (!size.w) return
    if (!bounds) {
      setView({ x: 5000, y: 3500, scale: Math.min(size.w / 14000, size.h / 10000) })
      return
    }
    const w = Math.max(2000, bounds.max[0] - bounds.min[0])
    const h = Math.max(2000, bounds.max[1] - bounds.min[1])
    setView({ x: (bounds.min[0] + bounds.max[0]) / 2, y: (bounds.min[1] + bounds.max[1]) / 2, scale: Math.min((size.w - 110) / w, (size.h - 110) / h) })
  }, [editor.saved.drawings, editor.saved.items, level, size.h, size.w])

  useEffect(() => {
    const node = box.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  // Fit once the panel has a size, and again when it changes shape a lot (plan only, side by side).
  const fitted = useRef(0)
  useEffect(() => {
    if (!size.w || Math.abs(size.w - fitted.current) < 120) return
    fitted.current = size.w
    fit()
  }, [fit, size.w])
  // Changes made elsewhere, by UniQube AI or from a drawing, can land outside the view.
  const seen = useRef({ group: editor.group, count: editor.saved.items.length, level })
  useEffect(() => {
    const before = seen.current
    const count = editor.saved.items.length
    seen.current = { group: editor.group, count, level }
    if (editor.group && (count !== before.count || level !== before.level)) fit()
  }, [editor.group, editor.saved.items.length, fit, level])

  const toPlan = (event: { clientX: number; clientY: number }): Pt => {
    const rect = box.current!.getBoundingClientRect()
    return [view.x + (event.clientX - rect.left - size.w / 2) / view.scale, view.y - (event.clientY - rect.top - size.h / 2) / view.scale]
  }
  const px = (p: Pt): Pt => [size.w / 2 + (p[0] - view.x) * view.scale, size.h / 2 - (p[1] - view.y) * view.scale]
  const reach = SNAP_PX / view.scale

  // React attaches wheel listeners as passive, which cannot stop the page scrolling.
  useEffect(() => {
    const node = box.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = node.getBoundingClientRect()
      const dx = event.clientX - rect.left - rect.width / 2
      const dy = event.clientY - rect.top - rect.height / 2
      setView((now) => {
        const scale = Math.min(1.5, Math.max(0.002, now.scale * Math.exp(-event.deltaY * 0.0015)))
        return { scale, x: now.x + dx / now.scale - dx / scale, y: now.y - dy / now.scale + dy / scale }
      })
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    const target = event.target as Element
    const at = toPlan(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    const startPan = (id: string | null) => {
      pan.current = { x: event.clientX, y: event.clientY, view, moved: false, id }
    }
    if (event.button === 1 || event.button === 2) {
      startPan(null)
      return
    }
    if (event.button !== 0) return
    if (tool !== 'select') {
      editor.press(at, reach, event.shiftKey)
      return
    }
    const handle = target.closest('[data-handle]')
    const id = (handle ?? target.closest('[data-id]'))?.getAttribute('data-id')
    if (handle && id) {
      const index = handle.getAttribute('data-index')
      const corner = handle.getAttribute('data-corner')
      editor.grab(id, at, index !== null ? { index: Number(index) } : corner ? { corner: corner.split(',').map(Number) as Pt } : null, false)
    } else if (id) editor.grab(id, at, null, event.shiftKey)
    else startPan('empty')
  }
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const held = pan.current
    if (held) {
      const dx = event.clientX - held.x
      const dy = event.clientY - held.y
      if (!held.moved && Math.hypot(dx, dy) < 4) return
      held.moved = true
      setPanning(true)
      setView({ ...held.view, x: held.view.x - dx / held.view.scale, y: held.view.y + dy / held.view.scale })
      return
    }
    editor.move(toPlan(event), reach, event.shiftKey)
  }
  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const held = pan.current
    pan.current = null
    setPanning(false)
    if (!held) editor.release()
    else if (!held.moved && held.id === 'empty' && !event.shiftKey) editor.select(null)
    else if (!held.moved && event.button === 2) editor.finish()
  }

  const world = `matrix(${view.scale} 0 0 ${-view.scale} ${size.w / 2 - view.x * view.scale} ${size.h / 2 + view.y * view.scale})`
  const index = design.levels.findIndex((row) => row.id === level)
  const below = index > 0 ? design.levels[index - 1].id : null
  const walls = useMemo(() => wallsOn(design, level), [design, level])
  const from = points[points.length - 1]
  const start = points[0]

  return (
    <div ref={box} className="relative h-full w-full overflow-hidden bg-white" onPointerLeave={editor.leave}>
      <svg
        width={size.w}
        height={size.h}
        role="application"
        aria-label="Plan drawing area"
        className={cn('block touch-none select-none', panning ? 'cursor-grabbing' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => tool === 'wall' && editor.finish()}
        onContextMenu={(event) => event.preventDefault()}
      >
        <GridLines view={view} size={size} />
        <g transform={world}>
          {below && <g opacity={0.16} pointerEvents="none"><Elements design={design} level={below} selection={NONE} /></g>}
          <Elements design={design} level={level} selection={selection} />
          {drawing && sheet && (
            // Multiplied over the model, white paper disappears and the drawing's own lines stay visible.
            <g transform={`translate(${drawing.origin[0]} ${drawing.origin[1]}) scale(1 -1)`} opacity={0.6} pointerEvents="none" style={{ mixBlendMode: 'multiply' }}>
              <image href={sheet} width={drawing.width * drawing.mmPerPt} height={drawing.height * drawing.mmPerPt} preserveAspectRatio="none" />
            </g>
          )}
          {ghosts.length > 0 && <Ghosts items={ghosts} walls={walls} />}
          {hover && (
            <g transform={wallAxes(hover.wall)} pointerEvents="none">
              <OpeningSymbol opening={hover.opening} half={wallThickness(hover.wall) / 2} color={ORANGE} />
            </g>
          )}
        </g>

        {/* Everything below is drawn in screen pixels so it stays readable at any zoom. */}
        <g pointerEvents="none">
          {cursor?.guides.map(([a, b], i) => <ScreenLine key={i} a={px(a)} b={px(b)} dash="3 4" />)}
          {tool === 'slab' && points.map((p, i) => <ScreenLine key={i} a={px(p)} b={px(points[i + 1] ?? cursor?.point ?? p)} />)}
          {dimensions && walls.map((wall) => <Dimension key={wall.id} a={px(wall.a)} b={px(wall.b)} text={mm(wallLength(wall))} offset={wallThickness(wall) * view.scale * 0.5 + 11} quiet={!selection.has(wall.id)} />)}
          {!dimensions && walls.filter((wall) => selection.has(wall.id)).map((wall) => <Dimension key={wall.id} a={px(wall.a)} b={px(wall.b)} text={mm(wallLength(wall))} offset={wallThickness(wall) * view.scale * 0.5 + 11} />)}
          {!(drawing && sheet) && view.scale > 0.018 && design.labels?.filter((row) => row.level === level).map((row) => {
            const [x, y] = px(row.at)
            return <text key={row.id} x={x} y={y + 4} textAnchor="middle" fontSize={12.5} fontWeight={600} fill={INK} stroke="#fff" strokeWidth={4} paintOrder="stroke">{row.name}</text>
          })}
          {hover && <OpeningDistances wall={hover.wall} opening={hover.opening} px={px} />}
          {walls.flatMap((wall) => wall.openings.filter((row) => selection.has(row.id)).map((row) => <OpeningDistances key={row.id} wall={wall} opening={row} px={px} />))}
          {cursor && from && (tool === 'wall' || tool === 'beam' || tool === 'slab' || (tool === 'measure' && points.length === 1)) && dist(from, cursor.point) > 1 && (
            <>
              {tool === 'measure' && <ScreenLine a={px(from)} b={px(cursor.point)} />}
              <Dimension a={px(from)} b={px(cursor.point)} text={mm(dist(from, cursor.point))} offset={18} />
            </>
          )}
          {tool === 'measure' && points.length === 2 && (
            <>
              <ScreenLine a={px(points[0])} b={px(points[1])} />
              <Dimension a={px(points[0])} b={px(points[1])} text={mm(dist(points[0], points[1]))} offset={14} />
            </>
          )}
          {cursor && start && (tool === 'room' || tool === 'roof') && (
            <>
              <Dimension a={px([start[0], cursor.point[1]])} b={px(cursor.point)} text={mm(Math.abs(cursor.point[0] - start[0]))} offset={22} />
              <Dimension a={px([cursor.point[0], start[1]])} b={px(cursor.point)} text={mm(Math.abs(cursor.point[1] - start[1]))} offset={22} />
            </>
          )}
          {cursor && tool !== 'select' && <CursorMark at={px(cursor.point)} hint={cursor.hint} />}
        </g>
        {tool === 'select' && <Handles design={design} level={level} selection={selection} px={px} />}
      </svg>
      <button
        type="button"
        onClick={fit}
        title="Fit the plan to the window"
        aria-label="Fit the plan to the window"
        className="absolute bottom-3 right-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-black/10 bg-white text-[var(--uq-ink)] shadow-sm hover:bg-[var(--uq-yellow-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
      >
        <Maximize2 className="h-4 w-4" />
      </button>
    </div>
  )
}

const NONE: ReadonlySet<string> = new Set()

/** The drawing as a picture. Null while it loads, or when its PDF is not in this browser. */
function useDrawing(drawing: Drawing | undefined): string | null {
  const [found, setFound] = useState<{ id: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!drawing || found?.id === drawing.id) return
    let live = true
    void import('./pdf/files').then((files) => files.drawingImage(drawing)).then((url) => live && setFound({ id: drawing.id, url }))
    return () => {
      live = false
    }
  }, [drawing, found?.id])
  return drawing && found?.id === drawing.id ? found.url : null
}

function GridLines({ view, size }: { view: View; size: { w: number; h: number } }) {
  // Smallest round step that leaves the lines at least 14 px apart.
  const step = [100, 500, 1000, 5000, 10000, 50000].find((value) => value * view.scale >= 14) ?? 100000
  const lines: React.ReactElement[] = []
  const x0 = view.x - size.w / 2 / view.scale
  const y0 = view.y - size.h / 2 / view.scale
  const major = step * (step === 500 || step === 5000 || step === 50000 ? 2 : 5)
  const stroke = (value: number) => (Math.round(value / step) % Math.round(major / step) === 0 ? '#dfe3ea' : '#f0f2f5')
  for (let x = Math.ceil(x0 / step) * step; x < x0 + size.w / view.scale; x += step) {
    const at = Math.round(size.w / 2 + (x - view.x) * view.scale) + 0.5
    lines.push(<line key={`x${x}`} x1={at} x2={at} y1={0} y2={size.h} stroke={stroke(x)} />)
  }
  for (let y = Math.ceil(y0 / step) * step; y < y0 + size.h / view.scale; y += step) {
    const at = Math.round(size.h / 2 - (y - view.y) * view.scale) + 0.5
    lines.push(<line key={`y${y}`} y1={at} y2={at} x1={0} x2={size.w} stroke={stroke(y)} />)
  }
  return <g pointerEvents="none">{lines}</g>
}

function wallCorners(wall: Wall, walls: Wall[]): Pt[] {
  const ends = wallEnds(wall, walls)
  return [onWall(wall, ends.startR, -ends.half), onWall(wall, ends.endR, -ends.half), onWall(wall, ends.endL, ends.half), onWall(wall, ends.startL, ends.half)]
}

const beamCorners = (beam: { a: Pt; b: Pt; width: number }): Pt[] => {
  const length = wallLength(beam)
  const half = beam.width / 2
  return [onWall(beam, 0, -half), onWall(beam, length, -half), onWall(beam, length, half), onWall(beam, 0, half)]
}

const Elements = memo(function Elements({ design, level, selection }: { design: Design; level: string; selection: ReadonlySet<string> }) {
  const items = design.items.filter((item) => item.level === level)
  const walls = wallsOn(design, level)
  const line = (id: string, normal = INK) => ({ stroke: selection.has(id) ? ORANGE : normal, strokeWidth: selection.has(id) ? 2.5 : 1, vectorEffect: 'non-scaling-stroke' as const })
  return (
    <>
      {items.map((item) => item.kind === 'slab' && <polygon key={item.id} data-id={item.id} points={path(item.points)} fill={selection.has(item.id) ? '#fff1de' : '#f4f5f8'} fillOpacity={0.85} {...line(item.id, '#9aa1b2')} />)}
      {walls.map((wall) => {
        const type = wallType(wall.type)
        const half = wallThickness(wall) / 2
        return (
          <g key={wall.id}>
            <polygon data-id={wall.id} points={path(wallCorners(wall, walls))} fill={selection.has(wall.id) ? '#ffd9a8' : type.section ? '#5b6480' : '#8d8a83'} {...line(wall.id)} />
            {wall.openings.length > 0 && (
              <g transform={wallAxes(wall)}>
                {wall.openings.map((row) => (
                  <g key={row.id} data-id={row.id}>
                    <OpeningSymbol opening={row} half={half} color={selection.has(row.id) ? '#c46a00' : INK} strong={selection.has(row.id)} />
                  </g>
                ))}
              </g>
            )}
          </g>
        )
      })}
      {items.map((item) => {
        if (item.kind === 'column') return <rect key={item.id} data-id={item.id} x={item.at[0] - item.width / 2} y={item.at[1] - item.depth / 2} width={item.width} height={item.depth} fill={selection.has(item.id) ? '#ffd9a8' : INK} {...line(item.id)} />
        if (item.kind === 'beam') return <polygon key={item.id} data-id={item.id} points={path(beamCorners(item))} fill={INK} fillOpacity={0.08} strokeDasharray="7 4" {...line(item.id)} />
        if (item.kind !== 'roof') return null
        const mid: [Pt, Pt] = item.ridge === 'x' ? [[item.a[0], (item.a[1] + item.b[1]) / 2], [item.b[0], (item.a[1] + item.b[1]) / 2]] : [[(item.a[0] + item.b[0]) / 2, item.a[1]], [(item.a[0] + item.b[0]) / 2, item.b[1]]]
        return (
          // Only the outline is clickable, so a roof never blocks the walls under it.
          <g key={item.id} data-id={item.id}>
            <polygon points={path([item.a, [item.b[0], item.a[1]], item.b, [item.a[0], item.b[1]]])} fill="none" stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
            <polygon points={path([item.a, [item.b[0], item.a[1]], item.b, [item.a[0], item.b[1]]])} fill="none" pointerEvents="none" strokeDasharray="9 5" {...line(item.id, '#6d7388')} />
            {item.shape === 'gable' && <line x1={mid[0][0]} y1={mid[0][1]} x2={mid[1][0]} y2={mid[1][1]} pointerEvents="none" strokeDasharray="9 5" {...line(item.id, '#b3b8c6')} />}
          </g>
        )
      })}
    </>
  )
})

/** Drawn in the wall's own axes: x along the wall, y to its left. */
function OpeningSymbol({ opening, half, color, strong }: { opening: Opening; half: number; color: string; strong?: boolean }) {
  const x0 = opening.at - opening.width / 2
  const w = opening.width
  const line = { stroke: color, strokeWidth: strong ? 2.25 : 1.1, vectorEffect: 'non-scaling-stroke' as const, fill: 'none' }
  if (opening.kind === 'window') {
    return (
      <>
        <rect x={x0} y={-half} width={w} height={half * 2} {...line} fill="#fff" />
        <line x1={x0} x2={x0 + w} y1={-half * 0.25} y2={-half * 0.25} {...line} />
        <line x1={x0} x2={x0 + w} y1={half * 0.25} y2={half * 0.25} {...line} />
      </>
    )
  }
  const up = opening.side === 'right' ? -1 : 1
  // One leaf, a pair of leaves, or sliding panels, by width.
  const pair = w >= 1250
  const reach = pair ? w / 2 : w
  const leaves = w > 2400 ? [] : pair ? [{ hinge: x0, to: 1 }, { hinge: x0 + w, to: -1 }] : [opening.hinge === 'b' ? { hinge: x0 + w, to: -1 } : { hinge: x0, to: 1 }]
  return (
    <>
      <rect x={x0} y={-half - 5} width={w} height={half * 2 + 10} fill="#fff" />
      <line x1={x0} x2={x0} y1={-half} y2={half} {...line} />
      <line x1={x0 + w} x2={x0 + w} y1={-half} y2={half} {...line} />
      {!leaves.length && (
        <>
          <line x1={x0} x2={x0 + w * 0.53} y1={half * 0.3} y2={half * 0.3} {...line} strokeWidth={strong ? 3 : 2} />
          <line x1={x0 + w * 0.47} x2={x0 + w} y1={-half * 0.3} y2={-half * 0.3} {...line} strokeWidth={strong ? 3 : 2} />
        </>
      )}
      {leaves.map(({ hinge, to }) => (
        <g key={to}>
          <line x1={hinge} x2={hinge} y1={up * half} y2={up * (half + reach)} {...line} strokeWidth={strong ? 3 : 2} />
          <path d={`M ${hinge} ${up * (half + reach)} A ${reach} ${reach} 0 0 ${(to === -1) === (up === 1) ? 1 : 0} ${hinge + to * reach} ${up * half}`} {...line} strokeWidth={1} strokeDasharray="4 3" />
        </g>
      ))}
    </>
  )
}

function Ghosts({ items, walls }: { items: Item[]; walls: Wall[] }) {
  const all = [...walls, ...items.filter((item): item is Wall => item.kind === 'wall')]
  const look = { fill: ORANGE, fillOpacity: 0.35, stroke: '#c46a00', strokeWidth: 1.25, vectorEffect: 'non-scaling-stroke' as const }
  return (
    <g pointerEvents="none">
      {items.map((item) => {
        if (item.kind === 'wall') return <polygon key={item.id} points={path(wallCorners(item, all))} {...look} />
        if (item.kind === 'slab') return <polygon key={item.id} points={path(item.points)} {...look} fillOpacity={0.12} />
        if (item.kind === 'beam') return <polygon key={item.id} points={path(beamCorners(item))} {...look} />
        if (item.kind === 'column') return <rect key={item.id} x={item.at[0] - item.width / 2} y={item.at[1] - item.depth / 2} width={item.width} height={item.depth} {...look} />
        return <polygon key={item.id} points={path([item.a, [item.b[0], item.a[1]], item.b, [item.a[0], item.b[1]]])} {...look} fillOpacity={0.12} strokeDasharray="9 5" />
      })}
    </g>
  )
}

const ScreenLine = ({ a, b, dash }: { a: Pt; b: Pt; dash?: string }) => <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#c46a00" strokeWidth={1.25} strokeDasharray={dash} />

/** A size written beside a line, turned to follow it and always readable from below or the right. */
function Dimension({ a, b, text, offset, quiet }: { a: Pt; b: Pt; text: string; offset: number; quiet?: boolean }) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const width = text.length * 6.6 + 10
  // Sizes that are always on make way when the plan is small; ones asked for only need to fit.
  if (length < width * (quiet ? 1.6 : 0.8)) return null
  let angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  if (angle > Math.PI / 2 - 0.01 || angle <= -Math.PI / 2 - 0.01) angle += angle > 0 ? -Math.PI : Math.PI
  return (
    <g transform={`translate(${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}) rotate(${(angle * 180) / Math.PI}) translate(0 ${-offset})`}>
      <rect x={-width / 2} y={-9} width={width} height={18} rx={4} fill={quiet ? 'rgba(255,255,255,.85)' : INK} />
      <text textAnchor="middle" dy="4" fontSize={11.5} fontWeight={600} fill={quiet ? INK : '#fff'} style={{ fontVariantNumeric: 'tabular-nums' }}>{text}</text>
    </g>
  )
}

function OpeningDistances({ wall, opening, px }: { wall: Wall; opening: Opening; px: (p: Pt) => Pt }) {
  const x0 = opening.at - opening.width / 2
  const x1 = opening.at + opening.width / 2
  const length = wallLength(wall)
  return (
    <>
      <Dimension a={px(wall.a)} b={px(onWall(wall, x0))} text={mm(x0)} offset={20} />
      <Dimension a={px(onWall(wall, x1))} b={px(wall.b)} text={mm(length - x1)} offset={20} />
    </>
  )
}

function CursorMark({ at, hint }: { at: Pt; hint?: string }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <circle r={5} fill="#fff" stroke="#c46a00" strokeWidth={2} />
      {hint && (
        <g transform="translate(12 20)">
          <rect x={-4} y={-11} width={hint.length * 6.2 + 10} height={17} rx={4} fill="rgba(255,255,255,.92)" />
          <text fontSize={11.5} fill={INK} dy={1.5}>{hint}</text>
        </g>
      )}
    </g>
  )
}

function Handles({ design, level, selection, px }: { design: Design; level: string; selection: ReadonlySet<string>; px: (p: Pt) => Pt }) {
  const dots: React.ReactElement[] = []
  const dot = (id: string, p: Pt, key: string, index?: number) => {
    const [x, y] = px(p)
    dots.push(
      <g key={key} data-handle data-id={id} data-corner={index === undefined ? p.join(',') : undefined} data-index={index} className="cursor-move">
        <circle cx={x} cy={y} r={12} fill="transparent" />
        <circle cx={x} cy={y} r={5.5} fill="#fff" stroke="#c46a00" strokeWidth={2} />
      </g>,
    )
  }
  if (selection.size > 4) return null
  for (const item of design.items) {
    if (item.level !== level || !selection.has(item.id)) continue
    if (item.kind === 'slab' && polygonArea(item.points) > 0) item.points.forEach((p, i) => dot(item.id, p, `${item.id}${i}`, i))
    else if (item.kind === 'wall' || item.kind === 'beam' || item.kind === 'roof') {
      dot(item.id, item.a, `${item.id}a`)
      dot(item.id, item.b, `${item.id}b`)
    }
  }
  return <>{dots}</>
}
