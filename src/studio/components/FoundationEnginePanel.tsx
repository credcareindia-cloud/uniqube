import { plainBasis } from '../lib/engineBill'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useAppStore } from '../store'
import { runEstimate, useEngineState } from '../lib/autoRun'
import { floorsFromCount } from '../lib/elements'
import { roundedBoq } from '../lib/foundation/engine'
import { applyPlanRevision, describePlan } from '../lib/foundation/revise'
import { PARAMETER_TABLE, foundationTypeName } from '../lib/foundation/rules'
import { listPlanCandidates, loadEngineState, saveEngineState, type EngineState, type PlanCandidate } from '../lib/foundation/run'
import type { EngineResult, FramingDecision, FramingZone, Wall } from '../lib/foundation/types'
import type { JobInputs } from '../types'
import { EngineHead, EngineNotes, EngineTabs, EngineWait, qtyText } from './EngineBits'
import { readSession } from './OsChrome'
import { GeometryChatActions } from './GeometryChatActions'
import { PlanRevisionChat } from './PlanRevisionChat'
import { selectionFromFoundation } from '../lib/geometrySelection'
import { FloorScopeNote } from './FloorScopeNote'

type Tab = 'quantities' | 'walls' | 'rebar'
type Selection = { kind: 'zone' | 'wall'; id: string } | null

const CLASS_COLOUR: Record<string, string> = { LB: '#DC2626', SHEAR: '#7C3AED', NLB: '#2563EB', REVIEW: '#EA580C' }
const CLASS_NAME: Record<string, string> = { LB: 'Carries load', SHEAR: 'Shear wall', NLB: 'Light partition', REVIEW: 'Not sure' }
const ZONE_COLOUR: Record<FramingDecision['status'], string> = { auto: '#15803D', 'tie-break': '#15803D', flagged: '#EA580C', 'engineer-set': '#1D4ED8', none: '#94A3B8' }
const ELEMENT_NAME: Record<string, string> = { pad: 'Pad footing', column: 'Column', slab: 'Slab', strip: 'Strip footing', wall: 'Foundation wall', beam: 'Ground beam', 'tie-beam': 'Tie beam' }

export function FoundationEnginePanel({ projectId }: { projectId: string }) {
  const readyCount = useAppStore((s) => s.documents.filter((doc) => doc.status === 'ready' && doc.analysis).length)
  const { state, error, edit } = useEngineState('foundation', projectId, loadEngineState, saveEngineState)
  const [tab, setTab] = useState<Tab>('quantities')
  const [showValues, setShowValues] = useState(false)
  const [showFoundation, setShowFoundation] = useState(true)
  const [selected, setSelected] = useState<Selection>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [plans, setPlans] = useState<PlanCandidate[] | null>(null)
  const [beam, setBeam] = useState({ axis: 'h' as 'h' | 'v', pos: '', a: '', b: '' })
  const latest = useRef<EngineState | null>(null)
  latest.current = state
  const user = readSession()?.name ?? 'Estimator'

  useEffect(() => {
    if (!showValues) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setShowValues(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showValues])

  useEffect(() => {
    if (!showValues || !readyCount) return
    let alive = true
    listPlanCandidates()
      .then((list) => alive && setPlans(list))
      .catch(() => alive && setPlans([]))
    return () => {
      alive = false
    }
  }, [showValues, readyCount])

  const result = state?.result ?? null
  useEffect(() => {
    if (selected) cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])
  if (!state || !result) return <EngineWait title="Sub structure" error={error} loading={!state} />

  const { overrides, inputs } = state
  const setOverrides = (patch: (current: EngineState['overrides']) => Partial<EngineState['overrides']>) => edit((s) => ({ ...s, overrides: { ...s.overrides, ...patch(s.overrides) } }))
  const without = <T,>(map: Record<string, T>, key: string) => Object.fromEntries(Object.entries(map).filter(([id]) => id !== key)) as Record<string, T>
  const setDirection = (id: string, direction: 'x' | 'y' | null) => setOverrides((o) => ({ directions: direction ? { ...o.directions, [id]: direction } : without(o.directions, id) }))
  const setWallClass = (id: string, cls: 'LB' | 'NLB' | null) => setOverrides((o) => ({ wallClasses: cls ? { ...o.wallClasses, [id]: cls } : without(o.wallClasses, id) }))
  const toggleSupport = (id: string) => setOverrides((o) => ({ promotedWallIds: o.promotedWallIds.includes(id) ? o.promotedWallIds.filter((item) => item !== id) : [...o.promotedWallIds, id] }))
  const addBeam = () => {
    const [pos, a, b] = [beam.pos, beam.a, beam.b].map((value) => (value.trim() === '' ? NaN : Number(value)))
    if (![pos, a, b].every(Number.isFinite) || a === b) return
    setOverrides((o) => {
      const next = 1 + Math.max(0, ...o.beams.map((item) => Number(/\d+$/.exec(item.id)?.[0] ?? 0)))
      return { beams: [...o.beams, { id: `BEAM-${next}`, axis: beam.axis, pos, a: Math.min(a, b), b: Math.max(a, b) }] }
    })
    setBeam({ ...beam, pos: '', a: '', b: '' })
  }
  const edited = Object.keys(overrides.directions).length + overrides.promotedWallIds.length + overrides.beams.length + Object.keys(overrides.wallClasses).length > 0

  const revise = async (patch: unknown) => {
    const applied = applyPlanRevision(latest.current ?? state, patch, user)
    if ('error' in applied) return applied
    const next = applied.state.inputs
    const store = useAppStore.getState()
    // Floors, plinth, soil and load live in Settings, so the change goes there too.
    store.setProjectContext({
      floors: floorsFromCount(next.storeyCount, store.projectContext.floors),
      jobInputs: { ...(store.projectContext.jobInputs as JobInputs), plinthAboveNglMm: next.plinthAboveNglMm, soilBearingKpa: next.soilBearingKpa, lineLoadKnM: next.lineLoadPerStoreyKnM },
    })
    edit(() => applied.state)
    if (!(await runEstimate(projectId))) return { error: 'The plan could not be redrawn with that change.' }
    const drawn = (await loadEngineState(projectId)).result
    if (!drawn) return { error: 'The plan could not be redrawn with that change.' }
    return {
      applied: applied.summary,
      scale: drawn.scale.label,
      areaM2: Math.round(drawn.footprint.areaM2 * 100) / 100,
      foundationType: drawn.foundationType,
      walls: drawn.walls.length,
      zones: drawn.zones.length,
      flags: drawn.flags.map((flag) => flag.message),
      note: 'The plan and every quantity after it have been worked out again.',
    }
  }

  const zone = selected?.kind === 'zone' ? result.zones.find((item) => item.id === selected.id) : null
  const wall = selected?.kind === 'wall' ? result.walls.find((item) => item.id === selected.id) : null
  const scaleOpen = !overrides.scaleConfirmed && result.flags.some((flag) => flag.code === 'F-SCALE')

  return (
    <div className="fe">
      <EngineHead title="Sub structure" facts={[`${Math.round(result.footprint.areaM2)} m² footprint`, foundationTypeName(result.foundationType), `Scale ${result.scale.label}`]}>
        <button type="button" className="os-btn" aria-haspopup="dialog" onClick={() => setShowValues(true)}>
          <SlidersHorizontal size={14} /> Foundation type and values
        </button>
      </EngineHead>
      {showValues ? <ValuesDialog state={state} plans={plans} edit={edit} onClose={() => setShowValues(false)} /> : null}
      {error ? <p className="projects__error">{error}</p> : null}
      <FloorScopeNote stage="sub structure" />

      <div className="fe__body">
        <div className="fe__plan">
          <div className="fe__plan-bar">
            <span className="fe__legend">
              <i style={{ background: CLASS_COLOUR.LB }} /> Carries load <i style={{ background: CLASS_COLOUR.NLB }} /> Light partition <i style={{ background: ZONE_COLOUR.auto }} /> Floor span
              {result.decisions.some((item) => item.status === 'flagged') ? (
                <>
                  <i style={{ background: ZONE_COLOUR.flagged }} /> Long span, beam added
                </>
              ) : null}
            </span>
            <label className="fe__check">
              <input type="checkbox" checked={showFoundation} onChange={(e) => setShowFoundation(e.target.checked)} /> Footings
            </label>
          </div>
          <PlanOverlay result={result} overrides={overrides} selected={selected} onSelect={setSelected} showFoundation={showFoundation} />
          <p className="fe__muted">Click a wall or a floor area to highlight it. Add the highlighted area to the chat to ask for a change.</p>
          <div ref={cardRef}>
            {zone ? <ZoneCard zone={zone} result={result} override={overrides.directions[zone.id]} onSet={(d) => setDirection(zone.id, d)} projectId={projectId} /> : null}
            {wall ? <WallCard wall={wall} result={result} override={overrides.wallClasses[wall.id]} promoted={overrides.promotedWallIds.includes(wall.id)} onClass={(c) => setWallClass(wall.id, c)} onPromote={() => toggleSupport(wall.id)} projectId={projectId} /> : null}
          </div>
          {edited ? (
            <p>
              <button type="button" className="os-btn" onClick={() => setOverrides(() => ({ directions: {}, promotedWallIds: [], beams: [], wallClasses: {} }))}>
                <RotateCcw size={14} /> Undo all my changes to this plan
              </button>
            </p>
          ) : null}
          <details className="engine-more">
            <summary>Add a beam that carries the floor</summary>
            <div className="fe__beam">
              <select aria-label="Beam direction" value={beam.axis} onChange={(e) => setBeam({ ...beam, axis: e.target.value as 'h' | 'v' })}>
                <option value="h">Left to right</option>
                <option value="v">Top to bottom</option>
              </select>
              <input type="number" placeholder={beam.axis === 'h' ? 'y, mm' : 'x, mm'} aria-label="Beam position in mm" value={beam.pos} onChange={(e) => setBeam({ ...beam, pos: e.target.value })} />
              <input type="number" placeholder="from, mm" aria-label="Beam start in mm" value={beam.a} onChange={(e) => setBeam({ ...beam, a: e.target.value })} />
              <input type="number" placeholder="to, mm" aria-label="Beam end in mm" value={beam.b} onChange={(e) => setBeam({ ...beam, b: e.target.value })} />
              <button type="button" className="os-btn" onClick={addBeam}>
                Add
              </button>
              {overrides.beams.map((item) => (
                <span key={item.id} className="fe__chip">
                  {item.axis === 'h' ? 'y' : 'x'} {item.pos}, {item.a} to {item.b}
                  <button type="button" onClick={() => setOverrides((o) => ({ beams: o.beams.filter((other) => other.id !== item.id) }))} aria-label={`Remove beam at ${item.pos}`}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          </details>
          <details className="engine-more">
            <summary>Change the plan by describing it</summary>
            <PlanRevisionChat projectId={projectId} context={() => describePlan(latest.current ?? state)} onRevise={revise} />
          </details>
        </div>

        <div className="fe__side">
          <EngineTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              ['quantities', 'Quantities'],
              ['walls', 'Walls'],
              ['rebar', 'Reinforcement'],
            ]}
          />
          <div className="fe__tab">
            {tab === 'quantities' ? (
              <>
                {scaleOpen ? (
                  <div className="engine-ask">
                    <span>
                      The plan is measured at <strong>{result.scale.label}</strong>. Is that the scale of the drawing?
                    </span>
                    <button type="button" className="os-btn os-btn--primary" onClick={() => setOverrides(() => ({ scaleConfirmed: true }))}>
                      Yes, it is right
                    </button>
                  </div>
                ) : null}
                <EngineNotes notes={result.flags.filter((flag) => !(scaleOpen && flag.code === 'F-SCALE')).map((flag, i) => ({ id: `${flag.code}-${i}`, text: flag.message, serious: flag.severity === 'stop' }))} />
                <Quantities result={result} storeys={inputs.storeyCount} />
              </>
            ) : tab === 'walls' ? (
              <WallsTab result={result} overrides={overrides} onSelect={(id) => setSelected({ kind: 'wall', id })} />
            ) : (
              <RebarTab result={result} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function ValuesDialog({ state, plans, edit, onClose }: { state: EngineState; plans: PlanCandidate[] | null; edit: (patch: (current: EngineState) => EngineState) => void; onClose: () => void }) {
  const { inputs } = state
  return createPortal(
    <div className="pages-backdrop" style={{ zIndex: 4000 }} onMouseDown={onClose}>
      <div className="pages-dialog ss-params" role="dialog" aria-modal="true" aria-labelledby="sub-values-title" onMouseDown={(event) => event.stopPropagation()}>
        <header className="pages-dialog__head">
          <div>
            <h2 id="sub-values-title">Foundation type and values</h2>
            <p>These apply to this project only. Leave a value empty to use the usual figure shown in grey.</p>
          </div>
          <button type="button" className="pages-dialog__close" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="fe__params">
          <div className="fe__inputs">
            <label className="fe__wide">
              Foundation type
              <select value={inputs.foundationType} onChange={(e) => edit((s) => ({ ...s, inputs: { ...s.inputs, foundationType: Number(e.target.value) as 1 | 2 | 3 } }))}>
                {([1, 2, 3] as const).map((type) => (
                  <option key={type} value={type}>
                    {foundationTypeName(type)}
                  </option>
                ))}
              </select>
            </label>
            <label className="fe__wide">
              Floor plan to measure
              <select value={state.planKey ?? ''} onChange={(e) => edit((s) => ({ ...s, planKey: e.target.value || null }))}>
                <option value="">{plans ? 'Find the ground floor plan' : 'Reading the drawings…'}</option>
                {(plans ?? []).map((plan) => (
                  <option key={plan.key} value={plan.key}>
                    {plan.title ?? 'Plan'}, {plan.drawingNo ?? plan.fileName}, page {plan.pageNumber}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="fe__params-grid">
            {PARAMETER_TABLE.filter((row) => typeof row.value === 'number').map((row) => (
              <label key={row.id}>
                <span>
                  {row.label ?? row.id.replace(/_/g, ' ')} <small>{row.unit}</small>
                </span>
                <input
                  type="number"
                  placeholder={String(row.value)}
                  value={inputs.parameterOverrides[row.id] ?? ''}
                  onChange={(e) => {
                    const value = e.target.value === '' ? null : Number(e.target.value)
                    edit((s) => {
                      const parameterOverrides = { ...s.inputs.parameterOverrides }
                      if (value == null) delete parameterOverrides[row.id]
                      else parameterOverrides[row.id] = value
                      return { ...s, inputs: { ...s.inputs, parameterOverrides } }
                    })
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ——— overlay ———

function PlanOverlay({ result, overrides, selected, onSelect, showFoundation }: { result: EngineResult; overrides: EngineState['overrides']; selected: { kind: 'zone' | 'wall'; id: string } | null; onSelect: (s: { kind: 'zone' | 'wall'; id: string } | null) => void; showFoundation: boolean }) {
  const poly = result.footprint.polygon
  const box = useMemo(() => {
    const xs = poly.map((p) => p.x)
    const ys = poly.map((p) => p.y)
    const pad = 1500
    return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad }
  }, [poly])
  if (!poly.length) return <p className="fe__error">No building outline was found on the plan, so there is nothing to draw.</p>
  const w = box.x1 - box.x0
  const h = box.y1 - box.y0
  const classOf = (id: string) => overrides.wallClasses[id] ?? result.wallClasses.find((c) => c.wallId === id)?.class ?? 'NLB'
  const stroke = Math.max(40, w / 900)
  return (
    <svg className="fe__svg" viewBox={`${box.x0} ${box.y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" onClick={() => onSelect(null)}>
      <polygon points={poly.map((p) => `${p.x},${p.y}`).join(' ')} fill="#f8fafc" stroke="#334155" strokeWidth={stroke} />
      {showFoundation &&
        result.elements.map((el) =>
          el.rects.map((r, i) => (
            <rect key={`${el.id}-${i}`} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={el.type === 'pad' ? 'rgba(220,38,38,0.55)' : el.type === 'column' ? '#EA580C' : el.type === 'slab' ? 'none' : 'rgba(234,88,12,0.42)'} stroke={el.type === 'slab' ? 'none' : '#C2410C'} strokeWidth={stroke}>
              <title>
                {ELEMENT_NAME[el.type] ?? el.type}: {Object.entries(el.section).map(([k, v]) => `${k} ${v}`).join(', ')}
              </title>
            </rect>
          )),
        )}
      {result.zones.map((z) => {
        const d = result.decisions.find((x) => x.zoneId === z.id)
        const status = d?.status ?? 'none'
        const dir = overrides.directions[z.id] ?? d?.direction
        const cx = (z.bbox.x0 + z.bbox.x1) / 2
        const cy = (z.bbox.y0 + z.bbox.y1) / 2
        const len = Math.min(z.Lx, z.Ly) * 0.35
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
            <rect className={isSel ? 'is-geom-selected' : undefined} x={z.bbox.x0} y={z.bbox.y0} width={z.Lx} height={z.Ly} fill={ZONE_COLOUR[status]} fillOpacity={isSel ? 0.5 : 0.32} stroke={isSel ? '#0f172a' : ZONE_COLOUR[status]} strokeWidth={isSel ? stroke * 2.6 : stroke * 1.3} strokeDasharray={status === 'none' ? `${stroke * 3} ${stroke * 3}` : undefined} />
            {dir && (
              <g stroke={ZONE_COLOUR[status]} strokeWidth={stroke} fill="none">
                {dir === 'x' ? (
                  <>
                    <line x1={cx - len} y1={cy} x2={cx + len} y2={cy} />
                    <polyline points={`${cx + len - stroke * 3},${cy - stroke * 3} ${cx + len},${cy} ${cx + len - stroke * 3},${cy + stroke * 3}`} />
                    <polyline points={`${cx - len + stroke * 3},${cy - stroke * 3} ${cx - len},${cy} ${cx - len + stroke * 3},${cy + stroke * 3}`} />
                  </>
                ) : (
                  <>
                    <line x1={cx} y1={cy - len} x2={cx} y2={cy + len} />
                    <polyline points={`${cx - stroke * 3},${cy + len - stroke * 3} ${cx},${cy + len} ${cx + stroke * 3},${cy + len - stroke * 3}`} />
                    <polyline points={`${cx - stroke * 3},${cy - len + stroke * 3} ${cx},${cy - len} ${cx + stroke * 3},${cy - len + stroke * 3}`} />
                  </>
                )}
              </g>
            )}
            <text x={cx} y={cy + (dir === 'x' ? stroke * 8 : 0)} textAnchor="middle" fontSize={Math.max(250, w / 60)} fill="#1c2430">
              {d?.spanMm ? `${(d.spanMm / 1000).toFixed(2)} m` : status === 'flagged' ? 'Long span' : ''}
            </text>
          </g>
        )
      })}
      {result.walls.map((wl) => {
        const cls = classOf(wl.id)
        const isSel = selected?.kind === 'wall' && selected.id === wl.id
        const t = Math.max(wl.thickness, stroke * 1.5)
        const x = wl.axis === 'h' ? wl.a : wl.pos - t / 2
        const y = wl.axis === 'h' ? wl.pos - t / 2 : wl.a
        return (
          <rect
            key={wl.id}
            className="fe__wall"
            x={x}
            y={y}
            width={wl.axis === 'h' ? wl.length : t}
            height={wl.axis === 'h' ? t : wl.length}
            fill={CLASS_COLOUR[cls]}
            stroke={isSel ? '#111827' : overrides.promotedWallIds.includes(wl.id) ? '#EA580C' : 'none'}
            strokeWidth={stroke}
            onClick={(e) => {
              e.stopPropagation()
              onSelect({ kind: 'wall', id: wl.id })
            }}
          >
            <title>
              {CLASS_NAME[cls] ?? cls}, {(wl.length / 1000).toFixed(2)} m, {wl.openings.length} openings
            </title>
          </rect>
        )
      })}
      {overrides.beams.map((b) => (
        <line key={b.id} x1={b.axis === 'h' ? b.a : b.pos} y1={b.axis === 'h' ? b.pos : b.a} x2={b.axis === 'h' ? b.b : b.pos} y2={b.axis === 'h' ? b.pos : b.b} stroke="#EA580C" strokeWidth={stroke * 3} strokeDasharray={`${stroke * 4} ${stroke * 2}`} />
      ))}
      {result.rooms.map((r) => (
        <text key={r.id} x={(r.bbox.x0 + r.bbox.x1) / 2} y={r.bbox.y0 + Math.max(300, w / 60) * 1.4} textAnchor="middle" fontSize={Math.max(220, w / 80)} fill="#64748b">
          {r.label === 'UNLABELLED' ? '' : r.label}
        </text>
      ))}
    </svg>
  )
}

// ——— cards ———

function ZoneCard({ zone, result, override, onSet, projectId }: { zone: FramingZone; result: EngineResult; override?: 'x' | 'y'; onSet: (d: 'x' | 'y' | null) => void; projectId: string }) {
  const decision = result.decisions.find((item) => item.zoneId === zone.id)
  const now = override ?? decision?.direction
  const picked = selectionFromFoundation(projectId, result, 'zone', zone.id)
  return (
    <div className="fe__card">
      <header>
        <b>
          Floor area {(zone.Lx / 1000).toFixed(2)} × {(zone.Ly / 1000).toFixed(2)} m
        </b>
        <span>{decision?.spanMm ? `The floor spans ${(decision.spanMm / 1000).toFixed(2)} m` : 'No span set'}</span>
      </header>
      <GeometryChatActions selection={'error' in picked ? null : picked} />
      <div className="agents-chat__actions">
        <button type="button" className={clsx('os-btn', now === 'x' && 'is-on')} onClick={() => onSet('x')}>
          Span left to right
        </button>
        <button type="button" className={clsx('os-btn', now === 'y' && 'is-on')} onClick={() => onSet('y')}>
          Span top to bottom
        </button>
        {override ? (
          <button type="button" className="os-btn" onClick={() => onSet(null)}>
            Automatic
          </button>
        ) : null}
      </div>
    </div>
  )
}

function WallCard({ wall, result, override, promoted, onClass, onPromote, projectId }: { wall: Wall; result: EngineResult; override?: 'LB' | 'NLB'; promoted: boolean; onClass: (c: 'LB' | 'NLB' | null) => void; onPromote: () => void; projectId: string }) {
  const found = result.wallClasses.find((item) => item.wallId === wall.id)
  const now = override ?? found?.class
  const picked = selectionFromFoundation(projectId, result, 'wall', wall.id)
  return (
    <div className="fe__card">
      <header>
        <b>
          {wall.isExternal ? 'External wall' : 'Internal wall'}, {(wall.length / 1000).toFixed(2)} m
        </b>
        <span>
          {wall.thickness} mm thick. {wall.openings.length ? wall.openings.map((item) => `${item.type === 'gap' ? 'open way' : item.type} ${item.width} mm`).join(', ') : 'No openings'}
        </span>
      </header>
      {found?.reason ? <p>{found.reason}</p> : null}
      <GeometryChatActions selection={'error' in picked ? null : picked} />
      <div className="agents-chat__actions">
        <button type="button" className={clsx('os-btn', now === 'LB' && 'is-on')} onClick={() => onClass('LB')}>
          Carries load
        </button>
        <button type="button" className={clsx('os-btn', now === 'NLB' && 'is-on')} onClick={() => onClass('NLB')}>
          Light partition
        </button>
        {override ? (
          <button type="button" className="os-btn" onClick={() => onClass(null)}>
            Automatic
          </button>
        ) : null}
        {!wall.isExternal ? (
          <button type="button" className={clsx('os-btn', promoted && 'is-on')} aria-pressed={promoted} onClick={onPromote}>
            Floor rests on this wall
          </button>
        ) : null}
      </div>
    </div>
  )
}

// ——— tabs ———

function Quantities({ result, storeys }: { result: EngineResult; storeys: number }) {
  const rows = roundedBoq(result)
  if (!rows.length) return <p className="fe__muted">There are no quantities yet. The note above says what is missing.</p>
  return (
    <>
      {[...new Set(rows.map((row) => row.section))].map((section) => (
        <table key={section} className="fe__table">
          <thead>
            <tr>
              <th>{section}</th>
              <th className="is-num">Quantity</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((row) => row.section === section)
              .map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.description}
                    <small>
                      {plainBasis(row.basis)}
                      {row.wastePct ? `. ${row.wastePct}% waste added` : ''}
                    </small>
                  </td>
                  <td className="is-num">{qtyText(row.grossQty, row.unit)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
      <p className="fe__muted">Sized for {storeys === 1 ? 'one floor' : `${storeys} floors`} in the current estimate scope.</p>
    </>
  )
}

function WallsTab({ result, overrides, onSelect }: { result: EngineResult; overrides: EngineState['overrides']; onSelect: (id: string) => void }) {
  return (
    <table className="fe__table">
      <thead>
        <tr>
          <th>Wall</th>
          <th className="is-num">Length</th>
          <th className="is-num">Thickness</th>
          <th>Type</th>
        </tr>
      </thead>
      <tbody>
        {result.walls.map((wall, i) => {
          const cls = overrides.wallClasses[wall.id] ?? result.wallClasses.find((item) => item.wallId === wall.id)?.class ?? 'NLB'
          return (
            <tr key={wall.id} className="is-click" onClick={() => onSelect(wall.id)}>
              <td>
                <button type="button" className="link-btn" onClick={() => onSelect(wall.id)}>
                  {i + 1}. {wall.isExternal ? 'External' : 'Internal'}
                </button>
                <small>{wall.openings.length ? `${wall.openings.length} openings` : 'No openings'}</small>
              </td>
              <td className="is-num">{(wall.length / 1000).toFixed(2)} m</td>
              <td className="is-num">{wall.thickness} mm</td>
              <td style={{ color: CLASS_COLOUR[cls] }}>{CLASS_NAME[cls] ?? cls}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function RebarTab({ result }: { result: EngineResult }) {
  if (!result.rebar.length) return <p className="fe__muted">This foundation has no reinforcement worked out yet.</p>
  const byDia = new Map<number, number>()
  for (const row of result.rebar) byDia.set(row.barDia, (byDia.get(row.barDia) ?? 0) + row.totalKg)
  return (
    <>
      <table className="fe__table">
        <thead>
          <tr>
            <th>Where</th>
            <th>Bars</th>
            <th className="is-num">Weight</th>
          </tr>
        </thead>
        <tbody>
          {result.rebar.map((row, i) => (
            <tr key={i}>
              <td>
                {ELEMENT_NAME[row.elementType] ?? row.elementType}
                <small>{row.role}</small>
              </td>
              <td>
                T{row.barDia}
                {row.spacingMm ? ` every ${row.spacingMm} mm` : ''}
                <small>
                  {row.kgPerUnit} kg for each {row.perUnit.replace('m3', 'm³').replace('m2', 'm²')}
                </small>
              </td>
              <td className="is-num">{qtyText(row.totalKg, 'kg')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="fe__table">
        <thead>
          <tr>
            <th>By bar size</th>
            <th className="is-num">Weight</th>
          </tr>
        </thead>
        <tbody>
          {[...byDia.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([dia, kg]) => (
              <tr key={dia}>
                <td>T{dia}</td>
                <td className="is-num">{qtyText(kg, 'kg')}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </>
  )
}
