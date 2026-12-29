import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineResult } from '../lib/foundation/types'
import { selectionFromSuper, type GeometryKind } from '../lib/geometrySelection'
import type { FloorResult, HrsDecision, SuperResult, TrussLineResult, WallRunResult } from '../lib/superstructure/types'
import { GeometryChatActions } from './GeometryChatActions'

const RUN_COLOUR: Record<string, string> = { LB: '#DC2626', NLB: '#2563EB' }
/** Truss teal is deliberately off the partition blue so framing reads apart from walls. */
const PLAN_COLOUR = { zone: '#94A3B8', flagged: '#EA580C', truss: '#0D9488', joist: '#0D9488', beam: '#EA580C', suggested: '#DC2626', opening: '#7C3AED' }

type PlanSelection = { kind: 'run' | 'line' | 'zone'; id: string } | null

export function SuperPlan({ projectId, foundation, result, decisions }: { projectId: string; foundation: EngineResult; result: SuperResult; decisions: Record<string, HrsDecision> }) {
  const levelsTopFirst = useMemo(() => [...result.levels].reverse(), [result.levels])
  const [levelId, setLevelId] = useState<string>(result.levels[0]?.levelId ?? '')
  const [layers, setLayers] = useState({ walls: true, framing: true, hrs: true, foundation: false })
  const [selected, setSelected] = useState<PlanSelection>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!result.levels.some((l) => l.levelId === levelId) && levelId !== 'SUSPENDED') setLevelId(result.levels[0]?.levelId ?? '')
    setSelected(null)
  }, [result, levelId])

  useEffect(() => {
    if (selected) cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  const level = result.levels.find((l) => l.levelId === levelId) ?? null
  const isSuspended = levelId === 'SUSPENDED'
  const floor: FloorResult | null = isSuspended ? result.suspendedFloor : (level?.floor ?? null)
  const runs: WallRunResult[] = isSuspended ? [] : (level?.wallRuns ?? [])
  // decisions made since the run show on the plan straight away; the quantities follow on the next run
  const markups = result.hrsMarkups.map((m) => ({ ...m, ...(decisions[m.id] ?? {}) })).filter((m) => m.levelId === levelId && m.status !== 'deleted')
  const flaggedZones = new Set(result.flags.filter((f) => f.levelId === levelId && f.code === 'F-SPAN').flatMap((f) => f.entityIds))

  const isLowest = isSuspended || levelId === result.levels[0]?.levelId
  const selectedRun = selected?.kind === 'run' ? runs.find((r) => r.id === selected.id) ?? null : null
  const selectedLine = selected?.kind === 'line' ? floor?.trussLines.find((l) => l.id === selected.id) ?? null : null
  const selectedZone = selected?.kind === 'zone' ? foundation.zones.find((z) => z.id === selected.id) ?? null : null
  const chatSelection = selected
    ? selectionFromSuper(projectId, foundation, result, selected.kind as GeometryKind, selected.id, isSuspended ? 'SUSPENDED' : levelId)
    : null
  const toggle = (k: keyof typeof layers) => setLayers((v) => ({ ...v, [k]: !v[k] }))

  return (
    <>
      <div className="fe__plan-bar ss__plan-bar">
        <select className="ss__picker" aria-label="Plan level" value={levelId} onChange={(e) => setLevelId(e.target.value)}>
          {levelsTopFirst.map((l) => (
            <option key={l.levelId} value={l.levelId}>
              {l.name}
              {l.floor ? `, ${l.floor.isRoof ? 'roof' : 'floor'} above` : l.roof ? ', pitched roof' : ''}
            </option>
          ))}
          {result.suspendedFloor && <option value="SUSPENDED">Suspended ground floor</option>}
        </select>
        <span className="fe__legend">
          <i style={{ background: RUN_COLOUR.LB }} /> Carries load <i style={{ background: RUN_COLOUR.NLB }} /> Light partition
          <i style={{ background: PLAN_COLOUR.truss }} /> {floor?.family === 'c_joist' ? 'Joists' : 'Trusses'}
          <i style={{ background: PLAN_COLOUR.beam }} /> Steel beam <i style={{ background: PLAN_COLOUR.opening }} /> Beam over opening
        </span>
        <span className="ss__layers">
          <label className="fe__check">
            <input type="checkbox" checked={layers.walls} onChange={() => toggle('walls')} /> Walls
          </label>
          <label className="fe__check">
            <input type="checkbox" checked={layers.framing} onChange={() => toggle('framing')} /> Floor framing
          </label>
          <label className="fe__check">
            <input type="checkbox" checked={layers.hrs} onChange={() => toggle('hrs')} /> Steel beams
          </label>
          {isLowest && foundation.elements.length > 0 && (
            <label className="fe__check">
              <input type="checkbox" checked={layers.foundation} onChange={() => toggle('foundation')} /> Footings
            </label>
          )}
        </span>
      </div>
      <SuperPlanSvg foundation={foundation} result={result} levelId={levelId} runs={runs} floor={floor} markups={markups} flaggedZones={flaggedZones} layers={{ ...layers, foundation: layers.foundation && isLowest }} selected={selected} onSelect={setSelected} />
      <p className="fe__muted ss__plan-note">
        {level?.skipped
          ? `${level.name} is left out: ${level.skipped}.`
          : isSuspended
            ? `Suspended ground floor in ${floor?.section ?? ''}.`
            : level
              ? [
                  `${level.name}: ${runs.length} walls, ${level.heightMm ?? '—'} mm high`,
                  floor ? (floor.family === 'truss' ? `${floor.trussLines.length} lines of trusses over it` : `${floor.joistZones.reduce((sum, zone) => sum + zone.joists, 0)} joists over it`) : level.roof ? 'pitched roof over it' : null,
                  markups.length ? `${markups.length} steel ${markups.length === 1 ? 'beam' : 'beams'}` : null,
                ]
                  .filter(Boolean)
                  .join(', ') + '. Click a floor area, wall or truss to highlight it, then Add to chat.'
              : ''}
      </p>
      <div ref={cardRef}>
        {selectedZone ? <ZoneCard zone={selectedZone} /> : null}
        {selectedRun && <RunCard run={selectedRun} />}
        {selectedLine && <LineCard line={selectedLine} floor={floor} />}
        {chatSelection && !('error' in chatSelection) ? (
          <div className="fe__card">
            <header>
              <b>Ask about this highlighted area</b>
              <span>Add it to the UniQube AI chat. Proposed changes stay on this area and wait for Apply.</span>
            </header>
            <GeometryChatActions selection={chatSelection} />
          </div>
        ) : null}
      </div>
    </>
  )
}

function SuperPlanSvg({
  foundation,
  result,
  levelId,
  runs,
  floor,
  markups,
  flaggedZones,
  layers,
  selected,
  onSelect,
}: {
  foundation: EngineResult
  result: SuperResult
  levelId: string
  runs: WallRunResult[]
  floor: FloorResult | null
  markups: SuperResult['hrsMarkups']
  flaggedZones: Set<string>
  layers: { walls: boolean; framing: boolean; hrs: boolean; foundation: boolean }
  selected: PlanSelection
  onSelect: (s: PlanSelection) => void
}) {
  const poly = foundation.footprint.polygon
  const box = useMemo(() => {
    const xs = poly.map((p) => p.x)
    const ys = poly.map((p) => p.y)
    const pad = 1500
    return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad }
  }, [poly])
  if (!poly.length) return <p className="fe__error">No building outline was found on the plan, so there is nothing to draw.</p>
  const w = box.x1 - box.x0
  const h = box.y1 - box.y0
  const stroke = Math.max(40, w / 900)
  const zoneById = new Map(foundation.zones.map((z) => [z.id, z]))
  const zoneDirection = (zoneId: string): 'x' | 'y' => {
    const z = zoneById.get(zoneId)
    if (!z) return 'x'
    return foundation.decisions.find((d) => d.zoneId === zoneId)?.direction ?? (z.Lx <= z.Ly ? 'x' : 'y')
  }
  const splits: Record<string, number> = {}
  for (const m of markups) {
    if (m.status === 'accepted' && m.id.startsWith(`HRS-SPAN-${levelId}-`)) splits[m.entityIds[0]] = Math.max(1, Math.round(m.quantity ?? m.suggestedQuantity))
  }
  const spacing = result.settings.studSpacingMm
  const fontSize = Math.max(250, w / 60)
  const ext = { x0: box.x0 + 1500, y0: box.y0 + 1500, x1: box.x1 - 1500, y1: box.y1 - 1500 }
  const dimOff = 700
  const dimText = Math.max(320, w / 50)

  return (
    <svg className="fe__svg ss__svg" viewBox={`${box.x0} ${box.y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" onClick={() => onSelect(null)}>
      <polygon points={poly.map((p) => `${p.x},${p.y}`).join(' ')} fill="#f8fafc" stroke="#334155" strokeWidth={stroke} />

      {layers.foundation &&
        foundation.elements.map((el) =>
          el.rects.map((r, i) => (
            <rect key={`${el.id}-${i}`} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={el.type === 'pad' ? 'rgba(220,38,38,0.55)' : el.type === 'column' ? '#EA580C' : el.type === 'slab' ? 'none' : 'rgba(234,88,12,0.42)'} stroke={el.type === 'slab' ? 'none' : '#C2410C'} strokeWidth={stroke}>
              <title>
                {el.type}: {Object.entries(el.section).map(([k, v]) => `${k} ${v}`).join(', ')}
              </title>
            </rect>
          )),
        )}

      <g stroke="#64748b" strokeWidth={stroke / 3} fill="#64748b" fontSize={dimText}>
        <line x1={ext.x0} y1={ext.y1 + dimOff} x2={ext.x1} y2={ext.y1 + dimOff} />
        <line x1={ext.x0} y1={ext.y1 + dimOff - 200} x2={ext.x0} y2={ext.y1 + dimOff + 200} />
        <line x1={ext.x1} y1={ext.y1 + dimOff - 200} x2={ext.x1} y2={ext.y1 + dimOff + 200} />
        <text x={(ext.x0 + ext.x1) / 2} y={ext.y1 + dimOff + dimText * 1.3} textAnchor="middle" stroke="none">
          {((ext.x1 - ext.x0) / 1000).toFixed(2)} m
        </text>
        <line x1={ext.x1 + dimOff} y1={ext.y0} x2={ext.x1 + dimOff} y2={ext.y1} />
        <line x1={ext.x1 + dimOff - 200} y1={ext.y0} x2={ext.x1 + dimOff + 200} y2={ext.y0} />
        <line x1={ext.x1 + dimOff - 200} y1={ext.y1} x2={ext.x1 + dimOff + 200} y2={ext.y1} />
        <text x={ext.x1 + dimOff + dimText * 0.5} y={(ext.y0 + ext.y1) / 2} textAnchor="start" dominantBaseline="middle" stroke="none">
          {((ext.y1 - ext.y0) / 1000).toFixed(2)} m
        </text>
      </g>

      {foundation.zones.map((z) => {
        const flagged = flaggedZones.has(z.id)
        const colour = flagged ? PLAN_COLOUR.flagged : PLAN_COLOUR.zone
        const isSel = selected?.kind === 'zone' && selected.id === z.id
        return (
          <g
            key={z.id}
            className="fe__zone"
            onClick={(e) => {
              e.stopPropagation()
              onSelect({ kind: 'zone', id: z.id })
            }}
          >
            <rect className={isSel ? 'is-geom-selected' : undefined} x={z.bbox.x0} y={z.bbox.y0} width={z.Lx} height={z.Ly} fill={colour} fillOpacity={isSel ? 0.5 : flagged ? 0.34 : 0.22} stroke={isSel ? '#0f172a' : colour} strokeWidth={isSel ? stroke * 2.4 : stroke * 1.2} strokeDasharray={`${stroke * 3} ${stroke * 3}`}>
              <title>
                Floor area {(z.Lx / 1000).toFixed(2)} × {(z.Ly / 1000).toFixed(2)} m, spans {zoneDirection(z.id) === 'x' ? 'left to right' : 'top to bottom'}
              </title>
            </rect>
            {flagged && (
              <text x={(z.bbox.x0 + z.bbox.x1) / 2} y={(z.bbox.y0 + z.bbox.y1) / 2} textAnchor="middle" fontSize={fontSize} fill={PLAN_COLOUR.flagged} fontWeight={700}>
                Long span
              </text>
            )}
          </g>
        )
      })}

      {layers.framing &&
        floor &&
        floor.family === 'truss' &&
        floor.trussLines.map((line) => {
          const zones = line.zoneIds.map((id) => zoneById.get(id)).filter((z): z is NonNullable<typeof z> => Boolean(z))
          if (!zones.length) return null
          const from = Math.min(...zones.map((z) => (line.direction === 'x' ? z.bbox.x0 : z.bbox.y0)))
          const to = Math.max(...zones.map((z) => (line.direction === 'x' ? z.bbox.x1 : z.bbox.y1)))
          const isSel = selected?.kind === 'line' && selected.id === line.id
          return (
            <line
              key={line.id}
              className="ss__line"
              x1={line.direction === 'x' ? from : line.positionMm}
              y1={line.direction === 'x' ? line.positionMm : from}
              x2={line.direction === 'x' ? to : line.positionMm}
              y2={line.direction === 'x' ? line.positionMm : to}
              stroke={PLAN_COLOUR.truss}
              strokeOpacity={1}
              strokeWidth={isSel ? stroke * 2.4 : stroke * 1.4}
              onClick={(e) => {
                e.stopPropagation()
                onSelect({ kind: 'line', id: line.id })
              }}
            >
              <title>
                Truss, {line.pieces.length} piece{line.pieces.length === 1 ? '' : 's'} · {line.spansMm.map((s) => (s / 1000).toFixed(2)).join(' + ')} m
              </title>
            </line>
          )
        })}

      {layers.framing &&
        floor &&
        floor.family === 'c_joist' &&
        foundation.zones.map((z) => {
          const dir = zoneDirection(z.id)
          const lines: number[] = []
          const start = dir === 'x' ? z.bbox.y0 : z.bbox.x0
          const end = dir === 'x' ? z.bbox.y1 : z.bbox.x1
          for (let pos = start; pos <= end + 1; pos += spacing) lines.push(pos)
          return (
            <g key={`J-${z.id}`} stroke={PLAN_COLOUR.joist} strokeOpacity={0.9} strokeWidth={stroke * 1.1}>
              {lines.map((pos) => (
                <line key={pos} x1={dir === 'x' ? z.bbox.x0 : pos} y1={dir === 'x' ? pos : z.bbox.y0} x2={dir === 'x' ? z.bbox.x1 : pos} y2={dir === 'x' ? pos : z.bbox.y1} />
              ))}
            </g>
          )
        })}

      {layers.hrs &&
        markups.map((m) => {
          const colour = m.status === 'accepted' ? PLAN_COLOUR.beam : PLAN_COLOUR.suggested
          const title = [m.memberType, m.section, m.lengthMm ? `${(m.lengthMm / 1000).toFixed(2)} m` : null].filter(Boolean).join(', ')
          if (m.id.startsWith('HRS-SPAN-') || m.id.startsWith('HRS-VOID-')) {
            const target = zoneById.get(m.entityIds[0]) ?? foundation.rooms.find((r) => r.id === m.entityIds[0])
            if (!target) return null
            const bbox = target.bbox
            if (m.id.startsWith('HRS-VOID-')) {
              return (
                <rect key={m.id} x={bbox.x0} y={bbox.y0} width={bbox.x1 - bbox.x0} height={bbox.y1 - bbox.y0} fill="none" stroke={colour} strokeWidth={stroke * 1.5} strokeDasharray={`${stroke * 4} ${stroke * 2}`}>
                  <title>{title}</title>
                </rect>
              )
            }
            const dir = zoneDirection(target.id)
            const q = m.status === 'accepted' ? (splits[target.id] ?? 1) : Math.max(1, Math.round(m.suggestedQuantity))
            const span = dir === 'x' ? bbox.x1 - bbox.x0 : bbox.y1 - bbox.y0
            return (
              <g key={m.id} stroke={colour} strokeWidth={stroke * 2} strokeDasharray={`${stroke * 5} ${stroke * 2.5}`}>
                <title>{title}</title>
                {Array.from({ length: q }, (_, k) => {
                  const at = (dir === 'x' ? bbox.x0 : bbox.y0) + (span * (k + 1)) / (q + 1)
                  return <line key={k} x1={dir === 'x' ? at : bbox.x0} y1={dir === 'x' ? bbox.y0 : at} x2={dir === 'x' ? at : bbox.x1} y2={dir === 'x' ? bbox.y1 : at} />
                })}
                {m.section && (
                  <text x={(bbox.x0 + bbox.x1) / 2} y={bbox.y1 - fontSize * 0.6} textAnchor="middle" fontSize={fontSize} fill={colour} stroke="none" fontWeight={700}>
                    {q} × {m.section}
                  </text>
                )}
              </g>
            )
          }
          const run = runs.find((r) => r.id === m.entityIds[0])
          if (!run) return null
          const cx = run.axis === 'h' ? (run.a + run.b) / 2 : run.pos
          const cy = run.axis === 'h' ? run.pos : (run.a + run.b) / 2
          const r = stroke * 5
          return (
            <g key={m.id} fill={m.id.startsWith('HRS-OPEN-') ? PLAN_COLOUR.opening : colour} stroke="#fff" strokeWidth={stroke / 2}>
              <title>{title}</title>
              <polygon points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`} />
            </g>
          )
        })}

      {layers.walls &&
        runs.map((run) => {
          const isSel = selected?.kind === 'run' && selected.id === run.id
          const t = run.external ? stroke * 2.4 : stroke * 1.6
          const x = run.axis === 'h' ? run.a : run.pos - t / 2
          const y = run.axis === 'h' ? run.pos - t / 2 : run.a
          return (
            <rect
              key={run.id}
              className="fe__wall"
              x={x}
              y={y}
              width={run.axis === 'h' ? run.b - run.a : t}
              height={run.axis === 'h' ? t : run.b - run.a}
              fill={RUN_COLOUR[run.status] ?? RUN_COLOUR.NLB}
              stroke={isSel ? '#111827' : 'none'}
              strokeWidth={stroke}
              onClick={(e) => {
                e.stopPropagation()
                onSelect({ kind: 'run', id: run.id })
              }}
            >
              <title>
                {run.id} · {run.status} · {run.section} · {(run.lengthMm / 1000).toFixed(2)} m × H {run.heightMm} mm · {run.panels} panel{run.panels === 1 ? '' : 's'} · openings {run.openings.length}
              </title>
            </rect>
          )
        })}

      {foundation.rooms.map((r) => (
        <text key={r.id} x={(r.bbox.x0 + r.bbox.x1) / 2} y={r.bbox.y0 + Math.max(300, w / 60) * 1.4} textAnchor="middle" fontSize={Math.max(220, w / 80)} fill="#64748b">
          {r.label === 'UNLABELLED' ? '' : r.label}
        </text>
      ))}
    </svg>
  )
}

function ZoneCard({ zone }: { zone: { Lx: number; Ly: number } }) {
  return (
    <div className="fe__card">
      <header>
        <b>
          Floor area {(zone.Lx / 1000).toFixed(2)} × {(zone.Ly / 1000).toFixed(2)} m
        </b>
        <span>Highlighted on the plan. Add it to the chat to ask for a change to this area.</span>
      </header>
    </div>
  )
}

function RunCard({ run }: { run: WallRunResult }) {
  return (
    <div className="fe__card">
      <header>
        <b>
          {run.external ? 'External' : 'Internal'} wall, {(run.lengthMm / 1000).toFixed(2)} m long, {run.heightMm} mm high
        </b>
        <span>{run.status === 'LB' ? 'Carries load' : 'Light partition'}</span>
      </header>
      <dl className="ss__facts">
        <dt>Section</dt>
        <dd>{run.section}</dd>
        <dt>Panels</dt>
        <dd>
          {run.panels} of {run.panelLengthMm} mm
        </dd>
        <dt>Studs</dt>
        <dd>
          {run.studsRegular + run.studsJamb + run.studsJunction}, of which {run.studsJamb} at openings and {run.studsJunction} at corners
        </dd>
        <dt>Openings</dt>
        <dd>{run.openings.length ? run.openings.map((o) => `${o} mm`).join(', ') : 'None'}</dd>
        <dt>Weight</dt>
        <dd>{Math.round(run.kg).toLocaleString('en-AE')} kg</dd>
      </dl>
    </div>
  )
}

function LineCard({ line, floor }: { line: TrussLineResult; floor: FloorResult | null }) {
  return (
    <div className="fe__card">
      <header>
        <b>Truss line, {line.spansMm.map((s) => (s / 1000).toFixed(2)).join(' + ')} m</b>
        <span>{floor?.section}</span>
      </header>
      <dl className="ss__facts">
        <dt>Pieces</dt>
        <dd>{line.pieces.map((piece) => `${(piece.lengthMm / 1000).toFixed(2)} m`).join(', ')}</dd>
        <dt>Steel in it</dt>
        <dd>{(line.totalMm / 1000).toFixed(1)} m of members</dd>
      </dl>
    </div>
  )
}
