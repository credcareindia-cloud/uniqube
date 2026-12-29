import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useAutoRun, useEngineState } from '../lib/autoRun'
import type { EngineResult } from '../lib/foundation/types'
import { HRS_SECTIONS, nominalKgPerM, normaliseSection } from '../lib/superstructure/hrsSections'
import { SUPER_PARAMETER_TABLE } from '../lib/superstructure/rules'
import { loadFoundationForSuper, loadSuperState, saveSuperState, type SuperState } from '../lib/superstructure/run'
import type { AllowanceRow, HrsDecision, HrsManual, SuperResult, TrussLineResult } from '../lib/superstructure/types'
import { FloorScopeNote } from './FloorScopeNote'
import { EngineHead, EngineNotes, EngineTabs, EngineWait, qtyText } from './EngineBits'
import { readSession } from './OsChrome'
import { LevelsTab, num, type Change } from './SuperLevels'
import { SuperPlan } from './SuperPlan'

type Tab = 'quantities' | 'levels' | 'beams' | 'framing' | 'extras'

const kg = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('en-AE'))
const load = (projectId: string) => loadSuperState(projectId, 1)

export function SuperstructurePanel({ projectId }: { projectId: string }) {
  const epoch = useAutoRun((s) => s.epoch)
  const { state, error, edit } = useEngineState('superstructure', projectId, load, saveSuperState)
  const [foundation, setFoundation] = useState<EngineResult | null>(null)
  const [tab, setTab] = useState<Tab>('quantities')
  const user = readSession()?.name ?? 'Estimator'

  useEffect(() => {
    let alive = true
    loadFoundationForSuper(projectId)
      .then(({ result }) => alive && setFoundation(result))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId, epoch])

  const result = state?.result ?? null
  if (!state || !result || !foundation) return <EngineWait title="Super structure" error={error} loading={!state || Boolean(result && !foundation)} />

  const change: Change = (entity, from, to, patch) =>
    edit((s) => {
      const next = patch(s)
      return { ...next, overrides: { ...next.overrides, changeLog: [...next.overrides.changeLog, { at: new Date().toISOString(), user, entity, from, to }].slice(-200) } }
    })
  const { totals } = result
  const floors = result.levels.filter((level) => !level.skipped)
  const areaM2 = floors.reduce((sum, level) => sum + level.areaM2, 0)
  const beams = result.hrsMarkups.filter((item) => item.status !== 'deleted').length + result.hrsManual.length

  return (
    <div className="fe ss">
      <EngineHead
        title="Super structure"
        facts={[`${kg(totals.grossLgsKg)} kg light steel`, areaM2 > 0 ? `${(totals.grossLgsKg / areaM2).toFixed(1)} kg/m²` : '', `${kg(totals.hrsKg)} kg steel beams`, `${floors.length} ${floors.length === 1 ? 'floor' : 'floors'} measured`].filter(Boolean)}
      />
      {error ? <p className="projects__error">{error}</p> : null}
      <FloorScopeNote stage="super structure" measuredFloors={floors.length} />
      <div className="fe__body">
        <div className="fe__plan">
          <div className="ss__plan">
            <SuperPlan projectId={projectId} foundation={foundation} result={result} decisions={state.overrides.hrsDecisions} />
          </div>
        </div>
        <div className="fe__side">
          <EngineTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              ['quantities', 'Quantities'],
              ['levels', 'Floors and sections'],
              ['beams', `Steel beams${beams ? ` (${beams})` : ''}`],
              ['framing', 'Walls and framing'],
              ['extras', 'Extras'],
            ]}
          />
          <div className="fe__tab">
            {tab === 'quantities' ? (
              <>
                <EngineNotes
                  notes={[
                    ...result.missingInputs.map((text, i) => ({ id: `missing-${i}`, text: `Still needed: ${text}`, serious: true })),
                    ...result.flags.map((flag) => ({ id: flag.key, text: flag.message, serious: flag.severity === 'red' })),
                    ...result.notes.map((text, i) => ({ id: `note-${i}`, text })),
                  ]}
                />
                <Quantities result={result} />
              </>
            ) : tab === 'levels' ? (
              <>
                <LevelsTab state={state} change={change} />
                <DesignValues state={state} change={change} />
              </>
            ) : tab === 'beams' ? (
              <Beams result={result} state={state} change={change} />
            ) : tab === 'framing' ? (
              <>
                <WallsTable result={result} />
                <FloorsTab result={result} />
                <RoofTab result={result} />
              </>
            ) : (
              <AllowancesTab result={result} state={state} change={change} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Quantities({ result }: { result: SuperResult }) {
  return (
    <>
      <table className="fe__table">
        <thead>
          <tr>
            <th>Light steel by floor</th>
            <th className="is-num">Walls</th>
            <th className="is-num">Floor or roof above</th>
            <th className="is-num">Total</th>
          </tr>
        </thead>
        <tbody>
          {result.levels.map((level) => (
            <tr key={level.levelId}>
              <td>
                {level.name}
                {level.skipped ? <small>Left out: {level.skipped}</small> : null}
              </td>
              <td className="is-num">{kg(level.kg.wallsLb + level.kg.wallsNlb + level.kg.parapets)} kg</td>
              <td className="is-num">{kg(level.kg.floor + level.kg.roof + level.kg.balconies + level.kg.purlins + level.kg.bracing)} kg</td>
              <td className="is-num">
                <b>{kg(level.kg.total)} kg</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {[...new Set(result.boq.map((row) => row.group))].map((group) => (
        <table key={group} className="fe__table">
          <thead>
            <tr>
              <th>{group}</th>
              <th className="is-num">Quantity</th>
            </tr>
          </thead>
          <tbody>
            {result.boq
              .filter((row) => row.group === group)
              .map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.description}
                    <small>{[row.lgsSection, row.basis].filter(Boolean).join('. ')}</small>
                  </td>
                  <td className="is-num">{row.qty == null ? 'Not known' : qtyText(row.qty, row.unit)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
    </>
  )
}

function DesignValues({ state, change }: { state: SuperState; change: Change }) {
  return (
    <details className="engine-more">
      <summary>Design values</summary>
      <p className="fe__muted">Leave a value empty to use the usual figure shown in grey.</p>
      <div className="fe__params-grid">
        {SUPER_PARAMETER_TABLE.filter((row) => typeof row.value === 'number').map((row) => (
          <label key={row.id} title={row.note}>
            <span>
              {row.id.replace(/_/g, ' ')} <small>{row.unit}</small>
            </span>
            <input
              type="number"
              placeholder={String(row.value)}
              value={state.inputs.parameterOverrides[row.id] ?? ''}
              onChange={(e) => {
                const value = num(e.target.value)
                change(row.id, String(state.inputs.parameterOverrides[row.id] ?? ''), String(value ?? ''), (s) => {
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
    </details>
  )
}

// ——— steel beams ———

/** Section text plus the kg/m that goes with it: nominal from the name, otherwise whatever is already set. */
function sectionPatch(text: string, currentKgPerM: number | null): Partial<HrsDecision> {
  const section = text ? normaliseSection(text) : null
  const nominal = nominalKgPerM(section)
  return { section, kgPerM: nominal ?? currentKgPerM }
}

function HrsSectionSelect({ value, onChange }: { value: string; onChange: (section: string) => void }) {
  const known = HRS_SECTIONS.some((s) => s.designation === value)
  return (
    <select aria-label="Beam section" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a section</option>
      {(['UB', 'UC', 'PFC'] as const).map((family) => (
        <optgroup key={family} label={family}>
          {HRS_SECTIONS.filter((s) => s.family === family).map((s) => (
            <option key={s.designation} value={s.designation}>
              {s.designation}, {s.kgPerM} kg/m
            </option>
          ))}
        </optgroup>
      ))}
      {value && !known ? <option value={value}>{value}</option> : null}
    </select>
  )
}

/**
 * Sizes are picked by the run until a person changes one. From then on it is theirs, and so are the
 * posts under it, so a rerun never puts the automatic size back by itself.
 */
function beamEditor(state: SuperState, change: Change) {
  return (ids: string[], patch: (current: HrsDecision) => Partial<HrsDecision>) =>
    change('steel beam', ids.map((id) => state.overrides.hrsDecisions[id]?.section ?? 'open').join(', '), ids.join(', '), (s) => {
      const hrsDecisions = { ...s.overrides.hrsDecisions }
      let hrsManual = s.overrides.hrsManual
      for (const id of ids) {
        const current = hrsDecisions[id] ?? { status: 'suggested' as const, section: null, kgPerM: null, lengthMm: null, quantity: null }
        const next = { ...current, ...patch(current) }
        const automatic = next.status === 'suggested'
        hrsDecisions[id] = { ...next, auto: automatic }
        const post = `auto-post-${id}`
        if (next.status === 'deleted') hrsManual = hrsManual.filter((item) => item.id !== post)
        else hrsManual = hrsManual.map((item) => (item.id === post ? { ...item, auto: automatic } : item))
      }
      return { ...s, overrides: { ...s.overrides, hrsDecisions, hrsManual } }
    })
}

function Beams({ result, state, change }: { result: SuperResult; state: SuperState; change: Change }) {
  const set = beamEditor(state, change)
  const levelName = (id: string) => result.levels.find((level) => level.levelId === id)?.name ?? id
  const beams = result.hrsMarkups.map((item) => ({ ...item, ...(state.overrides.hrsDecisions[item.id] ?? {}) }))
  const types = [...new Set(beams.map((item) => item.memberType))]
  const manual = state.overrides.hrsManual
  const patchManual = (id: string, patch: Partial<HrsManual>) => change('extra steel', '', id, (s) => ({ ...s, overrides: { ...s.overrides, hrsManual: s.overrides.hrsManual.map((item) => (item.id === id ? { ...item, ...patch, auto: false } : item)) } }))
  const addManual = () =>
    change('extra steel', '', 'added', (s) => ({
      ...s,
      overrides: { ...s.overrides, hrsManual: [...s.overrides.hrsManual, { id: `HRS-M${Date.now().toString(36)}`, description: '', levelId: s.inputs.levels[0].id, section: '', kgPerM: null, lengthMm: null, quantity: 1, directKg: null }] },
    }))
  return (
    <>
      <p className="fe__muted">Beams are added where a floor span or an opening is too wide for light steel. Sizes are for pricing. The structural engineer confirms them.</p>
      {!beams.length ? <p className="fe__muted">No steel beams are needed on this plan.</p> : null}
      {types.map((type) => {
        const mine = beams.filter((item) => item.memberType === type)
        const sections = [...new Set(mine.filter((item) => item.status !== 'deleted').map((item) => item.section ?? ''))]
        return (
          <section key={type} className="engine-beams">
            <header>
              <b>{type}</b>
              {mine.length > 1 ? (
                <label>
                  Same size for all {mine.length}
                  <HrsSectionSelect
                    value={sections.length === 1 ? sections[0] : ''}
                    onChange={(section) =>
                      section &&
                      set(
                        mine.map((item) => item.id),
                        (current) => ({ ...sectionPatch(section, current.kgPerM), status: 'accepted' }),
                      )
                    }
                  />
                </label>
              ) : null}
            </header>
            {mine.map((item) => (
              <div key={item.id} className="ss__hrs-row">
                <span>{levelName(item.levelId)}</span>
                <select
                  aria-label="Use this beam"
                  value={item.status === 'deleted' ? 'deleted' : item.auto || item.status === 'suggested' ? 'suggested' : 'accepted'}
                  onChange={(e) => set([item.id], () => ({ status: e.target.value as HrsDecision['status'] }))}
                >
                  <option value="suggested">Automatic size</option>
                  <option value="accepted">My size</option>
                  <option value="deleted">No beam here</option>
                </select>
                {item.status !== 'deleted' ? (
                  <>
                    <HrsSectionSelect value={item.section ?? ''} onChange={(section) => set([item.id], (current) => ({ ...sectionPatch(section, current.kgPerM), status: 'accepted' }))} />
                    <label>
                      <input type="number" className="ss__num" aria-label="Length in mm" value={item.lengthMm ?? ''} onChange={(e) => set([item.id], () => ({ lengthMm: num(e.target.value), status: 'accepted' }))} /> mm
                    </label>
                    <label>
                      × <input type="number" className="ss__num" aria-label="How many" value={item.quantity ?? ''} onChange={(e) => set([item.id], () => ({ quantity: num(e.target.value), status: 'accepted' }))} />
                    </label>
                    <b className="is-num">{kg(item.kg)} kg</b>
                  </>
                ) : null}
              </div>
            ))}
          </section>
        )
      })}
      <section className="engine-beams">
        <header>
          <b>Posts and other steel</b>
        </header>
        {manual.map((item) => (
          <div key={item.id} className="ss__hrs-row">
            <input placeholder="What it is" aria-label="What it is" value={item.description} onChange={(e) => patchManual(item.id, { description: e.target.value })} />
            <select aria-label="Floor" value={item.levelId} onChange={(e) => patchManual(item.id, { levelId: e.target.value })}>
              {state.inputs.levels.map((level) => (
                <option key={level.id} value={level.id}>
                  {level.name}
                </option>
              ))}
            </select>
            <input placeholder="Section" aria-label="Section" value={item.section} onChange={(e) => patchManual(item.id, { section: e.target.value })} />
            <label>
              <input type="number" className="ss__num" aria-label="Weight in kg per metre" value={item.kgPerM ?? ''} onChange={(e) => patchManual(item.id, { kgPerM: num(e.target.value) })} /> kg/m
            </label>
            <label>
              <input type="number" className="ss__num" aria-label="Length in mm" value={item.lengthMm ?? ''} onChange={(e) => patchManual(item.id, { lengthMm: num(e.target.value) })} /> mm
            </label>
            <label>
              × <input type="number" className="ss__num" aria-label="How many" value={item.quantity} onChange={(e) => patchManual(item.id, { quantity: Number(e.target.value) || 1 })} />
            </label>
            <b className="is-num">{kg(result.hrsManual.find((row) => row.id === item.id)?.kg)} kg</b>
            <button
              type="button"
              className="ss__icon"
              aria-label={`Remove ${item.description || 'this steel'}`}
              onClick={() => change('extra steel', item.description, 'removed', (s) => ({ ...s, overrides: { ...s.overrides, hrsManual: s.overrides.hrsManual.filter((row) => row.id !== item.id) } }))}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <button type="button" className="os-btn" onClick={addManual}>
          <Plus size={14} /> Add steel
        </button>
      </section>
    </>
  )
}

// ——— walls and framing ———

function WallsTable({ result }: { result: SuperResult }) {
  return (
    <>
      {result.levels
        .filter((level) => level.wallRuns.length)
        .map((level) => (
          <table key={level.levelId} className="fe__table">
            <thead>
              <tr>
                <th>{level.name} walls</th>
                <th className="is-num">Length</th>
                <th className="is-num">Panels</th>
                <th className="is-num">Studs</th>
                <th className="is-num">Weight</th>
              </tr>
            </thead>
            <tbody>
              {[...level.wallRuns]
                .sort((a, b) => b.kg - a.kg)
                .map((run) => (
                  <tr key={run.id}>
                    <td>
                      {run.external ? 'External' : 'Internal'}, {run.status === 'LB' ? 'carries load' : 'light partition'}
                      <small>{run.section}</small>
                    </td>
                    <td className="is-num">{(run.lengthMm / 1000).toFixed(2)} m</td>
                    <td className="is-num">{run.panels}</td>
                    <td className="is-num">{run.studsRegular + run.studsJamb + run.studsJunction}</td>
                    <td className="is-num">{kg(run.kg)} kg</td>
                  </tr>
                ))}
            </tbody>
          </table>
        ))}
    </>
  )
}

function FloorsTab({ result }: { result: SuperResult }) {
  const floors = [...(result.suspendedFloor ? [result.suspendedFloor] : []), ...result.levels.flatMap((l) => (l.floor ? [l.floor] : []))]
  if (!floors.length) return <p className="fe__muted">There is no steel floor or flat roof.</p>
  return (
    <>
      {floors.map((f) => (
        <div key={`${f.carriedBy}-${f.label}`} className="ss__block">
          <h4 className="ss__h4">
            {f.label} <small>{f.section}</small>
          </h4>
          {f.family === 'truss' ? (
            <>
              <p className="fe__muted">
                {f.trussLines.length} lines of trusses in {f.trussLines.reduce((s, l) => s + l.pieces.length, 0)} pieces, <b>{kg(f.kg)} kg</b>
              </p>
              <table className="fe__table">
                <thead>
                  <tr>
                    <th>Trusses</th>
                    <th>Spans, mm</th>
                    <th>Pieces, mm</th>
                    <th className="is-num">Steel, m</th>
                  </tr>
                </thead>
                <tbody>
                  {groupLines(f.trussLines).map((g) => (
                    <tr key={g.key}>
                      <td>
                        {g.count} × {g.direction === 'x' ? 'left to right' : 'top to bottom'}
                      </td>
                      <td>{g.spans.map((s) => Math.round(s)).join(' + ')}</td>
                      <td>{g.pieces.map((p) => Math.round(p)).join(' | ')}</td>
                      <td className="is-num">{(g.totalMm / 1000).toFixed(1)} each</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <>
              <p className="fe__muted">
                {f.joistZones.reduce((s, z) => s + z.joists, 0)} joists, <b>{kg(f.kg)} kg</b>
              </p>
              <table className="fe__table">
                <thead>
                  <tr>
                    <th>Floor area</th>
                    <th className="is-num">Width, mm</th>
                    <th className="is-num">Span, mm</th>
                    <th className="is-num">Joists</th>
                    <th className="is-num">Steel, m</th>
                  </tr>
                </thead>
                <tbody>
                  {f.joistZones.map((z, i) => (
                    <tr key={`${z.zoneId}-${i}`}>
                      <td>{i + 1}</td>
                      <td className="is-num">{Math.round(z.widthMm)}</td>
                      <td className="is-num">{Math.round(z.spanMm)}</td>
                      <td className="is-num">{z.joists}</td>
                      <td className="is-num">{(z.totalMm / 1000).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {f.purlinsKg > 0 && (
            <p className="fe__muted">
              Purlins {kg(f.purlinsKg)} kg and strap bracing {kg(f.bracingKg)} kg.
            </p>
          )}
        </div>
      ))}
    </>
  )
}

function groupLines(lines: TrussLineResult[]) {
  const groups = new Map<string, { key: string; direction: 'x' | 'y'; spans: number[]; pieces: number[]; totalMm: number; count: number }>()
  for (const line of lines) {
    const key = `${line.direction}:${line.zoneIds.join('|')}:${line.spansMm.map((s) => Math.round(s)).join('+')}`
    const g = groups.get(key)
    if (g) g.count += 1
    else groups.set(key, { key, direction: line.direction, spans: line.spansMm, pieces: line.pieces.map((p) => p.lengthMm), totalMm: line.totalMm, count: 1 })
  }
  return [...groups.values()]
}

function RoofTab({ result }: { result: SuperResult }) {
  const roofs = result.levels.flatMap((l) => (l.roof ? [{ level: l, roof: l.roof }] : []))
  if (!roofs.length) return null
  return (
    <>
      {roofs.map(({ level, roof }) =>
        roof.sections.map((r) => (
          <div key={r.id} className="ss__block">
            <h4 className="ss__h4">
              Pitched roof, {r.type.replace('_', ' ')} <small>{level.name}, {roof.section}, {r.pitchDeg}°</small>
            </h4>
            <table className="fe__table">
              <tbody>
                <tr>
                  <td>Common trusses</td>
                  <td className="is-num">{r.commonCount}</td>
                  <td className="is-num">{(r.commonMm / 1000).toFixed(1)} m</td>
                </tr>
                {r.jackCount > 0 && (
                  <tr>
                    <td>Jack trusses</td>
                    <td className="is-num">{r.jackCount}</td>
                    <td className="is-num">{(r.jackMm / 1000).toFixed(1)} m</td>
                  </tr>
                )}
                {r.hipRafterCount > 0 && (
                  <tr>
                    <td>Hip rafter members</td>
                    <td className="is-num">{r.hipRafterCount}</td>
                    <td className="is-num">{(r.hipRafterMm / 1000).toFixed(1)} m</td>
                  </tr>
                )}
                {r.valleyTrussCount > 0 && (
                  <tr>
                    <td>Valley trusses and members</td>
                    <td className="is-num">{r.valleyTrussCount}</td>
                    <td className="is-num">{((r.valleyTrussMm + r.valleyMemberMm) / 1000).toFixed(1)} m</td>
                  </tr>
                )}
                <tr>
                  <td>Gable edge members</td>
                  <td className="is-num">{r.outriggerCount}</td>
                  <td className="is-num">{((r.outriggerMm + r.vergeMemberMm) / 1000).toFixed(1)} m</td>
                </tr>
                <tr>
                  <td>Fascia</td>
                  <td />
                  <td className="is-num">{(r.fasciaMm / 1000).toFixed(1)} m</td>
                </tr>
                <tr>
                  <td>
                    <b>Roof framing</b>
                  </td>
                  <td />
                  <td className="is-num">
                    <b>{kg(r.framingKg)} kg</b>
                  </td>
                </tr>
                <tr>
                  <td>Purlins</td>
                  <td className="is-num">{r.slopeAreaM2.toFixed(1)} m² slope</td>
                  <td className="is-num">
                    {r.purlinsM.toFixed(1)} m, {kg(r.purlinsKg)} kg
                  </td>
                </tr>
                <tr>
                  <td>Strap bracing</td>
                  <td className="is-num">
                    {(r.bracingTopM + r.bracingBottomM).toFixed(1)} m
                  </td>
                  <td className="is-num">{kg(r.bracingKg)} kg</td>
                </tr>
              </tbody>
            </table>
          </div>
        )),
      )}
    </>
  )
}

function AllowancesTab({ result, state, change }: { result: SuperResult; state: SuperState; change: Change }) {
  const rows = state.overrides.allowances
  const update = (id: string, patch: Partial<AllowanceRow>) => change(`allowance ${id}`, '', JSON.stringify(patch), (s) => ({ ...s, overrides: { ...s.overrides, allowances: s.overrides.allowances.map((r) => (r.id === id ? { ...r, ...patch } : r)) } }))
  return (
    <>
      <p className="fe__muted">Steel that the plan does not show, added to the {kg(result.totals.calculatedLgsKg)} kg worked out from it.</p>
      <table className="fe__table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Added as</th>
            <th className="is-num">Value</th>
            <th className="is-num">How many</th>
            <th className="is-num">kg</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.item}</td>
              <td>
                <select value={r.mode} onChange={(e) => update(r.id, { mode: e.target.value as AllowanceRow['mode'] })}>
                  <option value="percent">% of the steel</option>
                  <option value="fixed_kg">a fixed weight, kg</option>
                  <option value="fixed_kg_per_unit">kg for each</option>
                </select>
              </td>
              <td className="is-num">
                <input type="number" className="ss__num" value={r.value ?? ''} onChange={(e) => update(r.id, { value: num(e.target.value) })} />
              </td>
              <td className="is-num">{r.mode === 'fixed_kg_per_unit' ? <input type="number" className="ss__num" placeholder="how many" value={r.units ?? ''} onChange={(e) => update(r.id, { units: num(e.target.value) })} /> : '—'}</td>
              <td className="is-num">{kg(result.totals.allowanceRows.find((a) => a.item === r.item)?.kg ?? null)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
