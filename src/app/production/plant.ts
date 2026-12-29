import { useSyncExternalStore } from 'react'

/**
 * Demo model of the UNIQUBE plant for the live production page.
 *
 * Nothing here is read from a machine yet. Figures are computed from the clock so every
 * number on the page agrees with every other one. To go live, replace `readPlant`.
 *
 * Taken from UNIQUBE material: the sigma line sequence (process simulation video), the XHH
 * roll former datasheet, 150 walls per shift, one villa per day, 30 pods per day, and the pod
 * phase durations. Anything marked `assumed` is a placeholder to confirm with the factory.
 */

export type ShedId = 'cnc' | 'panels' | 'precast' | 'pods'
export type Status = 'running' | 'slow' | 'stopped'

export type Shed = {
  id: ShedId
  name: string
  /** Centre of the shed on the site plan, metres. */
  at: [x: number, z: number]
  unit: string
  plan: number
  period: 'shift' | 'day'
  about: string
}

export const SHED_LENGTH = 48
export const SHED_WIDTH = 22

export const SHEDS: Shed[] = [
  { id: 'cnc', name: 'CNC and roll forming', at: [-29, -17], unit: 'members', plan: 320, period: 'shift', about: 'Coil to punched, formed and cut steel members.' },
  { id: 'panels', name: 'Robotic panel line', at: [29, -17], unit: 'walls', plan: 150, period: 'shift', about: 'Steel frames boarded, insulated and fastened by robots.' },
  { id: 'precast', name: 'Precast hall', at: [-29, 17], unit: 'panels', plan: 40, period: 'day', about: 'About one villa per day, 450 m² of gross floor.' },
  { id: 'pods', name: 'Pod assembly', at: [29, 17], unit: 'pods', plan: 30, period: 'day', about: 'Five phases with a 106-person crew.' },
]

export type Stage = {
  id: string
  shed: ShedId
  name: string
  /** Seconds per piece. */
  target: number
  avg: number
  /** Pieces worked on side by side at this stage. */
  stations: number
  assumed?: boolean
}

const MIN = 60

export const STAGES: Stage[] = [
  { id: 'decoil', shed: 'cnc', name: 'Decoil and level', target: 40, avg: 38, stations: 1, assumed: true },
  { id: 'punch', shed: 'cnc', name: 'CNC punching', target: 90, avg: 97, stations: 1, assumed: true },
  { id: 'form', shed: 'cnc', name: 'Roll forming', target: 60, avg: 58, stations: 1, assumed: true },
  { id: 'shear', shed: 'cnc', name: 'Flying shear', target: 12, avg: 11, stations: 1, assumed: true },
  { id: 'stack', shed: 'cnc', name: 'Stack and label', target: 34, avg: 33, stations: 1, assumed: true },

  { id: 'frame', shed: 'panels', name: 'Frame assembly', target: 192, avg: 186, stations: 1 },
  { id: 'board-a', shed: 'panels', name: 'Boarding, face A', target: 192, avg: 174, stations: 1 },
  { id: 'services', shed: 'panels', name: 'Services and insulation', target: 192, avg: 189, stations: 1 },
  { id: 'board-b', shed: 'panels', name: 'Boarding, face B', target: 192, avg: 178, stations: 1 },
  { id: 'fasten', shed: 'panels', name: 'Robotic fastening', target: 192, avg: 207, stations: 1 },
  { id: 'scan', shed: 'panels', name: 'Scan and rack', target: 120, avg: 116, stations: 1, assumed: true },

  { id: 'shutter', shed: 'precast', name: 'Clean and shutter', target: 36 * MIN, avg: 34 * MIN, stations: 1, assumed: true },
  { id: 'rebar', shed: 'precast', name: 'Rebar placing', target: 32 * MIN, avg: 31 * MIN, stations: 1, assumed: true },
  { id: 'cast', shed: 'precast', name: 'Cast and vibrate', target: 22 * MIN, avg: 24 * MIN, stations: 1, assumed: true },
  { id: 'cure', shed: 'precast', name: 'Curing', target: 480 * MIN, avg: 468 * MIN, stations: 16, assumed: true },
  { id: 'demould', shed: 'precast', name: 'Tilt and demould', target: 20 * MIN, avg: 20 * MIN, stations: 1, assumed: true },

  { id: 'floor', shed: 'pods', name: 'Floor works', target: 80 * MIN, avg: 84 * MIN, stations: 2 },
  { id: 'assembly', shed: 'pods', name: 'Assembly and testing', target: 90 * MIN, avg: 82 * MIN, stations: 3 },
  { id: 'tiling', shed: 'pods', name: 'Tiling and grouting', target: 420 * MIN, avg: 428 * MIN, stations: 16 },
  { id: 'mep', shed: 'pods', name: 'Sanitary and electrical', target: 200 * MIN, avg: 194 * MIN, stations: 5, assumed: true },
  { id: 'dispatch', shed: 'pods', name: 'Inspection and wrapping', target: 45 * MIN, avg: 45 * MIN, stations: 1, assumed: true },
]

export type Machine = {
  id: string
  shed: ShedId
  stage?: string
  name: string
  /** Position inside the shed, metres from its centre. */
  at: [x: number, z: number]
  /** How far back the camera stands. */
  view: number
  /** Which side the camera looks from. */
  side?: 1 | -1
  about: string
  signals: Array<{ label: string; base: number; swing: number; unit: string; digits?: number }>
  facts: Array<[string, string]>
  slow?: string
  stop?: { every: number; lasts: number; offset: number; reason: string }
}

export const MACHINES: Machine[] = [
  {
    id: 'decoiler', shed: 'cnc', stage: 'decoil', name: 'Decoiler and leveller', at: [-18.6, -4.5], view: 9,
    about: 'Unwinds the steel coil and flattens the strip before the servo feed.',
    signals: [{ label: 'Coil remaining', base: 62, swing: 1, unit: '%' }, { label: 'Strip tension', base: 3.4, swing: 0.2, unit: 'kN', digits: 1 }],
    facts: [['Loads', 'One coil at a time'], ['Feeds', 'CNC punch press']],
  },
  {
    id: 'punch', shed: 'cnc', stage: 'punch', name: 'CNC punch press', at: [-11.5, -4.5], view: 8,
    about: 'Punches every hole in the flat strip straight from the CNC file, before forming.',
    signals: [{ label: 'Hydraulic pressure', base: 212, swing: 6, unit: 'bar' }, { label: 'Oil temperature', base: 47, swing: 1.4, unit: '°C' }],
    facts: [['Part', 'INT-C1R, UQS 300 × 3.0'], ['Holes per piece', '48'], ['CNC file', 'QW12_B01.csv']],
    slow: 'Averaging 7 s over target per piece',
  },
  {
    id: 'former', shed: 'cnc', stage: 'form', name: 'Sigma roll former', at: [-3, -4.5], view: 13,
    about: 'Bends the punched strip into the sigma section, one stand at a time.',
    signals: [{ label: 'Line speed', base: 6.1, swing: 0.3, unit: 'm/min', digits: 1 }, { label: 'Drive load', base: 71, swing: 4, unit: '%' }],
    facts: [['Section', 'UQS 300 × 3.0'], ['Piece length', '5,801 mm']],
  },
  {
    id: 'shear', shed: 'cnc', stage: 'shear', name: 'Flying shear', at: [4.6, -4.5], view: 8,
    about: 'Cuts to length while the section keeps moving.',
    signals: [{ label: 'Blade life left', base: 68, swing: 0, unit: '%' }, { label: 'Length error', base: 0.4, swing: 0.2, unit: 'mm', digits: 1 }],
    facts: [['Cut length', '5,801 mm']],
  },
  {
    id: 'stacker', shed: 'cnc', stage: 'stack', name: 'Run-out and stacking robot', at: [13, -4.5], view: 12,
    about: 'Labels each member and stacks it by mark, ready for the panel line.',
    signals: [{ label: 'Grip pressure', base: 5.8, swing: 0.2, unit: 'bar', digits: 1 }],
    facts: [['Batch', 'QW12_B01'], ['Batch size', '204 pieces']],
  },
  {
    id: 'xhh', shed: 'cnc', name: 'XHH C92-152-254 roll former', at: [-11.5, 3.2], view: 13, side: 1,
    about: 'Light gauge studs and tracks for the wall and floor panels.',
    signals: [{ label: 'Forming speed', base: 38, swing: 3, unit: 'm/min' }, { label: 'Hydraulic oil', base: 44, swing: 1, unit: '°C' }],
    facts: [['Profiles', '92, 152 and 254 mm'], ['Forming stations', '12'], ['Top speed', '45 m/min, no punching'], ['Rated output', '4 to 5 t per 8 h'], ['Main motor', '18 kW servo']],
    stop: { every: 1500, lasts: 210, offset: 700, reason: 'Coil change' },
  },
  {
    id: 'plate', shed: 'cnc', name: 'CNC plate cutter', at: [10, 4.6], view: 9, side: 1,
    about: 'Cuts the sigma connection plates from the released DXF set.',
    signals: [{ label: 'Cutting speed', base: 2.8, swing: 0.3, unit: 'm/min', digits: 1 }, { label: 'Sheet used', base: 81, swing: 2, unit: '%' }],
    facts: [['Drawing set', 'Sigma plates, Rev P2']],
    stop: { every: 420, lasts: 95, offset: 0, reason: 'Loading a new sheet' },
  },

  {
    id: 'framer', shed: 'panels', stage: 'frame', name: 'Framing robots', at: [-17.5, 0], view: 10,
    about: 'Two robots join studs and tracks into the wall frame.',
    signals: [{ label: 'Joints done', base: 58, swing: 2, unit: 'per wall' }, { label: 'Position error', base: 0.6, swing: 0.2, unit: 'mm', digits: 1 }],
    facts: [['Robots', '2'], ['Line rate', '150 walls per shift']],
  },
  {
    id: 'boarder-a', shed: 'panels', stage: 'board-a', name: 'Boarding robots, face A', at: [-10.5, 0], view: 11,
    about: 'Vacuum grippers lay the first board face, then the wall is turned over.',
    signals: [{ label: 'Vacuum', base: -72, swing: 3, unit: 'kPa' }],
    facts: [['Robots', '2'], ['Boards per face', '2']],
  },
  {
    id: 'services', shed: 'panels', stage: 'services', name: 'Services and insulation bay', at: [-3.5, 0], view: 10,
    about: 'Conduit, pipework and insulation go in while the frame is open.',
    signals: [{ label: 'Crew on station', base: 4, swing: 0, unit: 'people' }],
    facts: [['Check', 'Services tested before closing']],
  },
  {
    id: 'boarder-b', shed: 'panels', stage: 'board-b', name: 'Boarding robots, face B', at: [3.5, 0], view: 11,
    about: 'Closes the wall with the second board face.',
    signals: [{ label: 'Vacuum', base: -70, swing: 3, unit: 'kPa' }],
    facts: [['Robots', '2'], ['Boards per face', '2']],
  },
  {
    id: 'fastener', shed: 'panels', stage: 'fasten', name: 'Fastening robots', at: [10.5, 0], view: 10,
    about: 'Drives and checks every board screw.',
    signals: [{ label: 'Screw torque', base: 4.2, swing: 0.2, unit: 'Nm', digits: 1 }, { label: 'Re-driven screws', base: 3.1, swing: 0.3, unit: '%', digits: 1 }],
    facts: [['Robots', '2']],
    slow: 'Averaging 15 s over target, which sets the pace of the whole line',
  },
  {
    id: 'scanner', shed: 'panels', stage: 'scan', name: 'Scan arch and racking', at: [17.5, 0], view: 10,
    about: 'Checks each wall against the model, then racks it for dispatch.',
    signals: [{ label: 'Passed first time', base: 97.4, swing: 0.2, unit: '%', digits: 1 }],
    facts: [['Compared with', 'Released BIM model']],
  },

  {
    id: 'shutter', shed: 'precast', stage: 'shutter', name: 'Shuttering table', at: [-18, -3], view: 9,
    about: 'Table cleaned and oiled, then formwork set for the next panel.',
    signals: [{ label: 'Table temperature', base: 31, swing: 0.6, unit: '°C' }],
    facts: [['Planned output', '40 panels per day']],
  },
  {
    id: 'rebar', shed: 'precast', stage: 'rebar', name: 'Rebar robot', at: [-11, -3], view: 9,
    about: 'Places and ties the reinforcement mesh.',
    signals: [{ label: 'Bars placed', base: 34, swing: 2, unit: 'per panel' }],
    facts: [['Robots', '1']],
    stop: { every: 2100, lasts: 260, offset: 1300, reason: 'Waiting for a mesh delivery' },
  },
  {
    id: 'caster', shed: 'precast', stage: 'cast', name: 'Concrete spreader', at: [-4, -3], view: 10,
    about: 'Pours and vibrates the panel from an overhead hopper.',
    signals: [{ label: 'Hopper level', base: 54, swing: 6, unit: '%' }, { label: 'Slump', base: 118, swing: 4, unit: 'mm' }],
    facts: [['Supply', 'Batching plant beside the hall']],
    slow: 'Averaging 2 min over target per panel',
  },
  {
    id: 'curing', shed: 'precast', stage: 'cure', name: 'Curing chamber', at: [6, -3], view: 13,
    about: 'Sixteen pallet positions held warm and humid until the panel can be lifted.',
    signals: [{ label: 'Chamber', base: 52, swing: 0.5, unit: '°C' }, { label: 'Humidity', base: 91, swing: 1, unit: '%' }],
    facts: [['Positions', '16']],
  },
  {
    id: 'tilter', shed: 'precast', stage: 'demould', name: 'Tilting table', at: [16.5, -3], view: 9,
    about: 'Tilts the cured panel upright so the crane can lift it without cracking.',
    signals: [{ label: 'Lift strength', base: 21, swing: 0.5, unit: 'MPa' }],
    facts: [['Next', 'A-frame storage, then the yard']],
  },

  {
    id: 'pod-floor', shed: 'pods', stage: 'floor', name: 'Phase 1, floor works', at: [-18.2, 0], view: 12,
    about: 'Three-coat waterproofing, then floor tiling.',
    signals: [{ label: 'Crew', base: 10, swing: 0, unit: 'people' }],
    facts: [['Waterproofing', '20 min per pod'], ['Floor tiling', '1 h per pod']],
  },
  {
    id: 'pod-assembly', shed: 'pods', stage: 'assembly', name: 'Phase 2, assembly and testing', at: [-13, 0], view: 12,
    about: 'Walls and ceiling go up, then flood and pressure tests.',
    signals: [{ label: 'Crew', base: 22, swing: 0, unit: 'people' }, { label: 'Test pressure', base: 10, swing: 0.1, unit: 'bar', digits: 1 }],
    facts: [['Wall and ceiling', '1 to 1.5 h per pod'], ['Teams', '3 teams of 6']],
  },
  {
    id: 'pod-tiling', shed: 'pods', stage: 'tiling', name: 'Phase 3, tiling and finishing', at: [-5.2, 0], view: 14,
    about: 'Wall tiling, painting and grouting across parallel teams.',
    signals: [{ label: 'Crew', base: 34, swing: 0, unit: 'people' }],
    facts: [['Wall tiling', '3.5 h per pod'], ['Grouting', '3.5 h per pod']],
  },
  {
    id: 'pod-mep', shed: 'pods', stage: 'mep', name: 'Phase 4, sanitary and electrical', at: [5.2, 0], view: 14,
    about: 'Plumbing, wiring, sanitaryware, glass and trim.',
    signals: [{ label: 'Crew', base: 35, swing: 0, unit: 'people' }],
    facts: [['Plumbing', '8 people'], ['Electrical', '8 people'], ['Trim and glass', '15 people']],
  },
  {
    id: 'pod-dispatch', shed: 'pods', stage: 'dispatch', name: 'Phase 5, inspection and dispatch', at: [15.6, 0], view: 13,
    about: 'Final check, electrical and plumbing test, then wrapping.',
    signals: [{ label: 'Crew', base: 5, swing: 0, unit: 'people' }],
    facts: [['Next', 'Loaded in the yard']],
  },
]

export type Camera = {
  id: string
  name: string
  shed: ShedId | 'yard'
  /** World position and aim point, metres. */
  from: [number, number, number]
  to: [number, number, number]
}

const inShed = (shed: ShedId, x: number, y: number, z: number): [number, number, number] => {
  const at = SHEDS.find((row) => row.id === shed)!.at
  return [at[0] + x, y, at[1] + z]
}

export const CAMERAS: Camera[] = [
  { id: 'cam-01', name: 'Coil bay and punch', shed: 'cnc', from: inShed('cnc', -22.5, 5.2, 1), to: inShed('cnc', -10, 0.8, -4.6) },
  { id: 'cam-02', name: 'Shear and stacking', shed: 'cnc', from: inShed('cnc', 22, 5, 0), to: inShed('cnc', 8, 0.8, -4) },
  { id: 'cam-03', name: 'Framing and boarding', shed: 'panels', from: inShed('panels', -22.5, 5.2, 6.5), to: inShed('panels', -11, 0.8, 0) },
  { id: 'cam-04', name: 'Fastening and scan', shed: 'panels', from: inShed('panels', 22.5, 5.2, 6), to: inShed('panels', 9, 0.8, 0) },
  { id: 'cam-05', name: 'Casting bay', shed: 'precast', from: inShed('precast', -22, 5.4, 4), to: inShed('precast', -7, 0.8, -3) },
  { id: 'cam-06', name: 'Pod line, start', shed: 'pods', from: inShed('pods', -22.5, 5.6, 0), to: inShed('pods', -8, 0.6, -1.5) },
  { id: 'cam-07', name: 'Pod line, finish', shed: 'pods', from: inShed('pods', 22.5, 5.6, 0), to: inShed('pods', 8, 0.6, 1.5) },
  { id: 'cam-08', name: 'Dispatch yard', shed: 'yard', from: [58, 8, 34], to: [66, 0.8, 8] },
]

/* ---------- live values ---------- */

export const shedById = (id: string | null | undefined) => SHEDS.find((shed) => shed.id === id) ?? null
export const machineById = (id: string | null | undefined) => MACHINES.find((machine) => machine.id === id) ?? null
export const cameraById = (id: string | null | undefined) => CAMERAS.find((camera) => camera.id === id) ?? null
export const stagesOf = (shed: ShedId) => STAGES.filter((stage) => stage.shed === shed)
export const machinesOf = (shed: ShedId) => MACHINES.filter((machine) => machine.shed === shed)

/** The stage that limits output: longest time per piece after sharing across its stations. */
export function slowestStage(shed: ShedId): Stage {
  return stagesOf(shed).reduce((worst, stage) => (stage.avg / stage.stations > worst.avg / worst.stations ? stage : worst))
}

export const isBehind = (stage: Stage) => stage.avg > stage.target * 1.03

const HOUR = 3600
const PERIOD = { shift: 8 * HOUR, day: 24 * HOUR }

export type Shift = { name: string; hours: string; elapsed: number }

export function shiftAt(now: Date): Shift {
  const sinceSix = (((now.getHours() - 6 + 24) % 24) * HOUR) + now.getMinutes() * 60 + now.getSeconds()
  const index = Math.floor(sinceSix / PERIOD.shift)
  return {
    name: ['Morning shift', 'Evening shift', 'Night shift'][index],
    hours: ['06:00 to 14:00', '14:00 to 22:00', '22:00 to 06:00'][index],
    elapsed: sinceSix % PERIOD.shift,
  }
}

export type MachineState = { status: Status; note?: string; stoppedFor?: number }
export type Output = { made: number; due: number; plan: number }
export type StopEvent = { key: string; machine: Machine; at: Date; lasts: number; reason: string; open: boolean }

export type Plant = {
  now: Date
  shift: Shift
  machines: Record<string, MachineState>
  output: Record<ShedId, Output>
  stops: StopEvent[]
}

function stateOf(machine: Machine, t: number): MachineState {
  if (machine.stop) {
    const into = (t + machine.stop.offset) % machine.stop.every
    if (into < machine.stop.lasts) return { status: 'stopped', note: machine.stop.reason, stoppedFor: into }
  }
  if (machine.slow) return { status: 'slow', note: machine.slow }
  return { status: 'running' }
}

function recentStops(t: number): StopEvent[] {
  const events: StopEvent[] = []
  for (const machine of MACHINES) {
    if (!machine.stop) continue
    const { every, lasts, offset, reason } = machine.stop
    const latest = t - ((t + offset) % every)
    for (let i = 0; i < 6; i += 1) {
      const start = latest - i * every
      events.push({ key: `${machine.id}-${start}`, machine, at: new Date(start * 1000), lasts, reason, open: t - start < lasts })
    }
  }
  return events.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 12)
}

function readPlant(): Plant {
  const now = new Date()
  const t = Math.floor(now.getTime() / 1000)
  const shift = shiftAt(now)
  const sinceSix = (((now.getHours() - 6 + 24) % 24) * HOUR) + now.getMinutes() * 60 + now.getSeconds()
  const output = {} as Record<ShedId, Output>
  for (const shed of SHEDS) {
    const elapsed = shed.period === 'shift' ? shift.elapsed : sinceSix
    const slowest = slowestStage(shed.id)
    output[shed.id] = {
      made: Math.floor(elapsed / (slowest.avg / slowest.stations)),
      due: Math.floor((elapsed / PERIOD[shed.period]) * shed.plan),
      plan: shed.plan,
    }
  }
  return {
    now,
    shift,
    machines: Object.fromEntries(MACHINES.map((machine) => [machine.id, stateOf(machine, t)])),
    output,
    stops: recentStops(t),
  }
}

let current = readPlant()
let timer: number | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (timer === undefined) {
    timer = window.setInterval(() => {
      current = readPlant()
      listeners.forEach((notify) => notify())
    }, 1000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.clearInterval(timer)
      timer = undefined
    }
  }
}

/** Latest reading, for the 3D loop, which must not re-render React every second. */
export const plantNow = () => current

export function usePlant(): Plant {
  return useSyncExternalStore(subscribe, plantNow)
}

export function signalValue(signal: Machine['signals'][number], now: Date) {
  const t = now.getTime() / 1000
  const value = signal.base + signal.swing * 0.5 * (Math.sin(t / 7 + signal.base) + Math.sin(t / 3.1))
  return value.toFixed(signal.digits ?? 0)
}

/** Pieces per hour over the last eight full hours, oldest first. */
export function hourlyOutput(shed: Shed, now: Date) {
  const slowest = slowestStage(shed.id)
  const perHour = HOUR / (slowest.avg / slowest.stations)
  const hourNow = Math.floor(now.getTime() / 1000 / HOUR)
  return Array.from({ length: 8 }, (_, i) => {
    const hour = hourNow - 8 + i
    const wobble = Math.sin(hour * 12.9898 + shed.plan) * 0.09
    return { label: `${String(new Date(hour * HOUR * 1000).getHours()).padStart(2, '0')}:00`, made: perHour * (1 + wobble) }
  })
}

export const plannedPerHour = (shed: Shed) => shed.plan / (PERIOD[shed.period] / HOUR)

export function duration(seconds: number) {
  const s = Math.round(seconds)
  if (s < 60) return `${s}s`
  if (s < HOUR) {
    const rest = s % 60
    return rest ? `${Math.floor(s / 60)}m ${String(rest).padStart(2, '0')}s` : `${s / 60}m`
  }
  const minutes = Math.round((s % HOUR) / 60)
  return minutes ? `${Math.floor(s / HOUR)}h ${String(minutes).padStart(2, '0')}m` : `${Math.floor(s / HOUR)}h`
}

export const clockTime = (date: Date, seconds = false) =>
  date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })
