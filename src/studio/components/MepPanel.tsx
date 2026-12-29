import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../store'
import { useAutoRun, useEngineState } from '../lib/autoRun'
import { loadEngineState } from '../lib/foundation/run'
import type { MepPlanLayout } from '../lib/mep/fromPlan'
import { readElectricalSheets } from '../lib/mep/readSheets'
import { loadMepState, saveMepState } from '../lib/mep/run'
import type { FixtureRow, MepSection, MepSettings, MepState } from '../lib/mep/types'
import { openSettings } from '../lib/settingsDialog'
import { EngineHead, EngineNotes, EngineTabs, EngineWait, qtyText } from './EngineBits'
import { FloorScopeNote } from './FloorScopeNote'
import { MepPlan } from './MepPlan'

type Tab = 'quantities' | 'counts' | 'circuits' | 'choices'
type Edit = (patch: (current: MepState) => MepState) => void

/** The client's own lighting and power sheets, when they sent any. */
const ELECTRICAL_PDF = /LIGHT|POWER|ELECTR|\bEL\b|\bEP\b/i

export function MepPanel({ projectId }: { projectId: string }) {
  const documents = useAppStore((s) => s.documents)
  const epoch = useAutoRun((s) => s.epoch)
  const { state, error, edit } = useEngineState('mep', projectId, loadMepState, saveMepState)
  const [layout, setLayout] = useState<MepPlanLayout | null>(null)
  const [tab, setTab] = useState<Tab>('quantities')

  useEffect(() => {
    let alive = true
    loadEngineState(projectId)
      .then(({ result }) => alive && setLayout(result ? { footprint: result.footprint.polygon, walls: result.walls, rooms: result.rooms } : null))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId, epoch])

  if (!state?.result?.design) return <EngineWait title="MEP" error={error} loading={!state} />
  const { inputs, result } = state
  const { design } = result

  return (
    <div className="fe">
      <EngineHead
        title="MEP"
        facts={[
          design.coolingKw ? `${design.coolingKw.toFixed(0)} kW cooling` : 'No air conditioning',
          `${design.loadKw.toFixed(0)} kW electrical load`,
          `${design.mainA} A main breaker`,
          `${design.circuits} circuits`,
        ]}
      />
      {error ? <p className="projects__error">{error}</p> : null}
      <FloorScopeNote stage="MEP" />
      <div className="fe__body">
        <div className="fe__plan">
          <MepPlan projectId={projectId} drawings={inputs.drawings} fixtures={inputs.fixtures} marks={inputs.marks} routes={inputs.routes ?? []} documents={documents} layout={layout} />
        </div>
        <div className="fe__side">
          <EngineTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              ['quantities', 'Quantities'],
              ['counts', 'Counts'],
              ['circuits', 'Circuits and AC'],
              ['choices', 'Choices'],
            ]}
          />
          <div className="fe__tab">
            {tab === 'quantities' ? (
              <>
                <EngineNotes notes={result.flags.map((flag) => ({ id: flag.id, text: flag.text, serious: flag.level === 'red' }))} />
                <Quantities state={state} />
              </>
            ) : tab === 'counts' ? (
              <Counts state={state} edit={edit} projectId={projectId} />
            ) : tab === 'circuits' ? (
              <Circuits state={state} />
            ) : (
              <Choices settings={inputs.settings} edit={edit} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Quantities({ state }: { state: MepState }) {
  const lines = state.result?.boq ?? []
  const sections = [...new Set(lines.map((line) => line.module))] as MepSection[]
  if (!lines.length) return <p className="fe__muted">Nothing is in scope. Switch a service on under Choices.</p>
  return (
    <>
      {sections.map((section) => (
        <table key={section} className="fe__table">
          <thead>
            <tr>
              <th>{section}</th>
              <th className="is-num">Quantity</th>
            </tr>
          </thead>
          <tbody>
            {lines
              .filter((line) => line.module === section)
              .map((line) => (
                <tr key={line.code}>
                  <td>
                    {line.description}
                    <small>{line.note}</small>
                  </td>
                  <td className="is-num">{qtyText(line.final, line.unit)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
    </>
  )
}

function Counts({ state, edit, projectId }: { state: MepState; edit: Edit; projectId: string }) {
  const documents = useAppStore((s) => s.documents)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { fixtures, drawings } = state.inputs
  const sheets = drawings.filter((drawing) => fixtures.some((row) => row.drawingId === drawing.id))
  const own = useMemo(() => documents.filter((doc) => doc.file && doc.file.size > 0 && doc.status === 'ready' && ELECTRICAL_PDF.test(doc.name)), [documents])
  const usesOwn = drawings.some((drawing) => !drawing.id.startsWith('plan:'))

  const patchRow = (id: string, patch: Partial<FixtureRow>) =>
    edit((current) => ({ ...current, inputs: { ...current.inputs, fixtures: current.inputs.fixtures.map((row) => (row.id === id ? { ...row, ...patch } : row)) } }))

  const read = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const found = await readElectricalSheets(own.map((doc) => ({ id: doc.id, name: doc.name, file: doc.file })))
      if (useAppStore.getState().projectId !== projectId) return
      if (!found.drawings.length) {
        setProblem(found.note ?? 'No lighting or power symbols could be read from those PDFs.')
        return
      }
      edit((current) => ({ ...current, inputs: { ...current.inputs, drawings: found.drawings, legend: found.legend, fixtures: found.fixtures, marks: found.marks } }))
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'The sheets could not be read.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="fe__muted">Counts are for one typical floor. Type over any number.</p>
      {own.length && !usesOwn ? (
        <p className="fe__muted">
          <button type="button" className="os-btn" disabled={busy} onClick={() => void read()}>
            {busy ? 'Reading…' : 'Count from the lighting and power PDFs'}
          </button>
        </p>
      ) : null}
      {problem ? <p className="projects__error">{problem}</p> : null}
      {sheets.map((sheet) => (
        <table key={sheet.id} className="fe__table">
          <thead>
            <tr>
              <th>{sheet.id.startsWith('plan:') ? sheet.title : sheet.name}</th>
              <th className="is-num">Count</th>
            </tr>
          </thead>
          <tbody>
            {fixtures
              .filter((row) => row.drawingId === sheet.id)
              .map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.id.startsWith('plan:') || sheet.id.startsWith('plan:') ? (
                      row.description
                    ) : (
                      <input aria-label={`Description of ${row.code}`} value={row.description} onChange={(event) => patchRow(row.id, { description: event.target.value })} />
                    )}
                    <small>
                      {row.code}
                      {row.source === 'manual' && row.planCount != null ? (
                        <>
                          {` · the plan gives ${row.planCount} · `}
                          <button type="button" className="link-btn" onClick={() => patchRow(row.id, { count: row.planCount!, source: 'counted' })}>
                            Use the plan
                          </button>
                        </>
                      ) : null}
                    </small>
                  </td>
                  <td className="is-num">
                    <input
                      className="engine-count"
                      type="number"
                      min={0}
                      aria-label={`Count of ${row.description}`}
                      value={row.count}
                      onChange={(event) => patchRow(row.id, { count: Math.max(0, Math.round(Number(event.target.value) || 0)), source: 'manual' })}
                    />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
    </>
  )
}

function Circuits({ state }: { state: MepState }) {
  const { circuits = [], units = [] } = state.inputs
  return (
    <>
      <p className="fe__muted">Sizes for pricing. The MEP designer confirms them before construction.</p>
      <table className="fe__table">
        <thead>
          <tr>
            <th>Circuit</th>
            <th className="is-num">Breaker</th>
            <th>Wire and conduit</th>
            <th className="is-num">Points</th>
            <th className="is-num">Load</th>
          </tr>
        </thead>
        <tbody>
          {circuits.map((circuit) => (
            <tr key={circuit.id}>
              <td>{circuit.id}</td>
              <td className="is-num">{circuit.breakerA} A</td>
              <td>
                {circuit.wire}
                <small>{circuit.conduit}</small>
              </td>
              <td className="is-num">{circuit.points}</td>
              <td className="is-num">{(circuit.watts / 1000).toFixed(1)} kW</td>
            </tr>
          ))}
        </tbody>
      </table>
      {units.length ? (
        <table className="fe__table">
          <thead>
            <tr>
              <th>AC unit</th>
              <th className="is-num">Needed</th>
              <th className="is-num">Unit size</th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit) => (
              <tr key={unit.id}>
                <td>
                  {unit.room}
                  <small>{unit.ducted ? 'Ducted' : 'Wall split'}</small>
                </td>
                <td className="is-num">{unit.loadKw.toFixed(1)} kW</td>
                <td className="is-num">{unit.sizeKw.toFixed(1)} kW</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  )
}

function Choices({ settings, edit }: { settings: MepSettings; edit: Edit }) {
  const set = (patch: Partial<MepSettings>) => edit((current) => ({ ...current, inputs: { ...current.inputs, settings: { ...current.inputs.settings, ...patch } } }))
  const number = (label: string, key: 'occupancy' | 'freshAirLsPerPerson' | 'wetAirChanges' | 'allowancePct' | 'undergroundLengthM', placeholder = '') => (
    <label>
      {label}
      <input
        type="number"
        min={0}
        placeholder={placeholder}
        value={settings[key] ?? ''}
        onChange={(event) => set({ [key]: event.target.value === '' ? (key === 'allowancePct' ? 0 : null) : Math.max(0, Number(event.target.value)) })}
      />
    </label>
  )
  const scope = (label: string, key: 'mechanicalInScope' | 'plumbingInScope' | 'fireInScope' | 'dataInScope' | 'undergroundInScope') => (
    <label className="fe__check">
      <input type="checkbox" checked={settings[key]} onChange={(event) => set({ [key]: event.target.checked })} />
      {label}
    </label>
  )
  return (
    <div className="engine-choices">
      <h4>Services to include</h4>
      {scope('Air conditioning and ventilation', 'mechanicalInScope')}
      {scope('Water supply and drainage', 'plumbingInScope')}
      {scope('Data', 'dataInScope')}
      {scope('Fire alarm', 'fireInScope')}
      {scope('Underground electrical conduit', 'undergroundInScope')}
      <h4>Materials</h4>
      <div className="fe__inputs">
        <label>
          Conduit
          <select value={settings.conduitMaterial} onChange={(event) => set({ conduitMaterial: event.target.value as MepSettings['conduitMaterial'] })}>
            <option value="PVC">PVC</option>
            <option value="EMT">EMT (steel)</option>
            <option value="GI">GI (steel)</option>
          </select>
        </label>
        <label>
          Back box
          <select value={settings.boxMaterial} onChange={(event) => set({ boxMaterial: event.target.value as MepSettings['boxMaterial'] })}>
            <option value="plastic">Plastic</option>
            <option value="metal">Metal</option>
          </select>
        </label>
        {number('Extra for waste, %', 'allowancePct')}
        {settings.undergroundInScope ? number('Underground conduit, m', 'undergroundLengthM') : null}
      </div>
      {settings.mechanicalInScope ? (
        <>
          <h4>Air</h4>
          <div className="fe__inputs">
            {number('People in the building', 'occupancy', 'From the rooms')}
            {number('Fresh air, L/s each', 'freshAirLsPerPerson')}
            {number('Toilet air changes an hour', 'wetAirChanges')}
          </div>
          <p className="fe__muted">
            Cooling is {settings.coolingWm2 ?? 180} W/m².{' '}
            <button type="button" className="link-btn" onClick={() => openSettings('cooling')}>
              Change in Settings
            </button>
          </p>
        </>
      ) : null}
    </div>
  )
}
