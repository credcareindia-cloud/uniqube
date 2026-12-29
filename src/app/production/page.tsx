import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Expand, Pause, Play, Shrink, Warehouse, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  cameraById,
  CAMERAS,
  clockTime,
  duration,
  hourlyOutput,
  isBehind,
  machineById,
  MACHINES,
  machinesOf,
  plannedPerHour,
  shedById,
  SHEDS,
  signalValue,
  slowestStage,
  STAGES,
  stagesOf,
  usePlant,
  type Camera,
  type Machine,
  type Output,
  type Shed,
  type ShedId,
  type Stage,
} from './plant'
import { STATUS, worstStatus } from './status'
import { FactoryTwin, type Feeds } from './twin/FactoryTwin'

const TOUR_SECONDS = 8
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]'
const STAGE_BUTTON = cn('inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-semibold text-[var(--uq-ink)] shadow-md hover:bg-[var(--uq-yellow-soft)]', FOCUS)

type DockTab = 'cameras' | 'timings' | 'stops'

export default function ProductionPage() {
  const [params, setParams] = useSearchParams()
  const machine = machineById(params.get('machine'))
  const shed = shedById(machine?.shed ?? params.get('shed'))
  const camera = cameraById(params.get('camera'))
  const [roofs, setRoofs] = useState(false)
  const [touring, setTouring] = useState(false)
  const [tab, setTab] = useState<DockTab>('cameras')
  const [full, setFull] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const feeds = useRef(new Map<string, HTMLCanvasElement>()) as Feeds

  const go = useCallback(
    (next: { shed?: ShedId | null; machine?: string | null; camera?: string | null }) => {
      const query = new URLSearchParams()
      if (next.machine) query.set('machine', next.machine)
      const place = next.machine ? machineById(next.machine)?.shed : next.shed
      if (place) query.set('shed', place)
      if (next.camera) query.set('camera', next.camera)
      setParams(query, { replace: true })
    },
    [setParams],
  )
  const choose = useCallback(
    (next: Parameters<typeof go>[0]) => {
      setTouring(false)
      go(next)
    },
    [go],
  )

  // The tour walks the open shed, or the whole plant from the overview.
  const tourScope = useRef<Machine[]>(MACHINES)
  const machineId = machine?.id
  useEffect(() => {
    if (!touring) return
    const list = tourScope.current
    const step = () => {
      const at = list.findIndex((row) => row.id === machineId)
      go({ machine: list[(at + 1) % list.length].id })
    }
    if (!machineId) {
      step()
      return
    }
    const timer = window.setTimeout(step, TOUR_SECONDS * 1000)
    return () => window.clearTimeout(timer)
  }, [go, machineId, touring])

  const toggleTour = () => {
    if (!touring) tourScope.current = shed ? machinesOf(shed.id) : MACHINES
    setTouring(!touring)
    if (!touring && camera) go({ shed: shed?.id, machine: machineId })
  }

  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void root.current?.requestFullscreen()
  }

  return (
    <div ref={root} className={cn('flex min-h-full flex-col gap-3 bg-white lg:h-full', full && 'overflow-auto p-4')}>
      <Header shed={shed} onShed={(id) => choose({ shed: id })} />

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_352px]">
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <section aria-label="Digital twin" className="relative h-[52vh] min-h-[300px] overflow-hidden rounded-2xl bg-[#e8ecf1] lg:h-auto lg:flex-1">
            <FactoryTwin
              shed={shed?.id ?? null}
              machine={machine?.id ?? null}
              camera={camera}
              roofs={roofs}
              feeds={feeds}
              onShed={(id) => choose({ shed: id })}
              onMachine={(id) => choose({ machine: id })}
            />
            {camera ? (
              <CameraOverlay camera={camera} onClose={() => go({ shed: shed?.id, machine: machineId })} />
            ) : (
              <>
                <div className="absolute left-3 top-3 z-30 flex flex-wrap gap-2">
                  {shed && (
                    <button type="button" className={STAGE_BUTTON} onClick={() => choose(machine ? { shed: shed.id } : {})}>
                      <ArrowLeft className="h-4 w-4" />
                      {machine ? shed.name : 'Whole plant'}
                    </button>
                  )}
                </div>
                <div className="absolute right-3 top-3 z-30 flex flex-wrap justify-end gap-2">
                  {!shed && (
                    <button type="button" className={STAGE_BUTTON} aria-pressed={roofs} onClick={() => setRoofs(!roofs)}>
                      <Warehouse className="h-4 w-4" />
                      {roofs ? 'Hide roofs' : 'Show roofs'}
                    </button>
                  )}
                  <button type="button" className={STAGE_BUTTON} aria-pressed={touring} onClick={toggleTour}>
                    {touring ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {touring ? 'Stop tour' : 'Machine tour'}
                  </button>
                  <button type="button" className={cn(STAGE_BUTTON, 'w-9 justify-center px-0')} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'}>
                    {full ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
                  </button>
                </div>
                <p className="pointer-events-none absolute bottom-3 left-3 z-30 rounded-md bg-white/90 px-2 py-1 text-[11.5px] text-[var(--uq-muted)]">
                  Machine motion is sped up. Drag to turn, scroll to zoom.
                </p>
              </>
            )}
          </section>
          <Dock tab={tab} onTab={setTab} shed={shed} camera={camera} feeds={feeds} onCamera={(id) => choose({ shed: shed?.id, machine: machineId, camera: id })} onMachine={(id) => choose({ machine: id })} />
        </div>

        <aside className="min-h-0 rounded-2xl border border-black/10 lg:overflow-y-auto" aria-label="Details">
          {machine ? (
            <MachinePanel machine={machine} onMachine={(id) => choose({ machine: id })} onCamera={(id) => choose({ machine: machine.id, camera: id })} />
          ) : shed ? (
            <ShedPanel shed={shed} onMachine={(id) => choose({ machine: id })} />
          ) : (
            <PlantPanel onShed={(id) => choose({ shed: id })} />
          )}
        </aside>
      </div>
    </div>
  )
}

/* ---------- header ---------- */

function Header({ shed, onShed }: { shed: Shed | null; onShed: (shed: ShedId | null) => void }) {
  const plant = usePlant()
  const tabs: Array<{ id: ShedId | null; name: string }> = [{ id: null, name: 'Whole plant' }, ...SHEDS]
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold text-[var(--uq-ink)]">Live production</h1>
        <span className="rounded-md bg-[var(--uq-yellow)] px-2 py-0.5 text-xs font-bold text-[var(--uq-ink)]" title="Simulated figures. No machine or camera is connected yet.">
          Demo data
        </span>
        <p className="text-sm text-[var(--uq-muted)] tabular-nums">
          {plant.shift.name}, {plant.shift.hours} · {clockTime(plant.now, true)}
        </p>
      </div>
      <nav aria-label="Sheds" className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-[#eef0f4] p-1">
        {tabs.map((row) => {
          const active = (shed?.id ?? null) === row.id
          return (
            <button
              key={row.name}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onShed(row.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold',
                active ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-white',
                FOCUS,
              )}
            >
              {row.id && <span className={cn('h-2 w-2 rounded-full', STATUS[worstStatus(plant, row.id)].dot)} aria-hidden />}
              {row.name}
            </button>
          )
        })}
      </nav>
    </header>
  )
}

/* ---------- side panel ---------- */

function Progress({ output, unit, period }: { output: Output; unit: string; period: Shed['period'] }) {
  const gap = output.made - output.due
  return (
    <div>
      <div className="relative h-2 rounded-full bg-[#e6e9ee]">
        <div className="h-full rounded-full bg-[var(--uq-ink)]" style={{ width: `${Math.min(100, (output.made / output.plan) * 100)}%` }} />
        <div className="absolute -top-1 h-4 w-0.5 bg-[var(--uq-orange)]" style={{ left: `${Math.min(100, (output.due / output.plan) * 100)}%` }} title={`Should be at ${output.due} by now`} />
      </div>
      <p className={cn('mt-1.5 text-[12.5px]', gap < 0 ? 'font-semibold text-red-700' : 'text-[var(--uq-muted)]')}>
        {gap === 0 ? 'On plan' : `${Math.abs(gap)} ${Math.abs(gap) === 1 ? unit.replace(/s$/, '') : unit} ${gap > 0 ? 'ahead of' : 'behind'} plan`}
        <span className="font-normal text-[var(--uq-muted)]">, {output.plan} planned {period === 'shift' ? 'this shift' : 'today'}</span>
      </p>
    </div>
  )
}

function PlantPanel({ onShed }: { onShed: (shed: ShedId) => void }) {
  const plant = usePlant()
  const states = Object.values(plant.machines)
  const stopped = states.filter((state) => state.status === 'stopped').length
  return (
    <div className="p-4">
      <h2 className="text-base font-semibold text-[var(--uq-ink)]">Output now</h2>
      <p className="mt-0.5 text-[13px] text-[var(--uq-muted)]">
        {states.length - stopped} of {states.length} stations working{stopped ? `, ${stopped} stopped` : ''}. The orange mark is where each line should be.
      </p>
      <ul className="mt-2 divide-y divide-black/10">
        {SHEDS.map((shed) => {
          const slowest = slowestStage(shed.id)
          const output = plant.output[shed.id]
          return (
            <li key={shed.id}>
              <button type="button" onClick={() => onShed(shed.id)} className={cn('-mx-2 block w-[calc(100%+16px)] rounded-lg px-2 py-3.5 text-left hover:bg-[#f4f5f8]', FOCUS)}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold text-[var(--uq-ink)]">{shed.name}</span>
                  <span className="shrink-0 text-lg font-bold text-[var(--uq-ink)] tabular-nums">
                    {output.made} <span className="text-[12.5px] font-medium text-[var(--uq-muted)]">{shed.unit}</span>
                  </span>
                </span>
                <span className="mt-2 block"><Progress output={output} unit={shed.unit} period={shed.period} /></span>
                <span className="mt-1 block text-[12.5px] text-[var(--uq-muted)]">
                  Slowest stage: {slowest.name}, {duration(slowest.avg)} average
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ShedPanel({ shed, onMachine }: { shed: Shed; onMachine: (machine: string) => void }) {
  const plant = usePlant()
  const output = plant.output[shed.id]
  const hours = hourlyOutput(shed, plant.now)
  const planned = plannedPerHour(shed)
  const top = Math.max(planned, ...hours.map((hour) => hour.made)) * 1.12
  const digits = planned < 5 ? 1 : 0
  return (
    <div className="p-4">
      <h2 className="text-base font-semibold text-[var(--uq-ink)]">{shed.name}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--uq-muted)]">{shed.about}</p>
      <p className="mt-3 text-3xl font-bold text-[var(--uq-ink)] tabular-nums">
        {output.made} <span className="text-sm font-medium text-[var(--uq-muted)]">{shed.unit} {shed.period === 'shift' ? 'this shift' : 'since 06:00'}</span>
      </p>
      <div className="mt-2"><Progress output={output} unit={shed.unit} period={shed.period} /></div>

      <h3 className="mt-5 text-sm font-semibold text-[var(--uq-ink)]">{shed.unit[0].toUpperCase() + shed.unit.slice(1)} per hour</h3>
      <div className="relative mt-2 flex h-24 items-end gap-1.5" role="img" aria-label={`Last eight hours, plan ${planned.toFixed(digits)} per hour: ${hours.map((hour) => `${hour.label} ${hour.made.toFixed(digits)}`).join(', ')}`}>
        {hours.map((hour) => (
          <div key={hour.label} className="flex h-full flex-1 flex-col justify-end text-center">
            <div className={cn('flex items-end justify-center rounded-t pb-1 text-[11.5px] font-semibold tabular-nums', hour.made < planned * 0.97 ? 'bg-[#c3c8d4] text-[var(--uq-ink)]' : 'bg-[var(--uq-ink)] text-white')} style={{ height: `${(hour.made / top) * 100}%` }}>
              {hour.made.toFixed(digits)}
            </div>
          </div>
        ))}
        <div className="absolute inset-x-0 border-t-2 border-dashed border-[var(--uq-orange)]" style={{ bottom: `${(planned / top) * 100}%` }} />
      </div>
      <div className="mt-1 flex gap-1.5 text-[11px] text-[var(--uq-muted)] tabular-nums">
        {hours.map((hour) => <span key={hour.label} className="flex-1 text-center">{hour.label.slice(0, 2)}</span>)}
      </div>
      <p className="mt-1 text-[12.5px] text-[var(--uq-muted)]">Dashed line is the plan, {planned.toFixed(digits)} per hour. Paler bars fell short.</p>

      <h3 className="mt-5 text-sm font-semibold text-[var(--uq-ink)]">Stations</h3>
      <ul className="mt-1">
        {machinesOf(shed.id).map((machine) => {
          const state = plant.machines[machine.id]
          return (
            <li key={machine.id}>
              <button type="button" onClick={() => onMachine(machine.id)} className={cn('-mx-2 flex w-[calc(100%+16px)] items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-[#f4f5f8]', FOCUS)}>
                <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', STATUS[state.status].dot)} aria-hidden />
                <span className="min-w-0 flex-1 text-[13.5px] font-medium text-[var(--uq-ink)]">{machine.name}</span>
                <span className="shrink-0 text-[12.5px] text-[var(--uq-muted)]">{STATUS[state.status].label}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function MachinePanel({ machine, onMachine, onCamera }: { machine: Machine; onMachine: (machine: string) => void; onCamera: (camera: string) => void }) {
  const plant = usePlant()
  const state = plant.machines[machine.id]
  const stage = STAGES.find((row) => row.id === machine.stage)
  const siblings = machinesOf(machine.shed)
  const at = siblings.findIndex((row) => row.id === machine.id)
  const previous = siblings[(at - 1 + siblings.length) % siblings.length]
  const next = siblings[(at + 1) % siblings.length]
  const cameras = CAMERAS.filter((row) => row.shed === machine.shed)
  const step = cn('inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/15 text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)
  return (
    <div className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-[var(--uq-muted)] tabular-nums">Station {at + 1} of {siblings.length}</span>
        <span className="flex gap-1.5">
          <button type="button" className={step} onClick={() => onMachine(previous.id)} aria-label={`Previous: ${previous.name}`} title={previous.name}><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" className={step} onClick={() => onMachine(next.id)} aria-label={`Next: ${next.name}`} title={next.name}><ChevronRight className="h-4 w-4" /></button>
        </span>
      </div>
      <h2 className="mt-2 text-lg font-semibold leading-snug text-[var(--uq-ink)]">{machine.name}</h2>
      <p className="mt-1 text-[13px] text-[var(--uq-muted)]">{machine.about}</p>

      <div className={cn('mt-3 rounded-lg px-3 py-2 text-[13px]', STATUS[state.status].pill)}>
        <strong className="font-semibold">{STATUS[state.status].label}</strong>
        {state.stoppedFor !== undefined && <span className="tabular-nums"> for {duration(state.stoppedFor)}</span>}
        {state.note && <span className="block">{state.note}</span>}
      </div>

      {stage && (
        <>
          <h3 className="mt-5 text-sm font-semibold text-[var(--uq-ink)]">Average time per piece</h3>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={cn('text-2xl font-bold tabular-nums', isBehind(stage) ? 'text-red-700' : 'text-[var(--uq-ink)]')}>{duration(stage.avg)}</span>
            <span className="text-[13px] text-[var(--uq-muted)]">target {duration(stage.target)}{stage.assumed ? ' (to confirm)' : ''}</span>
          </div>
          <TimeBar stage={stage} />
          {stage.stations > 1 && <p className="mt-1.5 text-[12.5px] text-[var(--uq-muted)]">{stage.stations} worked on at once, so one finishes every {duration(stage.avg / stage.stations)}.</p>}
        </>
      )}

      <h3 className="mt-5 text-sm font-semibold text-[var(--uq-ink)]">Readings</h3>
      <dl className="mt-1 divide-y divide-black/10 text-[13.5px]">
        {machine.signals.map((signal) => (
          <div key={signal.label} className="flex justify-between gap-4 py-2">
            <dt className="text-[var(--uq-muted)]">{signal.label}</dt>
            <dd className="font-semibold text-[var(--uq-ink)] tabular-nums">{signalValue(signal, plant.now)}{signal.unit === '%' || signal.unit === '°C' ? '' : ' '}{signal.unit}</dd>
          </div>
        ))}
        {machine.facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2">
            <dt className="shrink-0 text-[var(--uq-muted)]">{label}</dt>
            <dd className="text-right font-medium text-[var(--uq-ink)]">{value}</dd>
          </div>
        ))}
      </dl>

      <h3 className="mt-5 text-sm font-semibold text-[var(--uq-ink)]">Cameras in this shed</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {cameras.map((camera) => (
          <button key={camera.id} type="button" onClick={() => onCamera(camera.id)} className={cn('rounded-lg border border-black/15 px-3 py-1.5 text-[13px] font-semibold text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}>
            {camera.name}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Bar is the average, orange mark is the target. */
function TimeBar({ stage }: { stage: Stage }) {
  const top = Math.max(stage.avg, stage.target) * 1.15
  return (
    <div className="relative mt-2 h-2 rounded-full bg-[#e6e9ee]">
      <div className={cn('h-full rounded-full', isBehind(stage) ? 'bg-red-600' : 'bg-[var(--uq-ink)]')} style={{ width: `${(stage.avg / top) * 100}%` }} />
      <div className="absolute -top-1 h-4 w-0.5 bg-[var(--uq-orange)]" style={{ left: `${(stage.target / top) * 100}%` }} />
    </div>
  )
}

/* ---------- bottom dock ---------- */

function Dock({ tab, onTab, shed, camera, feeds, onCamera, onMachine }: {
  tab: DockTab
  onTab: (tab: DockTab) => void
  shed: Shed | null
  camera: Camera | null
  feeds: Feeds
  onCamera: (camera: string) => void
  onMachine: (machine: string) => void
}) {
  const tabs: Array<[DockTab, string]> = [['cameras', 'CCTV'], ['timings', 'Average stage times'], ['stops', 'Recent stops']]
  return (
    <section aria-label="Monitoring" className="shrink-0">
      <div className="flex gap-5 border-b border-black/10" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => onTab(id)}
            className={cn('-mb-px border-b-2 pb-1.5 text-[13.5px] font-semibold', tab === id ? 'border-[var(--uq-orange)] text-[var(--uq-ink)]' : 'border-transparent text-[var(--uq-muted)] hover:text-[var(--uq-ink)]', FOCUS)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="pt-2.5 lg:h-[158px] lg:overflow-y-auto" role="tabpanel">
        {tab === 'cameras' && <CameraWall shed={shed} open={camera} feeds={feeds} onCamera={onCamera} />}
        {tab === 'timings' && <Timings shed={shed} onMachine={onMachine} />}
        {tab === 'stops' && <Stops shed={shed} onMachine={onMachine} />}
      </div>
    </section>
  )
}

function CameraWall({ shed, open, feeds, onCamera }: { shed: Shed | null; open: Camera | null; feeds: Feeds; onCamera: (camera: string) => void }) {
  // The open shed's cameras come first.
  const cameras = shed ? [...CAMERAS].sort((a, b) => Number(b.shed === shed.id) - Number(a.shed === shed.id)) : CAMERAS
  return (
    <ul className="flex gap-2.5 overflow-x-auto pb-1">
      {cameras.map((camera) => (
        <li key={camera.id} className="w-[224px] shrink-0">
          <button
            type="button"
            onClick={() => onCamera(camera.id)}
            aria-label={`Open camera: ${camera.name}`}
            className={cn('group relative block w-full overflow-hidden rounded-lg bg-[#1a1d26]', open?.id === camera.id && 'ring-2 ring-[var(--uq-orange)] ring-offset-1', FOCUS)}
          >
            <FeedCanvas id={camera.id} feeds={feeds} />
            <span className="absolute inset-x-0 bottom-0 bg-black/65 px-2 py-1 text-left text-[12px] font-medium text-white">{camera.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function FeedCanvas({ id, feeds }: { id: string; feeds: Feeds }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const map = feeds.current
    if (!canvas) return
    map.set(id, canvas)
    return () => {
      map.delete(id)
    }
  }, [feeds, id])
  return <canvas ref={ref} width={384} height={216} className="block aspect-video w-full [filter:saturate(.55)_contrast(1.12)_brightness(.92)]" />
}

function CameraOverlay({ camera, onClose }: { camera: Camera; onClose: () => void }) {
  const plant = usePlant()
  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-between backdrop-contrast-[1.12] backdrop-saturate-[.55]">
      <div className="flex items-start justify-between p-3">
        <p className="rounded-md bg-black/70 px-2.5 py-1.5 text-[13px] font-semibold text-white">
          {camera.name}
          <span className="block font-normal text-white/80 tabular-nums">{plant.now.toLocaleDateString('en-GB')} {clockTime(plant.now, true)}</span>
        </p>
        <button type="button" className={STAGE_BUTTON} onClick={onClose}>
          <X className="h-4 w-4" />
          Close camera
        </button>
      </div>
      <p className="m-3 self-start rounded-md bg-black/70 px-2.5 py-1.5 text-[12px] text-white">Simulated view from the 3D model. A real camera stream goes here.</p>
    </div>
  )
}

function Timings({ shed, onMachine }: { shed: Shed | null; onMachine: (machine: string) => void }) {
  const rows = shed ? [shed] : SHEDS
  return (
    <div className="space-y-2.5">
      {rows.map((row) => {
        const slowest = slowestStage(row.id)
        return (
          <div key={row.id} className="grid gap-x-3 gap-y-1 xl:grid-cols-[132px_minmax(0,1fr)] xl:items-center">
            {!shed && <span className="text-[13px] font-semibold text-[var(--uq-ink)]">{row.name}</span>}
            <ol className={cn('flex gap-1.5 overflow-x-auto', shed && 'xl:col-span-2')}>
              {stagesOf(row.id).map((stage) => {
                const machine = MACHINES.find((item) => item.stage === stage.id)
                return (
                  <li key={stage.id} className="min-w-[118px] flex-1">
                    <button type="button" onClick={() => machine && onMachine(machine.id)} className={cn('flex h-full w-full flex-col items-stretch justify-start rounded-lg bg-[#f1f3f6] px-2.5 py-1.5 text-left hover:bg-[#e6e9ee]', FOCUS)}>
                      <span className="block truncate text-[12px] text-[var(--uq-muted)]" title={stage.name}>{stage.name}</span>
                      <span className={cn('block font-bold tabular-nums', shed ? 'text-lg' : 'text-[13.5px]', isBehind(stage) ? 'text-red-700' : 'text-[var(--uq-ink)]')}>
                        {duration(stage.avg)}
                        {!shed && <span className="ml-1 text-[12px] font-normal text-[var(--uq-muted)]">/ {duration(stage.target)}</span>}
                      </span>
                      {shed && (
                        <>
                          <TimeBar stage={stage} />
                          <span className="mt-2 block text-[12px] text-[var(--uq-muted)]">Target {duration(stage.target)}{stage.assumed ? ', to confirm' : ''}</span>
                          {stage.id === slowest.id && <span className="block text-[12px] font-semibold text-[var(--uq-ink)]">Sets the pace</span>}
                        </>
                      )}
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        )
      })}
      {!shed && <p className="text-[12.5px] text-[var(--uq-muted)]">Average / target per piece. Red is more than 3% over target.</p>}
    </div>
  )
}

function Stops({ shed, onMachine }: { shed: Shed | null; onMachine: (machine: string) => void }) {
  const plant = usePlant()
  const stops = plant.stops.filter((stop) => !shed || stop.machine.shed === shed.id)
  if (stops.length === 0) return <p className="text-[13.5px] text-[var(--uq-muted)]">No stops recorded in this shed.</p>
  return (
    <ul className="divide-y divide-black/10">
      {stops.map((stop) => (
        <li key={stop.key}>
          <button type="button" onClick={() => onMachine(stop.machine.id)} className={cn('flex w-full items-baseline gap-4 py-1.5 text-left text-[13.5px] hover:bg-[#f4f5f8]', FOCUS)}>
            <span className="w-12 shrink-0 text-[var(--uq-muted)] tabular-nums">{clockTime(stop.at)}</span>
            <span className="min-w-0 flex-1 text-[var(--uq-ink)]"><strong className="font-semibold">{stop.machine.name}</strong>, {stop.reason.toLowerCase()}</span>
            <span className={cn('shrink-0 tabular-nums', stop.open ? 'font-semibold text-red-700' : 'text-[var(--uq-muted)]')}>{stop.open ? 'Stopped now' : duration(stop.lasts)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
