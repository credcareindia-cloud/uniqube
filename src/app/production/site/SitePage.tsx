import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Expand, Pause, Play, Route, Shrink, Tag, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { clockTime, duration, shedById, SHEDS, usePlant, type Output, type Shed, type ShedId } from '../plant'
import { activity, clocks, isSlow, progress, sim, stepIndex, stepOfSlot, STEPS, useSim } from './clock'
import { SiteTwin } from './SiteTwin'

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]'
const CARD = 'rounded-md bg-white shadow-[0_1px_4px_rgba(1,1,39,0.18)]'
const TOOL = cn('inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-3 text-[13px] font-semibold text-[var(--uq-ink)] shadow-[0_1px_4px_rgba(1,1,39,0.18)] hover:bg-[var(--uq-yellow-soft)]', FOCUS)

export default function SitePage({ onClassic }: { onClassic: () => void }) {
  const [params, setParams] = useSearchParams()
  const shed = shedById(params.get('shed'))
  const found = shed ? stepIndex(shed.id, params.get('station')) : -1
  const step = found < 0 ? null : found
  const [follow, setFollow] = useState(false)
  const [full, setFull] = useState(false)
  const [names, setNames] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const open = useCallback(
    (id: ShedId | null, index: number | null = null) => {
      setFollow(false)
      sim.follow = null
      const query: Record<string, string> = {}
      if (id) query.shed = id
      if (id && index !== null) query.station = STEPS[id][index].id
      setParams(query, { replace: true })
    },
    [setParams],
  )
  const toggleFollow = () => {
    if (follow) return open('panels')
    open('panels')
    sim.follow = 0
    sim.paused = false
    setFollow(true)
  }

  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === root.current)
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return
      if (event.key === 'Escape' && (step !== null || follow)) open(shed?.id ?? null)
      else if (event.key === 'Escape') open(null)
      if (!shed || step === null) return
      if (event.key === 'ArrowRight') open(shed.id, Math.min(STEPS[shed.id].length - 1, step + 1))
      if (event.key === 'ArrowLeft') open(shed.id, Math.max(0, step - 1))
    }
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('keydown', key)
    }
  }, [follow, open, shed, step])
  useEffect(() => () => void (sim.follow = null), [])

  return (
    <div ref={root} className={cn('flex min-h-full flex-col gap-3 bg-white lg:h-full', full && 'p-4')}>
      <Header shed={shed} onShed={open} onClassic={onClassic} />
      <section aria-label="Digital twin of the factory" className="relative flex h-[74vh] min-h-[420px] flex-col overflow-hidden rounded-xl bg-[#dce2e7] lg:h-auto lg:flex-1">
        <div className="absolute inset-0">
          <SiteTwin shed={shed?.id ?? null} step={step} follow={follow} names={names} onShed={open} onStep={(index) => shed && open(shed.id, index)} />
        </div>
        <div className="pointer-events-none relative z-30 flex flex-1 items-start justify-between gap-3 p-3 [&>*]:pointer-events-auto">
          {shed && (follow || step !== null) ? <Caption shed={shed.id} step={step} onClose={() => open(shed.id)} /> : shed ? <OutputCard shed={shed} /> : <span />}
          <Controls shed={shed?.id ?? null} follow={follow} onFollow={toggleFollow} names={names} onNames={() => setNames((on) => !on)} full={full} onFull={() => (document.fullscreenElement ? void document.exitFullscreen() : void root.current?.requestFullscreen())} />
        </div>
        {shed ? <Rail shed={shed.id} step={step} follow={follow} onStep={(index) => open(shed.id, index)} /> : <PlantRail onShed={open} />}
      </section>
    </div>
  )
}

function Header({ shed, onShed, onClassic }: { shed: Shed | null; onShed: (shed: ShedId | null) => void; onClassic: () => void }) {
  const plant = usePlant()
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold text-[var(--uq-ink)]">Live production</h1>
        <span className="rounded-md bg-[var(--uq-yellow)] px-2 py-0.5 text-xs font-bold text-[var(--uq-ink)]" title="Simulated figures. No machine is connected yet.">Demo data</span>
        <p className="text-sm text-[var(--uq-muted)] tabular-nums">{plant.shift.name}, {clockTime(plant.now, true)}</p>
        <button type="button" onClick={onClassic} className={cn('rounded text-sm font-medium text-[var(--uq-ink)] underline decoration-black/25 underline-offset-4 hover:decoration-[var(--uq-ink)]', FOCUS)}>
          Switch to classic view
        </button>
      </div>
      <nav aria-label="Sheds" className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-[#eef0f4] p-1">
        {[{ id: null, name: 'Whole plant' }, ...SHEDS].map((row) => {
          const active = (shed?.id ?? null) === row.id
          return (
            <button
              key={row.name}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onShed(row.id)}
              className={cn('inline-flex shrink-0 items-center rounded-lg px-3 py-1.5 text-[13px] font-semibold', active ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-white', FOCUS)}
            >
              {row.name}
            </button>
          )
        })}
      </nav>
    </header>
  )
}

function Gap({ output }: { output: Output }) {
  const gap = output.made - output.due
  return <span className={cn(gap < 0 ? 'font-semibold text-red-700' : 'text-[var(--uq-muted)]')}>{gap === 0 ? 'On plan' : `${Math.abs(gap)} ${gap > 0 ? 'ahead of' : 'behind'} plan`}</span>
}

function OutputCard({ shed }: { shed: Shed }) {
  const { output } = usePlant()
  const { made, plan } = output[shed.id]
  return (
    <div className={cn(CARD, 'px-4 py-3')}>
      <p className="text-[26px] font-bold leading-none text-[var(--uq-ink)] tabular-nums">
        {made} <span className="text-[13px] font-medium text-[var(--uq-muted)]">of {plan} {shed.unit} {shed.period === 'shift' ? 'this shift' : 'today'}</span>
      </p>
      <p className="mt-1.5 text-[13px]"><Gap output={output[shed.id]} /></p>
    </div>
  )
}

/** What is happening at the open step, or around the wall being followed. */
function Caption({ shed, step, onClose }: { shed: ShedId; step: number | null; onClose: () => void }) {
  useSim()
  const index = step ?? stepOfSlot(sim.follow ?? 0)
  const row = STEPS[shed][index]
  const over = row.time ? row.time[0] - row.time[1] : 0
  return (
    <div className={cn(CARD, 'w-[300px] p-4')}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[17px] font-semibold leading-snug text-[var(--uq-ink)]">{row.name}</h2>
        <button type="button" onClick={onClose} aria-label="Back to the whole shed" title="Back to the whole shed" className={cn('-mr-1.5 -mt-1 rounded p-1.5 text-[var(--uq-muted)] hover:bg-[#f1f3f6]', FOCUS)}><X className="h-4 w-4" /></button>
      </div>
      <p className="mt-1 text-[13px] leading-normal text-[var(--uq-muted)]">{row.about}</p>
      <p className="mt-3 min-h-5 text-[13.5px] font-semibold text-[var(--uq-ink)] tabular-nums">{activity(shed, index, step === null ? (sim.follow ?? 0) : undefined)}</p>
      <div className="mt-1.5 h-1 rounded-full bg-[#e3e7ec]"><div className="h-full rounded-full bg-[var(--uq-yellow)]" style={{ width: `${progress(shed, index) * 100}%` }} /></div>
      {row.time && (
        <p className="mt-2.5 text-[13px] text-[var(--uq-muted)] tabular-nums">
          {duration(row.time[0])} each, <span className={cn(isSlow(row) && 'font-semibold text-amber-800')}>{isSlow(row) ? `${duration(over)} over target` : `target ${duration(row.time[1])}`}</span>
        </p>
      )}
    </div>
  )
}

function Controls({ shed, follow, onFollow, names, onNames, full, onFull }: { shed: ShedId | null; follow: boolean; onFollow: () => void; names: boolean; onNames: () => void; full: boolean; onFull: () => void }) {
  const [, refresh] = useState(0)
  const change = (act: () => void) => {
    act()
    refresh((n) => n + 1)
  }
  const clock = shed && clocks[shed]
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {!shed && (
        <button type="button" className={cn(TOOL, names && 'bg-[var(--uq-ink)] text-white hover:bg-[var(--uq-navy-2)]')} aria-pressed={names} onClick={onNames}>
          <Tag className="h-4 w-4" />
          Area names
        </button>
      )}
      {shed === 'panels' && (
        <button type="button" className={cn(TOOL, follow && 'bg-[var(--uq-ink)] text-white hover:bg-[var(--uq-navy-2)]')} aria-pressed={follow} onClick={onFollow}>
          {follow ? <ArrowLeft className="h-4 w-4" /> : <Route className="h-4 w-4" />}
          {follow ? 'Stop following' : 'Follow a wall'}
        </button>
      )}
      <div className={cn(CARD, 'flex h-9 items-center p-1')} role="group" aria-label="Playback">
        <button type="button" onClick={() => change(() => void (sim.paused = !sim.paused))} aria-label={sim.paused ? 'Play' : 'Pause'} title={sim.paused ? 'Play' : 'Pause'} className={cn('rounded p-1.5 text-[var(--uq-ink)] hover:bg-[#f1f3f6]', FOCUS)}>
          {sim.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
        </button>
        {clock?.speeds.map((speed) => (
          <button
            key={speed}
            type="button"
            aria-pressed={clock.speed === speed}
            title={speed === 1 ? 'Real time' : `${speed} times faster than real time`}
            onClick={() => change(() => void (clock.speed = speed))}
            className={cn('h-7 rounded px-2 text-[12.5px] font-semibold tabular-nums', clock.speed === speed ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-[#f1f3f6]', FOCUS)}
          >
            {speed}×
          </button>
        ))}
      </div>
      <button type="button" className={cn(TOOL, 'w-9 justify-center px-0')} onClick={onFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'}>
        {full ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
      </button>
    </div>
  )
}

/** Whole plant: output against plan for each shed. The orange mark is where it should be by now. */
function PlantRail({ onShed }: { onShed: (shed: ShedId) => void }) {
  const { output } = usePlant()
  return (
    <nav aria-label="Output by shed" className="relative z-30 bg-white/95">
      <ul className="grid grid-cols-2 lg:grid-cols-4">
        {SHEDS.map((shed) => {
          const row = output[shed.id]
          return (
            <li key={shed.id}>
              <button type="button" onClick={() => onShed(shed.id)} className={cn('block w-full px-4 py-3 text-left hover:bg-[#f1f3f6]', FOCUS)}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] font-semibold text-[var(--uq-ink)]">{shed.name}</span>
                  <span className="text-[13px] tabular-nums text-[var(--uq-muted)]"><strong className="text-[15px] font-bold text-[var(--uq-ink)]">{row.made}</strong> of {row.plan} {shed.unit}</span>
                </span>
                <span className="relative mt-2 block h-1 rounded-full bg-[#dfe3e9]">
                  <span className="block h-full rounded-full bg-[var(--uq-ink)]" style={{ width: `${Math.min(100, (row.made / row.plan) * 100)}%` }} />
                  <span className="absolute -top-1 h-3 w-0.5 bg-[var(--uq-orange)]" style={{ left: `${Math.min(100, (row.due / row.plan) * 100)}%` }} />
                </span>
                <span className="mt-1.5 block text-[12.5px]"><Gap output={row} /></span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** The process itself, as navigation. Each step fills as it works. */
function Rail({ shed, step, follow, onStep }: { shed: ShedId; step: number | null; follow: boolean; onStep: (step: number) => void }) {
  useSim()
  const current = follow ? stepOfSlot(sim.follow ?? 0) : step
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])
  return (
    <nav aria-label="Stations" className="relative z-30 bg-white/95">
      <ol className="flex overflow-x-auto">
        {STEPS[shed].map((row, index) => {
          const on = current === index
          const slow = isSlow(row)
          return (
            <li key={row.id} className="min-w-[104px] flex-1">
              <button
                ref={on ? active : undefined}
                type="button"
                aria-current={on ? 'step' : undefined}
                onClick={() => onStep(index)}
                className={cn('flex h-full w-full flex-col text-left focus-visible:outline-offset-[-2px]', on ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-[#f1f3f6]', FOCUS)}
              >
                <span className={cn('block h-1 w-full', on ? 'bg-white/20' : 'bg-[#dfe3e9]')}>
                  <span className={cn('block h-full', slow ? 'bg-amber-500' : on ? 'bg-[var(--uq-yellow)]' : 'bg-[#8d95a6]')} style={{ width: `${progress(shed, index) * 100}%` }} />
                </span>
                <span className="flex gap-1.5 px-2.5 pb-2.5 pt-2 text-[12.5px] font-medium leading-tight">
                  <span className={cn('tabular-nums', on ? 'text-white/70' : 'text-[var(--uq-muted)]')}>{index + 1}</span>
                  <span>{row.name}{slow && <span className="sr-only">, running slow</span>}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
