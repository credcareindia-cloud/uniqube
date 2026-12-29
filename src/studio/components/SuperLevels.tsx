import { Plus, Trash2 } from 'lucide-react'
import { floorsFromCount } from '../lib/elements'
import { SECTION_LISTS } from '../lib/superstructure/rules'
import { resizeLevels, type SuperState } from '../lib/superstructure/run'
import type { BalconyInput, FramingType, LevelRow, RoofSectionInput } from '../lib/superstructure/types'
import { useAppStore } from '../store'

export type Change = (entity: string, from: string, to: string, patch: (s: SuperState) => SuperState) => void

const FRAMING_FLOOR: FramingType[] = ['truss', 'c_joist']
const FRAMING_ROOF: FramingType[] = ['flat_roof_truss', 'flat_roof_c_joist', 'pitched_roof']
export const num = (v: string) => (v.trim() === '' ? null : Number(v))

/** Floor heights and the number of floors live in Settings, so every page uses the same ones. */
function setFloorHeight(index: number, heightMm: number | null) {
  const store = useAppStore.getState()
  let i = -1
  store.setProjectContext({ floors: store.projectContext.floors.map((floor) => (floor.level >= 1 && ++i === index ? { ...floor, heightMm: heightMm ?? 0 } : floor)) })
}

function setFloorCount(count: number, change: Change) {
  const total = Math.max(1, Math.min(20, Math.floor(count)))
  const store = useAppStore.getState()
  store.setProjectContext({ floors: floorsFromCount(total, store.projectContext.floors) })
  change('floors', '', String(total), (s) => ({ ...s, inputs: { ...s.inputs, levels: resizeLevels(s.inputs.levels, total) } }))
}

const FRAMING_CHOICE: Record<FramingType, string> = {
  truss: 'Floor trusses',
  c_joist: 'C-joists',
  flat_roof_truss: 'Flat roof, trusses',
  flat_roof_c_joist: 'Flat roof, C-joists',
  pitched_roof: 'Pitched roof',
}

export function LevelsTab({ state, change }: { state: SuperState; change: Change }) {
  return (
    <div className="engine-levels">
      <SettingsRow state={state} change={change} />
      <LevelTable state={state} change={change} />
      {state.inputs.settings.lowestLevel === 'suspended' && <SuspendedRow state={state} change={change} />}
      {state.inputs.levels.some((level) => level.framingType === 'pitched_roof') && <RoofSectionsEditor state={state} change={change} />}
      <BalconyEditor state={state} change={change} />
    </div>
  )
}

function sectionsFor(framing: FramingType) {
  if (framing === 'c_joist' || framing === 'flat_roof_c_joist') return SECTION_LISTS.c_joists
  return SECTION_LISTS.trusses
}

function SettingsRow({ state, change }: { state: SuperState; change: Change }) {
  const st = state.inputs.settings
  const set = <K extends keyof typeof st>(key: K, value: (typeof st)[K]) => change(`settings.${String(key)}`, String(st[key]), String(value), (s) => ({ ...s, inputs: { ...s.inputs, settings: { ...s.inputs.settings, [key]: value } } }))
  return (
    <div className="fe__inputs ss__settings">
      <label>
        How it is built
        <select value={st.projectType} onChange={(e) => set('projectType', e.target.value as typeof st.projectType)}>
          <option value="panelised">Wall panels</option>
          <option value="volumetric_modular">Finished room modules</option>
        </select>
      </label>
      <label>
        Ground floor
        <select value={st.lowestLevel} onChange={(e) => set('lowestLevel', e.target.value as typeof st.lowestLevel)}>
          <option value="on_slab">On the concrete slab</option>
          <option value="suspended">Raised, with its own steel floor</option>
        </select>
      </label>
      <label>
        Flat roof covering
        <select value={st.flatRoofCovering} onChange={(e) => set('flatRoofCovering', e.target.value as typeof st.flatRoofCovering)}>
          <option value="flat_deck">Flat deck</option>
          <option value="sheeting_on_purlins">Sheeting on purlins</option>
        </select>
      </label>
      <label>
        Pitched roof covering
        <select value={st.pitchedRoofCovering} onChange={(e) => set('pitchedRoofCovering', e.target.value as typeof st.pitchedRoofCovering)}>
          <option value="metal_sheet">Metal sheet</option>
          <option value="boards">Boards</option>
          <option value="sandwich_panel">Sandwich panel</option>
        </select>
      </label>
      <label>
        Floors
        <input type="number" min={1} max={20} value={state.inputs.levels.length} onChange={(e) => setFloorCount(Number(e.target.value) || 1, change)} />
      </label>
    </div>
  )
}

function shortLevel(name: string) {
  return name.replace(/ floor$/i, '')
}

function heightLabel(row: LevelRow, next: LevelRow | undefined) {
  const from = shortLevel(row.name)
  if (!next) return `${from} to roof (mm)`
  return `${from} to ${shortLevel(next.name).toLowerCase()} (mm)`
}

function LevelTable({ state, change }: { state: SuperState; change: Change }) {
  const floors = useAppStore((s) => s.projectContext.floors).filter((floor) => floor.level >= 1)
  const levels = state.inputs.levels
  const top = levels.length - 1
  const spacing = state.inputs.settings.studSpacingMm
  const setRow = (i: number, key: keyof LevelRow, value: LevelRow[keyof LevelRow]) =>
    change(`${levels[i].name}.${String(key)}`, String(levels[i][key] ?? ''), String(value ?? ''), (s) => {
      const rows = s.inputs.levels.map((row, k) => {
        if (k !== i) return row
        const next = { ...row, [key]: value } as LevelRow
        if (key === 'framingType') {
          const list = sectionsFor(next.framingType)
          if (!list.includes(next.framingSection)) next.framingSection = list[0]
          if (next.framingType !== 'flat_roof_truss' && next.framingType !== 'flat_roof_c_joist') next.parapetHeightMm = null
        }
        return next
      })
      return { ...s, inputs: { ...s.inputs, levels: rows } }
    })
  const setSpacing = (value: 450 | 600) => change('settings.studSpacingMm', String(spacing), String(value), (s) => ({ ...s, inputs: { ...s.inputs, settings: { ...s.inputs.settings, studSpacingMm: value } } }))
  return (
    <>
      <section className="ss__group">
        <b>Heights and spacing</b>
        <div className="ss__heights">
          {levels.map((row, i) => (
            <label key={row.id}>
              {heightLabel(row, levels[i + 1])}
              <input type="number" step={50} min={2000} value={(floors[i]?.heightMm ?? row.ffhMm) || ''} onChange={(e) => setFloorHeight(i, num(e.target.value))} />
              {row.framingType === 'pitched_roof' ? <small>To the eaves</small> : null}
            </label>
          ))}
          <label>
            Stud spacing
            <select value={spacing} onChange={(e) => setSpacing(Number(e.target.value) as 450 | 600)}>
              <option value={600}>600 mm</option>
              <option value={450}>450 mm</option>
            </select>
          </label>
        </div>
      </section>
      <section className="ss__group">
        <b>Steel sections</b>
        {levels.map((row, i) => {
          const isTop = i === top
          const flat = row.framingType === 'flat_roof_truss' || row.framingType === 'flat_roof_c_joist'
          const truss = row.framingType === 'truss' || row.framingType === 'flat_roof_truss'
          return (
            <article key={row.id} className="ss__card">
              <header>
                <b>{isTop ? `${shortLevel(row.name)}, with the roof` : shortLevel(row.name)}</b>
                {i === 0 ? (
                  <small>Walls from the ground plan</small>
                ) : (
                  <select aria-label={`${row.name} plan`} value={row.plan} onChange={(e) => setRow(i, 'plan', e.target.value as LevelRow['plan'])}>
                    <option value="same">Same plan as below</option>
                    <option value="none">Leave this floor out</option>
                  </select>
                )}
              </header>
              <div className="ss__pair">
                <label>
                  Walls that carry load
                  <select value={row.lbSection} onChange={(e) => setRow(i, 'lbSection', e.target.value)}>
                    {SECTION_LISTS.walls.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Light partitions
                  <select value={row.nlbSection} onChange={(e) => setRow(i, 'nlbSection', e.target.value)}>
                    {SECTION_LISTS.walls.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {isTop ? 'Roof' : 'Floor above'}
                  <select value={row.framingType} onChange={(e) => setRow(i, 'framingType', e.target.value as FramingType)}>
                    {(isTop ? FRAMING_ROOF : FRAMING_FLOOR).map((f) => (
                      <option key={f} value={f}>
                        {FRAMING_CHOICE[f]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Section
                  <select value={row.framingSection} onChange={(e) => setRow(i, 'framingSection', e.target.value)}>
                    {sectionsFor(row.framingType).map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              {truss && (
                <label className="fe__check">
                  <input type="checkbox" checked={row.reinforcingStuds} onChange={(e) => setRow(i, 'reinforcingStuds', e.target.checked)} /> Extra studs in the top and bottom of the trusses
                </label>
              )}
              {flat && (
                <div className="ss__pair">
                  <label>
                    Parapet height (mm)
                    <input type="number" step={50} placeholder="none" value={row.parapetHeightMm ?? ''} onChange={(e) => setRow(i, 'parapetHeightMm', num(e.target.value))} />
                  </label>
                  <label>
                    Parapet section
                    <select value={row.parapetSection ?? ''} onChange={(e) => setRow(i, 'parapetSection', e.target.value || null)}>
                      <option value="">Same as light partitions</option>
                      {SECTION_LISTS.walls.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </article>
          )
        })}
        <p className="fe__muted">Each floor has its walls and the floor or roof above them.</p>
      </section>
    </>
  )
}

function SuspendedRow({ state, change }: { state: SuperState; change: Change }) {
  const sf = state.inputs.suspendedFloor
  const set = <K extends keyof typeof sf>(key: K, value: (typeof sf)[K]) => change(`suspendedFloor.${String(key)}`, String(sf[key]), String(value), (s) => ({ ...s, inputs: { ...s.inputs, suspendedFloor: { ...s.inputs.suspendedFloor, [key]: value } } }))
  return (
    <div className="fe__inputs ss__settings">
      <label>
        Suspended ground floor framing
        <select value={sf.framingType} onChange={(e) => set('framingType', e.target.value as 'truss' | 'c_joist')}>
          <option value="truss">Floor trusses</option>
          <option value="c_joist">C-joists</option>
        </select>
      </label>
      <label>
        Section
        <select value={sf.section} onChange={(e) => set('section', e.target.value)}>
          {(sf.framingType === 'truss' ? SECTION_LISTS.trusses : SECTION_LISTS.c_joists).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {sf.framingType === 'truss' && (
        <label className="fe__check">
          <input type="checkbox" checked={sf.reinforcingStuds} onChange={(e) => set('reinforcingStuds', e.target.checked)} /> Extra studs in the trusses
        </label>
      )}
    </div>
  )
}

function RoofSectionsEditor({ state, change }: { state: SuperState; change: Change }) {
  const rows = state.inputs.roofSections
  const update = (id: string, patch: Partial<RoofSectionInput>) => change(`roof ${id}`, '', JSON.stringify(patch), (s) => ({ ...s, inputs: { ...s.inputs, roofSections: s.inputs.roofSections.map((r) => (r.id === id ? { ...r, ...patch } : r)) } }))
  const add = () => change('roof section', '—', 'added', (s) => ({ ...s, inputs: { ...s.inputs, roofSections: [...s.inputs.roofSections, { id: `RS-${s.inputs.roofSections.length + 1}`, type: 'gable', ltMm: null, lengthMm: null, pitchDeg: null, eavesOverhangMm: 0, vergeOverhangMm: 0, hipEnds: 2 }] } }))
  const remove = (id: string) => change(`roof ${id}`, 'section', 'removed', (s) => ({ ...s, inputs: { ...s.inputs, roofSections: s.inputs.roofSections.filter((r) => r.id !== id) } }))
  return (
    <div className="ss__editor">
      <b>Pitched roof</b>
      <p className="fe__muted">Add one row for each part of the roof. Span is across the ridge and length is along it.</p>
      {rows.length > 0 && (
        <table className="fe__table">
          <thead>
            <tr>
              <th>Part</th>
              <th>Shape</th>
              <th>Span, mm</th>
              <th>Length, mm</th>
              <th>Pitch, °</th>
              <th>Eaves, mm</th>
              <th>Gable edge, mm</th>
              <th>Hip ends</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>
                  <select value={r.type} onChange={(e) => update(r.id, { type: e.target.value as RoofSectionInput['type'] })}>
                    <option value="gable">Gable</option>
                    <option value="hip">Hip</option>
                    <option value="mono">Single slope</option>
                    <option value="valley_secondary">Joins at a valley</option>
                  </select>
                </td>
                <td>
                  <input type="number" className="ss__num" value={r.ltMm ?? ''} onChange={(e) => update(r.id, { ltMm: num(e.target.value) })} />
                </td>
                <td>
                  <input type="number" className="ss__num" value={r.lengthMm ?? ''} onChange={(e) => update(r.id, { lengthMm: num(e.target.value) })} />
                </td>
                <td>
                  <input type="number" step={0.5} className="ss__num" value={r.pitchDeg ?? ''} onChange={(e) => update(r.id, { pitchDeg: num(e.target.value) })} />
                </td>
                <td>
                  <input type="number" className="ss__num" value={r.eavesOverhangMm} onChange={(e) => update(r.id, { eavesOverhangMm: Number(e.target.value) || 0 })} />
                </td>
                <td>
                  <input type="number" className="ss__num" value={r.vergeOverhangMm} onChange={(e) => update(r.id, { vergeOverhangMm: Number(e.target.value) || 0 })} />
                </td>
                <td>
                  {r.type === 'hip' ? (
                    <select value={r.hipEnds} onChange={(e) => update(r.id, { hipEnds: Number(e.target.value) as 1 | 2 })}>
                      <option value={2}>2</option>
                      <option value={1}>1</option>
                    </select>
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  <button type="button" className="ss__icon" aria-label={`Remove ${r.id}`} onClick={() => remove(r.id)}>
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="os-btn" onClick={add}>
        <Plus size={14} /> Add a roof part
      </button>
    </div>
  )
}

function BalconyEditor({ state, change }: { state: SuperState; change: Change }) {
  const rows = state.inputs.balconies
  const levels = state.inputs.levels.slice(1)
  const update = (id: string, patch: Partial<BalconyInput>) => change(`balcony ${id}`, '', JSON.stringify(patch), (s) => ({ ...s, inputs: { ...s.inputs, balconies: s.inputs.balconies.map((b) => (b.id === id ? { ...b, ...patch } : b)) } }))
  const add = () => change('balcony', '—', 'added', (s) => ({ ...s, inputs: { ...s.inputs, balconies: [...s.inputs.balconies, { id: `BAL-${s.inputs.balconies.length + 1}`, levelId: levels[0]?.id ?? 'L1', lengthMm: null, cantileverMm: null, supportAxis: 'h' }] } }))
  const remove = (id: string) => change(`balcony ${id}`, 'balcony', 'removed', (s) => ({ ...s, inputs: { ...s.inputs, balconies: s.inputs.balconies.filter((b) => b.id !== id) } }))
  if (!levels.length) return null
  return (
    <div className="ss__editor">
      <b>Balconies</b>
      {rows.length > 0 && (
        <table className="fe__table">
          <thead>
            <tr>
              <th>Balcony</th>
              <th>Floor</th>
              <th>Length, mm</th>
              <th>Depth, mm</th>
              <th>Supporting wall</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>{b.id}</td>
                <td>
                  <select value={b.levelId} onChange={(e) => update(b.id, { levelId: e.target.value })}>
                    {levels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input type="number" className="ss__num" value={b.lengthMm ?? ''} onChange={(e) => update(b.id, { lengthMm: num(e.target.value) })} />
                </td>
                <td>
                  <input type="number" className="ss__num" value={b.cantileverMm ?? ''} onChange={(e) => update(b.id, { cantileverMm: num(e.target.value) })} />
                </td>
                <td>
                  <select value={b.supportAxis} onChange={(e) => update(b.id, { supportAxis: e.target.value as 'h' | 'v' })}>
                    <option value="h">runs along x</option>
                    <option value="v">runs along y</option>
                  </select>
                </td>
                <td>
                  <button type="button" className="ss__icon" aria-label={`Remove ${b.id}`} onClick={() => remove(b.id)}>
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="os-btn" onClick={add}>
        <Plus size={14} /> Add balcony
      </button>
    </div>
  )
}
