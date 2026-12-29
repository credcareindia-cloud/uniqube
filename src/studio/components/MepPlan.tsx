import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { apiFetch, apiJson } from '../lib/api'
import { getPageGeometry } from '../lib/geometry'
import { electricalDiagram, type ElectricalDiagram } from '../lib/mep/diagram'
import type { ClientDocument } from '../types'
import { CATALOG, type MepPlanLayout } from '../lib/mep/fromPlan'
import type { FixtureRow, MepDrawing, MepRoute, MepRouteKind, SheetMark } from '../lib/mep/types'


/** How each run is drawn. Widths are relative; dashes mark falls, drops and buried pipe. */
export const ROUTE: Record<MepRouteKind, { name: string; colour: string; width: number; dash?: string }> = {
  feeder: { name: 'Incoming cable', colour: '#010127', width: 2.6, dash: '6 3' },
  lighting: { name: 'Lighting conduit', colour: '#ea580c', width: 1.3 },
  switch: { name: 'Switch conduit', colour: '#d97706', width: 1.2, dash: '4 2.5' },
  power: { name: 'Socket conduit', colour: '#7c3aed', width: 1.3 },
  'ac-supply': { name: 'AC and heater conduit', colour: '#be185d', width: 1.3 },
  data: { name: 'Data conduit', colour: '#0891b2', width: 1.2 },
  duct: { name: 'Supply duct', colour: '#64748b', width: 7 },
  flexible: { name: 'Flexible duct', colour: '#94a3b8', width: 3.2, dash: '3 1.6' },
  extract: { name: 'Extract duct', colour: '#a16207', width: 4 },
  refrigerant: { name: 'Refrigerant pipe', colour: '#15803d', width: 1.6 },
  condensate: { name: 'AC drain pipe', colour: '#0ea5e9', width: 1.3, dash: '4 2.5' },
  cold: { name: 'Cold water', colour: '#2563eb', width: 1.4 },
  hot: { name: 'Hot water', colour: '#dc2626', width: 1.4 },
  soil: { name: 'Soil pipe', colour: '#78350f', width: 2.6 },
  waste: { name: 'Waste pipe', colour: '#4d7c0f', width: 1.8 },
  drain: { name: 'Underground drain', colour: '#57534e', width: 2.6, dash: '7 3' },
  'fire-loop': { name: 'Fire alarm conduit', colour: '#dc2626', width: 1.3 },
}
const ROUTE_ORDER = Object.keys(ROUTE) as MepRouteKind[]

const MARK_COLOUR: Record<string, string> = {
  LP: '#ea580c', DL: '#ea580c', BL: '#ea580c', EL: '#15803d', EX: '#15803d', SW: '#b45309',
  SO: '#7c3aed', SP: '#be185d', IS: '#be185d', DB: '#010127', EP: '#010127', DO: '#0891b2', AP: '#0891b2', RK: '#010127',
  AC: '#15803d', DU: '#15803d', OU: '#166534', SD: '#475569', RG: '#475569', EF: '#a16207',
  WC: '#78350f', UR: '#78350f', BAS: '#2563eb', SHW: '#2563eb', SNK: '#2563eb', FD: '#4d7c0f', WH: '#dc2626', SV: '#2563eb', RS: '#2563eb', IC: '#57534e',
  SM: '#dc2626', HD: '#dc2626', SR: '#dc2626', CP: '#dc2626', FE: '#9a3412', FP: '#010127',
}
const OTHER = ['#ea580c', '#2563eb', '#7c3aed', '#15803d', '#0f766e', '#be185d', '#ca8a04', '#dc2626']
const colourFor = (code: string, index = 0) => MARK_COLOUR[code] ?? OTHER[Math.max(0, index) % OTHER.length]

const TRADE: Record<string, string> = { ceiling: 'Lighting', wall: 'Power', mechanical: 'Air conditioning', plumbing: 'Plumbing', fire: 'Fire', underground: 'Underground' }
const ALL = 'all'
const BIG = new Set(['DB', 'EP', 'RK', 'OU', 'FP', 'DU', 'AC'])

interface Tip {
  id: string
  title: string
  body: string
  note: string
  colour: string
  left: number
  top: number
}

function roomAt(layout: MepPlanLayout | null, x: number, y: number) {
  const hit = layout?.rooms.find((room) => x >= room.bbox.x0 && x <= room.bbox.x1 && y >= room.bbox.y0 && y <= room.bbox.y1)
  const label = hit?.label?.trim()
  return label && label !== 'UNLABELLED' ? label : null
}

const metres = (value: number) => `${value.toLocaleString('en-AE', { maximumFractionDigits: value < 20 ? 1 : 0 })} m`

async function sheetFile(projectId: string, drawing: MepDrawing, documents: ClientDocument[]): Promise<File | null> {
  const local = documents.find((item) => item.file && item.file.size > 0 && (item.id === drawing.id || item.name === drawing.name))
  if (local?.file && local.file.size > 0) return local.file
  const project = await apiJson<{ body?: { documents?: Array<{ id: string; name: string }> } }>(`/api/projects/${projectId}`)
  const match = (project.body?.documents ?? []).find((item) => item.name === drawing.name)
  if (!match) return null
  const res = await apiFetch(`/api/projects/${projectId}/files/${match.id}`)
  if (!res.ok) return null
  const blob = await res.blob()
  if (!blob.size) return null
  return new File([blob], drawing.name, { type: blob.type || 'application/pdf' })
}

type Point = (event: MouseEvent<SVGGElement>) => void

function MarkSymbol({ mark, colour, radius, active, onPoint, onLeave }: { mark: SheetMark; colour: string; radius: number; active: boolean; onPoint: Point; onLeave: () => void }) {
  const filled = BIG.has(mark.code)
  return (
    <g
      className={`mep__mark${active ? ' is-on' : ''}`}
      transform={`translate(${mark.x} ${mark.y})${active ? ' scale(1.25)' : ''}`}
      onMouseEnter={onPoint}
      onMouseLeave={onLeave}
      onClick={(event) => {
        event.stopPropagation()
        onPoint(event)
      }}
    >
      {filled ? (
        <rect x={-radius * 1.15} y={-radius * 0.9} width={radius * 2.3} height={radius * 1.8} rx={radius * 0.25} fill={colour} stroke="#ffffff" strokeWidth={radius * 0.16} />
      ) : (
        <circle r={radius} fill="#ffffff" stroke={colour} strokeWidth={radius * 0.2} />
      )}
      <text textAnchor="middle" dominantBaseline="central" fontSize={radius * (mark.code.length > 2 ? 0.74 : 0.95)} fontWeight={700} fill={filled ? '#ffffff' : colour}>
        {mark.code}
      </text>
    </g>
  )
}

export function MepPlan({
  projectId,
  drawings,
  fixtures,
  marks,
  routes,
  documents,
  layout,
}: {
  projectId: string
  drawings: MepDrawing[]
  fixtures: FixtureRow[]
  marks: SheetMark[]
  routes: MepRoute[]
  documents: ClientDocument[]
  layout: MepPlanLayout | null
}) {
  const sheets = drawings.filter((drawing) => Boolean(TRADE[drawing.module]))
  const [drawingId, setDrawingId] = useState(sheets[0]?.id ?? '')
  const [diagram, setDiagram] = useState<ElectricalDiagram | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [hidden, setHidden] = useState<string[]>([])
  const [zoom, setZoom] = useState(1)
  const [tip, setTip] = useState<Tip | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const everything = drawingId === ALL && Boolean(layout)
  const drawing = sheets.find((item) => item.id === drawingId) ?? sheets[0] ?? null
  const onPlan = Boolean(layout && (everything || drawing?.id.startsWith('plan:')))
  const codesKey = [...new Set(fixtures.filter((row) => row.drawingId === drawing?.id && row.count > 0).map((row) => row.code))].join('|')

  useEffect(() => {
    let alive = true
    setDiagram(null)
    setProblem(null)
    if (!drawing || onPlan || drawing.id.startsWith('plan:')) return
    if (!codesKey) {
      setProblem('No symbols are counted on this sheet yet.')
      return
    }
    void (async () => {
      try {
        const file = await sheetFile(projectId, drawing, documents)
        if (!alive) return
        if (!file) {
          setProblem(`${drawing.name} is not in this project, so the plan cannot be drawn.`)
          return
        }
        const doc: ClientDocument = { id: drawing.id, name: drawing.name, sourceName: drawing.name, category: 'drawing', file, analysis: null, status: 'ready' }
        const geo = await getPageGeometry(doc, drawing.pageNumber || 1, 'mm')
        if (!alive) return
        const next = electricalDiagram(geo, drawing.id, codesKey.split('|'))
        if (!next) setProblem('This sheet has no plan lines to draw.')
        else setDiagram(next)
      } catch (err) {
        if (alive) setProblem(err instanceof Error ? err.message : 'The plan could not be drawn.')
      }
    })()
    return () => {
      alive = false
    }
  }, [projectId, drawing, codesKey, documents, onPlan])

  const shownMarks = useMemo(() => (onPlan ? marks.filter((mark) => mark.drawingId.startsWith('plan:') && (everything || mark.drawingId === drawing?.id)) : (diagram?.marks ?? [])), [onPlan, everything, marks, drawing, diagram])
  const shownRoutes = useMemo(() => (onPlan ? routes.filter((route) => everything || route.drawingId === drawing?.id) : []), [onPlan, everything, routes, drawing])

  if (!drawing) return <p className="doc-page__note">The services are drawn here once the floor plan has been read.</p>

  const codes = [...new Set(shownMarks.map((mark) => mark.code))]
  const kinds = ROUTE_ORDER.filter((kind) => shownRoutes.some((route) => route.kind === kind))
  const describe = (code: string) => fixtures.find((row) => row.code === code && (everything || row.drawingId === drawing.id))?.description || CATALOG[code]?.description || code
  const toggle = (id: string) => setHidden((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))

  const point = (event: MouseEvent<SVGGElement>, next: Omit<Tip, 'left' | 'top'>) => {
    const box = wrapRef.current?.getBoundingClientRect()
    if (!box) return
    setTip({
      ...next,
      left: Math.min(Math.max(12, event.clientX - box.left + 14), Math.max(12, box.width - 230)),
      top: Math.min(Math.max(12, event.clientY - box.top + 14), Math.max(12, box.height - 120)),
    })
  }
  const leave = () => setTip(null)

  const visibleMarks = shownMarks.filter((mark) => !hidden.includes(mark.code))
  const symbols = (radius: number) =>
    visibleMarks.map((mark) => (
      <MarkSymbol
        key={mark.id}
        mark={mark}
        colour={colourFor(mark.code, codes.indexOf(mark.code))}
        radius={radius}
        active={tip?.id === mark.id}
        onLeave={leave}
        onPoint={(event) => {
          const same = shownMarks.filter((item) => item.code === mark.code)
          const circuit = shownRoutes.find((route) => route.circuit && route.points.some((p) => Math.abs(p.x - mark.x) < 60 && Math.abs(p.y - mark.y) < 60))?.circuit
          point(event, {
            id: mark.id,
            title: describe(mark.code),
            body: [mark.room ?? roomAt(onPlan ? layout : null, mark.x, mark.y), circuit ? `Circuit ${circuit}` : null].filter(Boolean).join(' · '),
            note: `${same.findIndex((item) => item.id === mark.id) + 1} of ${same.length} on this floor`,
            colour: colourFor(mark.code, codes.indexOf(mark.code)),
          })
        }}
      />
    ))

  return (
    <>
      <div className="fe__plan-bar mep__bar">
        <select
          aria-label="Service to show"
          value={everything ? ALL : drawing.id}
          onChange={(event) => {
            setDrawingId(event.target.value)
            setHidden([])
            setTip(null)
          }}
        >
          {sheets.map((sheet) => (
            <option key={sheet.id} value={sheet.id}>
              {sheet.id.startsWith('plan:') ? sheet.title : `${TRADE[sheet.module]}: ${sheet.name}`}
            </option>
          ))}
          {layout && sheets.some((sheet) => sheet.id.startsWith('plan:')) ? <option value={ALL}>All services together</option> : null}
        </select>
        <span className="fe__muted">{drawing.floor}</span>
        <span className="mep__zoom">
          <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((value) => Math.max(1, value - 0.5))}>
            <Minus size={14} />
          </button>
          <b>{Math.round(zoom * 100)}%</b>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom((value) => Math.min(4, value + 0.5))}>
            <Plus size={14} />
          </button>
        </span>
      </div>
      <div className="mep__plan-wrap" ref={wrapRef}>
        <div className="mep__scroll">
          <div style={{ width: `${zoom * 100}%` }}>
            {onPlan && layout ? (
              <PlanSheet layout={layout} onClear={leave}>
                {(unit, radius) => (
                  <>
                    {[...shownRoutes]
                      .filter((route) => !hidden.includes(route.kind) && route.points.length > 1)
                      .sort((a, b) => ROUTE[b.kind].width - ROUTE[a.kind].width)
                      .map((route) => {
                        const style = ROUTE[route.kind]
                        const path = route.points.map((p) => `${p.x},${p.y}`).join(' ')
                        const on = tip?.id === route.id
                        const show: Point = (event) => {
                          event.stopPropagation()
                          point(event, {
                            id: route.id,
                            title: [style.name, route.size].filter(Boolean).join(', '),
                            body: `${metres(route.lengthM)} on plan${route.dropM > 0 ? ` + ${metres(route.dropM)} up and down` : ''}`,
                            note: [route.circuit ? `Circuit ${route.circuit}` : null, route.wire ? `${route.wire} wire` : null, route.flowLs ? `${Math.round(route.flowLs)} L/s` : null].filter(Boolean).join(' · '),
                            colour: style.colour,
                          })
                        }
                        return (
                          <g key={route.id} className="mep__route" onMouseEnter={show} onMouseLeave={leave} onClick={show}>
                            <polyline points={path} fill="none" stroke="transparent" strokeWidth={Math.max(unit * 6, style.width * unit * 1.5)} />
                            <polyline
                              points={path}
                              fill="none"
                              stroke={style.colour}
                              strokeOpacity={style.width > 3 ? 0.45 : 1}
                              strokeWidth={style.width * unit * (on ? 1.9 : 1)}
                              strokeLinejoin="round"
                              strokeLinecap={style.dash ? 'butt' : 'round'}
                              strokeDasharray={style.dash?.split(' ').map((n) => Number(n) * unit).join(' ')}
                            />
                          </g>
                        )
                      })}
                    {symbols(radius)}
                  </>
                )}
              </PlanSheet>
            ) : problem ? (
              <p className="doc-page__note">{problem}</p>
            ) : !diagram ? (
              <p className="doc-page__note">Drawing the plan…</p>
            ) : (
              <svg className="fe__svg mep__svg" viewBox={`${diagram.x0} ${diagram.y0} ${diagram.width} ${diagram.height}`} preserveAspectRatio="xMidYMid meet" onClick={leave}>
                <rect x={diagram.x0} y={diagram.y0} width={diagram.width} height={diagram.height} fill="#f8fafc" />
                {diagram.lines.map((line, index) => (
                  <line key={index} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke="#94a3b8" strokeWidth={Math.max(2.4, diagram.width / 110) * 0.45} />
                ))}
                {symbols(diagram.width / 60)}
              </svg>
            )}
          </div>
        </div>
        {tip ? (
          <aside className="mep__tip" style={{ left: tip.left, top: tip.top }} aria-live="polite">
            <span className="mep__tip-swatch" style={{ background: tip.colour }} />
            <div>
              <strong>{tip.title}</strong>
              {tip.body ? <p>{tip.body}</p> : null}
              {tip.note ? <small>{tip.note}</small> : null}
            </div>
          </aside>
        ) : null}
      </div>
      <div className="mep__key" aria-label="Legend. Press an item to hide or show it.">
        {kinds.map((kind) => {
          const list = shownRoutes.filter((route) => route.kind === kind)
          return (
            <button key={kind} type="button" aria-pressed={!hidden.includes(kind)} className={hidden.includes(kind) ? 'is-off' : ''} onClick={() => toggle(kind)}>
              <svg width="26" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="25" y2="4" stroke={ROUTE[kind].colour} strokeWidth={Math.min(6, ROUTE[kind].width + 1)} strokeOpacity={ROUTE[kind].width > 3 ? 0.5 : 1} strokeDasharray={ROUTE[kind].dash} />
              </svg>
              {ROUTE[kind].name}
              <b>{metres(list.reduce((sum, route) => sum + route.lengthM + route.dropM, 0))}</b>
            </button>
          )
        })}
        {codes.map((code, index) => (
          <button key={code} type="button" aria-pressed={!hidden.includes(code)} className={hidden.includes(code) ? 'is-off' : ''} onClick={() => toggle(code)}>
            <i style={{ borderColor: colourFor(code, index), color: colourFor(code, index) }}>{code}</i>
            {describe(code)}
            <b>{shownMarks.filter((mark) => mark.code === code).length}</b>
          </button>
        ))}
      </div>
    </>
  )
}

function PlanSheet({ layout, onClear, children }: { layout: MepPlanLayout; onClear: () => void; children: (unit: number, radius: number) => ReactNode }) {
  const xs = layout.footprint.length ? layout.footprint.map((point) => point.x) : layout.rooms.flatMap((room) => [room.bbox.x0, room.bbox.x1])
  const ys = layout.footprint.length ? layout.footprint.map((point) => point.y) : layout.rooms.flatMap((room) => [room.bbox.y0, room.bbox.y1])
  if (!xs.length || !ys.length) return <p className="doc-page__note">The floor plan has no rooms to draw.</p>
  const pad = 2600
  const x0 = Math.min(...xs) - pad
  const y0 = Math.min(...ys) - pad
  const width = Math.max(...xs) - Math.min(...xs) + pad * 2
  const height = Math.max(...ys) - Math.min(...ys) + pad * 2
  const unit = width / 620
  return (
    <svg className="fe__svg mep__svg" viewBox={`${x0} ${y0} ${width} ${height}`} preserveAspectRatio="xMidYMid meet" onClick={onClear}>
      <rect x={x0} y={y0} width={width} height={height} fill="#f8fafc" />
      {layout.footprint.length ? <polygon points={layout.footprint.map((point) => `${point.x},${point.y}`).join(' ')} fill="#ffffff" stroke="#cbd5e1" strokeWidth={unit} /> : null}
      {layout.rooms.map((room) => (
        <text
          key={room.id}
          x={(room.bbox.x0 + room.bbox.x1) / 2}
          y={room.bbox.y0 + Math.min(900, (room.bbox.y1 - room.bbox.y0) * 0.25)}
          textAnchor="middle"
          fontSize={width / 85}
          fill="#94a3b8"
        >
          {room.label === 'UNLABELLED' ? '' : room.label}
        </text>
      ))}
      {layout.walls.map((wall) => {
        const thickness = Math.max(wall.thickness, unit)
        const across = wall.axis === 'h'
        return <rect key={wall.id} x={across ? wall.a : wall.pos - thickness / 2} y={across ? wall.pos - thickness / 2 : wall.a} width={across ? wall.length : thickness} height={across ? thickness : wall.length} fill="#cbd5e1" />
      })}
      {children(unit, Math.max(230, width / 95))}
    </svg>
  )
}
