import { useEffect, useMemo, useState } from 'react'
import { useAutoRun, useEngineState } from '../lib/autoRun'
import { loadArchState, saveArchState } from '../lib/architecture/run'
import { architectureSource } from '../lib/architecture/source'
import type { ArchResult, ArchSection } from '../lib/architecture/types'
import { loadEngineState } from '../lib/foundation/run'
import { openingsFromPlan, withOpenings } from '../lib/architecture/openings'
import type { EngineResult } from '../lib/foundation/types'
import { loadSuperState, type SuperState } from '../lib/superstructure/run'
import { ArchitecturePlan } from './ArchitecturePlan'
import { OpeningsList } from './OpeningsList'
import { EngineHead, EngineNotes, EngineTabs, EngineWait, qtyText } from './EngineBits'
import { FloorScopeNote } from './FloorScopeNote'

type Tab = 'quantities' | 'openings' | 'rooms' | 'layers'

const LAYERS: Array<{ title: string; layers: Array<{ name: string; colour: string }> }> = [
  {
    title: 'External wall, outside to inside',
    layers: [
      { name: '12 mm cement board', colour: '#d6d3d1' },
      { name: 'Vapour barrier', colour: '#fdaa48' },
      { name: 'Steel studs with 150 mm rockwool', colour: '#fde68a' },
      { name: '12.5 mm fire-rated gypsum', colour: '#f8fafc' },
      { name: '15 mm fire-rated gypsum', colour: '#e2e8f0' },
    ],
  },
  {
    title: 'Partition',
    layers: [
      { name: '15 mm fire-rated gypsum', colour: '#e2e8f0' },
      { name: 'Steel studs with 150 mm rockwool', colour: '#fde68a' },
      { name: '15 mm fire-rated gypsum', colour: '#e2e8f0' },
    ],
  },
  {
    title: 'Wet-room side of a wall',
    layers: [
      { name: '12 mm moisture-resistant gypsum', colour: '#ccfbf1' },
      { name: '12 mm cement board', colour: '#d6d3d1' },
      { name: 'Waterproofing and tiles, when finishes are in the offer', colour: '#a5f3fc' },
    ],
  },
]

const ROOM_KIND: Record<string, string> = { habitable: 'Dry room', wet: 'Wet room', corridor: 'Corridor', store: 'Store', stair: 'Stair', lift: 'Lift', shaft: 'Shaft', void: 'Void', balcony: 'Balcony' }

export function ArchitecturePanel({ projectId }: { projectId: string }) {
  const epoch = useAutoRun((s) => s.epoch)
  const { state, error, edit } = useEngineState('architecture', projectId, loadArchState, saveArchState)
  const [read, setRead] = useState<{ plan: EngineResult | null; structure: SuperState } | null>(null)
  const [tab, setTab] = useState<Tab>('quantities')

  useEffect(() => {
    let alive = true
    Promise.all([loadEngineState(projectId), loadSuperState(projectId, 1)])
      .then(([engine, structure]) => alive && setRead({ plan: engine.result, structure }))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId, epoch])

  const corrected = state?.settings.openings
  const source = useMemo(() => (read ? architectureSource(read.plan && withOpenings(read.plan, corrected), read.structure) : null), [read, corrected])

  // Results from before the current rules have no sections.
  const result = state?.result?.lines.every((line) => line.section) ? state.result : null
  if (!result || !source) return <EngineWait title="Architecture" error={error} loading={!state || !source} />
  const { summary } = result
  const doorMm = state!.settings.doorHeightMm
  const windowMm = state!.settings.windowHeightMm

  return (
    <div className="fe">
      <EngineHead
        title="Architecture"
        facts={[`${summary.storeys} ${summary.storeys === 1 ? 'floor' : 'floors'}`, summary.occupiedM2 != null ? `${Math.round(summary.occupiedM2)} m² of rooms` : 'No rooms read', `${summary.doors} doors`, `${summary.windows} windows`]}
      />
      {error ? <p className="projects__error">{error}</p> : null}
      <FloorScopeNote stage="architecture" measuredFloors={summary.storeys} />
      <div className="fe__body">
        <div className="fe__plan">
          <ArchitecturePlan source={source} doorHeightMm={doorMm} windowHeightMm={windowMm} />
        </div>
        <div className="fe__side">
          <EngineTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              ['quantities', 'Quantities'],
              ['openings', 'Doors and windows'],
              ['rooms', 'Rooms'],
              ['layers', 'Wall layers'],
            ]}
          />
          <div className="fe__tab">
            {tab === 'quantities' ? (
              <>
                <EngineNotes notes={result.flags.map((flag) => ({ id: flag.id, text: flag.text, serious: flag.level === 'red' }))} />
                <Quantities result={result} />
              </>
            ) : tab === 'openings' ? (
              <OpeningsList own={read?.plan?.openings ?? openingsFromPlan(read?.plan?.walls ?? [])} list={source.openings} doorMm={doorMm ?? 2100} windowMm={windowMm ?? 1200} edit={edit} />
            ) : tab === 'rooms' ? (
              <table className="fe__table">
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Type</th>
                    <th className="is-num">Area</th>
                  </tr>
                </thead>
                <tbody>
                  {source.rooms.map((room) => (
                    <tr key={room.id}>
                      <td>{room.label && room.label !== 'UNLABELLED' ? room.label : 'No name on the plan'}</td>
                      <td>{ROOM_KIND[room.category] ?? room.category}</td>
                      <td className="is-num">{qtyText(room.areaM2, 'm2')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="arch__builds">
                {LAYERS.map((build) => (
                  <figure key={build.title}>
                    <figcaption>{build.title}</figcaption>
                    <ol>
                      {build.layers.map((layer) => (
                        <li key={layer.name}>
                          <i style={{ background: layer.colour }} />
                          <span>{layer.name}</span>
                        </li>
                      ))}
                    </ol>
                  </figure>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Quantities({ result }: { result: ArchResult }) {
  const lines = result.lines.filter((line) => line.group === 'bill')
  const areas = result.lines.filter((line) => line.group === 'measured')
  const sections = [...new Set(lines.map((line) => line.section))] as ArchSection[]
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
              .filter((line) => line.section === section)
              .map((line) => (
                <tr key={line.code}>
                  <td>
                    {line.description}
                    <small>
                      {line.note}
                      {line.wastePct ? ` ${line.wastePct}% waste added.` : ''}
                    </small>
                  </td>
                  <td className="is-num">{qtyText(line.qty, line.unit)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
      <table className="fe__table">
        <thead>
          <tr>
            <th>Areas these come from</th>
            <th className="is-num">Area</th>
          </tr>
        </thead>
        <tbody>
          {areas.map((line) => (
            <tr key={line.code}>
              <td>
                {line.description}
                <small>{line.note}</small>
              </td>
              <td className="is-num">{qtyText(line.qty, line.unit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
