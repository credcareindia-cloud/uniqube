import { useEffect, useState } from 'react'
import type { ShedId } from '../plant'

/**
 * Process data for the site twin.
 *
 * Positions are read from the precast machine layout drawing: x runs east and y runs south, in
 * metres from the north-west corner of the plot.
 * Cycle times marked `assumed` are placeholders to confirm with the factory.
 */

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const ease = (v: number) => {
  const c = clamp01(v)
  return c * c * (3 - 2 * c)
}
/** Eased 0 to 1 while `v` passes from `a` to `b`. */
export const span = (v: number, a: number, b: number) => ease((v - a) / (b - a))

/** Middle of the plot, used as the origin of the 3D scene. */
export const ORIGIN = { x: 62, y: 65 }
export const world = (x: number, y: number, up = 0): [number, number, number] => [x - ORIGIN.x, up, y - ORIGIN.y]

/* ---------- robotic panel line ---------- */

/** Every place a wall stops on the line, north to south. */
export const SLOT = { load: 0, fastenA: 1, flipA: 2, fastenB: 3, board: 4, finish: 5, flipB: 6, services: 7, insulate: 11, rack: 12 } as const
export const SLOTS = 13
export const LINE_X = 39
/** Middle of each bed on the plan. The first place is where the crane waits with the next frame. */
const SLOT_Y = [57.5, 61.65, 65.25, 69.45, 74.05, 78.65, 82.7, 86.45, 90.2, 93.95, 97.7, 101.95, 106.5]
export const slotY = (slot: number) => SLOT_Y[slot]
export const slotAlong = (slot: number) => SLOT_Y[slot] - SLOT_Y[0]
/** Distance to the next bed. */
export const gap = (slot: number) => (slot < SLOTS - 1 ? SLOT_Y[slot + 1] - SLOT_Y[slot] : 0)
/** Seconds of work per wall in each slot. */
const SLOT_TIME = [186, 168, 84, 171, 174, 207, 84, 189, 189, 189, 189, 178, 116]
export const TAKT = Math.max(...SLOT_TIME)
export const DWELL = 0.8
export const RACK_SIZE = 8
export const SCREWS_UNTIL = 0.56

/* ---------- clocks ---------- */

export type Clock = { u: number; count: number; takt: number; speeds: number[]; speed: number }
const clock = (takt: number, speeds: number[], u: number, count: number): Clock => ({ u, count, takt, speeds, speed: speeds[speeds.length - 1] })

/** One cycle per shed: a member, a wall, a pallet move, and a row of four pods. */
export const clocks: Record<ShedId, Clock> = {
  cnc: clock(60, [1, 3, 6], 0.2, 0),
  panels: clock(TAKT, [1, 5, 12], 0.1, 3),
  precast: clock(2160, [1, 30, 150], 0.3, 4),
  pods: clock(11520, [1, 100, 600], 0.2, 0),
}

/** Read by the 3D loop every frame, so it lives outside React. */
export const sim = { paused: false, follow: null as number | null }

export function advance(delta: number) {
  if (sim.paused) return
  const step = Math.min(delta, 0.1)
  for (const row of Object.values(clocks)) {
    row.u += (step * row.speed) / row.takt
    if (row.u < 1) continue
    row.u -= 1
    row.count += 1
    if (row === clocks.panels && sim.follow !== null) sim.follow = sim.follow >= SLOTS - 1 ? 0 : sim.follow + 1
  }
}

export const line = clocks.panels
export const moving = (u: number) => span(u, DWELL, 1)
/** 0 to 1 through a slot's own work. Fast stations finish early and wait. */
export const work = (slot: number, u = line.u) => clamp01(u / ((DWELL * SLOT_TIME[slot]) / TAKT))
/** Fastening on the first bed waits until the crane is clear. */
export const fastened = (slot: number) => (slot === SLOT.fastenA ? clamp01((work(slot) - 0.07) / 0.93) : work(slot))
/** The part of a precast cycle spent working. Pallets move in the rest. */
export const PRECAST_DWELL = 0.7

/* ---------- steps shown to people ---------- */

export type Step = {
  id: string
  name: string
  about: string
  /** Seconds per piece, with its target. Left out where the plan gives none. */
  time?: [avg: number, target: number]
  assumed?: boolean
  slots?: number[]
  /** Camera on the plan: x, y and height. */
  eye: [x: number, y: number, up: number]
  look: [x: number, y: number, up: number]
}

/** Camera beside the panel line, looking east with the line running left to right. */
const beside = (slot: number, along: number, up: number, out: number, aim: [number, number, number] = [0, 1.1, 0]) => ({
  eye: [LINE_X - out, slotY(slot) + along, up] as Step['eye'],
  look: [LINE_X - aim[2], slotY(slot) + aim[0], aim[1]] as Step['look'],
})

export const STEPS: Record<ShedId, Step[]> = {
  cnc: [
    { id: 'lgs-former', name: 'CNC purlin machine', about: 'Unwinds light gauge coil, then punches and forms it to length.', eye: [24, 31.5, 5.8], look: [32.2, 25, 0.8] },
    { id: 'purlin', name: 'C and U purlin machine', about: 'Forms the C and U sections for studs, tracks and heavier members.', eye: [27.6, 36, 5.6], look: [35.4, 28.5, 0.7] },
    { id: 'coils', name: 'Coil storage', about: 'Places for 36 coils along the wall, up to 5 tonnes each, beside both machines.', eye: [35.8, 35.5, 5.4], look: [44.4, 25.6, 0.6] },
  ],
  panels: [
    { id: 'prep', name: 'Frame assembly', about: 'Crews set studs and tracks on eight tables. An overhead crane carries each frame to the first bed.', time: [186, 192], slots: [SLOT.load], eye: [23.6, 61, 10.2], look: [38.4, 53.6, 0.6] },
    { id: 'fasten-a', name: 'Fasten side A', about: 'Two robots drive the screws at every stud and track joint.', time: [168, 192], assumed: true, slots: [SLOT.fastenA], ...beside(SLOT.fastenA, 3, 3.5, 6.2) },
    { id: 'flip-1', name: 'First flip', about: 'The frame is clamped between two conveyors and the ring turns it over.', time: [84, 192], assumed: true, slots: [SLOT.flipA], ...beside(SLOT.flipA, 3.6, 3.1, 6.2, [0, 0.9, 0]) },
    { id: 'fasten-b', name: 'Fasten side B', about: 'Two more robots fasten the opposite face.', time: [171, 192], assumed: true, slots: [SLOT.fastenB], ...beside(SLOT.fastenB, 3, 3.5, 6.2) },
    { id: 'board', name: 'Board placement', about: 'A vacuum gripper lifts boards from the stacks and lays them on the frame.', time: [174, 192], slots: [SLOT.board], ...beside(SLOT.board, 5.6, 6.6, 9.6, [0, 0.8, 1.9]) },
    { id: 'finish', name: 'Screw and cut', about: 'A robot screws the full board pattern, then cuts out the window opening.', time: [207, 192], slots: [SLOT.finish], ...beside(SLOT.finish, 3, 4.1, 6.4, [0, 1.2, -0.5]) },
    { id: 'flip-2', name: 'Second flip', about: 'The wall turns board side down, so the open frame faces up.', time: [84, 192], assumed: true, slots: [SLOT.flipB], ...beside(SLOT.flipB, 3.6, 3.1, 6.2, [0, 0.9, 0]) },
    { id: 'services', name: 'Electrical and plumbing', about: 'Four tables tilt the walls upright so crews can fit conduit, boxes and pipework.', time: [189, 192], slots: [7, 8, 9, 10], ...beside(SLOT.services, 12.4, 4.9, 9.4, [5.6, 1.6, 0.8]) },
    { id: 'insulate', name: 'Insulation', about: 'Rockwool goes into every bay of the frame, worked from both sides.', time: [178, 192], assumed: true, slots: [SLOT.insulate], ...beside(SLOT.insulate, 2.8, 3.7, 5.6) },
    { id: 'rack', name: 'Racking', about: 'A robot lifts the finished wall and stands it on one of two racks, so it never waits.', time: [116, 120], assumed: true, slots: [SLOT.rack], ...beside(SLOT.rack, 8.6, 7.4, 11.4, [0.9, 1, 2.8]) },
  ],
  precast: [
    { id: 'shutter', name: 'Clean and shutter', about: 'Empty pallets are cleaned at the south end and a gantry sets the formwork from the racks between the lanes.', time: [2040, 2160], assumed: true, eye: [57.8, 102.6, 5.7], look: [50.8, 94.2, 0.5] },
    { id: 'rebar', name: 'Reinforcement', about: 'Bar mesh from the assembly area goes into the formwork, just before the pour.', time: [1860, 2160], assumed: true, eye: [55.8, 45.5, 6.2], look: [50.2, 32.6, 0.8] },
    { id: 'pour', name: 'Pour and vibrate', about: 'Concrete drops from the batching plant into the spreader, which fills each mould.', time: [1440, 2160], assumed: true, eye: [71.5, 36.5, 10.5], look: [58, 22, 2.4] },
    { id: 'level', name: 'Level and finish', about: 'The wet surface is levelled and floated before curing.', time: [1500, 2160], assumed: true, eye: [66.8, 48.4, 5.6], look: [58.2, 39.6, 0.6] },
    { id: 'cure', name: 'Curing chamber', about: 'Pallets are held warm and humid in stacked positions until the panels can be lifted.', time: [28080, 28800], assumed: true, eye: [72, 78.5, 9], look: [58.4, 61.5, 1.6] },
    { id: 'lift', name: 'Lift and load', about: 'Formwork comes off, the panel tilts upright, leaves its pallet and is racked by the south door.', time: [1200, 2160], assumed: true, eye: [71.5, 121, 9.4], look: [58, 108.6, 1.7] },
  ],
  pods: [
    { id: 'floor', name: 'Phase 1, floor', about: 'Pod floors arrive, are waterproofed and tiled.', time: [5040, 4800], eye: [92.5, 48.5, 10.5], look: [104.6, 36.5, 0.2] },
    { id: 'walls', name: 'Phase 2, walls', about: 'Steel frames go up and are boarded, then the pod is flood tested.', time: [4920, 5400], eye: [92.5, 66, 10.5], look: [104.6, 54, 0.2] },
    { id: 'tiling', name: 'Phase 3, tiling', about: 'Wall tiling and grouting, with teams working side by side.', time: [25680, 25200], eye: [92.5, 83.6, 10.5], look: [104.6, 71.6, 0.2] },
    { id: 'fixtures', name: 'Phase 4, fixtures', about: 'Plumbing, wiring, sanitaryware, mirrors and shower glass.', time: [11640, 12000], assumed: true, eye: [92.5, 101.2, 10.5], look: [104.6, 89.2, 0.2] },
    { id: 'dispatch', name: 'Phase 5, wrap', about: 'Final checks, ceiling closed, wrapped and moved out to storage.', time: [2700, 2700], assumed: true, eye: [92.5, 118.6, 10.5], look: [104.6, 106.6, 0.2] },
  ],
}

export const stepIndex = (shed: ShedId, id: string | null) => STEPS[shed].findIndex((row) => row.id === id)
export const isSlow = (step: Step) => !!step.time && step.time[0] > step.time[1] * 1.03
/** The step a followed wall is at. */
export const stepOfSlot = (slot: number) => STEPS.panels.findIndex((row) => row.slots?.includes(slot))

/** 0 to 1 through the step's current piece, for progress bars. */
export function progress(shed: ShedId, index: number): number {
  const step = STEPS[shed][index]
  if (shed === 'panels') return work(step.slots![0])
  return clamp01(clocks[shed].u / (shed === 'precast' ? PRECAST_DWELL : 0.8))
}

/** One plain sentence on what the step is doing right now. */
export function activity(shed: ShedId, index: number, slotNow?: number): string {
  const id = STEPS[shed][index].id
  const { u, count } = clocks[shed]
  if (shed !== 'panels') {
    if (shed === 'cnc') return id === 'coils' ? '36 coils in store' : u < 0.8 ? 'Forming the next section' : 'Cutting to length and stacking'
    const dwell = shed === 'precast' ? PRECAST_DWELL : 0.8
    if (u > dwell) return shed === 'precast' ? 'Pallets are moving to the next position' : 'Pods are moving one row south'
    const part = clamp01(u / dwell)
    const lines: Record<string, string> = {
      shutter: 'Setting formwork for the next panel', rebar: 'Placing the bar mesh', pour: `Filling the mould, ${Math.round(part * 100)}%`,
      level: 'Floating the wet surface', cure: '30 pallets curing', lift: part < 0.45 ? 'Tilting the panel upright' : 'Lifting the panel onto the rack',
      floor: '20 floors in progress', walls: '20 pods in progress', tiling: '20 pods in progress', fixtures: '20 pods in progress', dispatch: '20 pods in progress',
    }
    return lines[id]
  }
  const slot = slotNow ?? STEPS.panels[index].slots![0]
  const w = fastened(slot)
  if (u > DWELL) return slot === SLOT.rack ? 'Robot is returning for the next wall' : 'Moving to the next station'
  if (w >= 1 && SLOT_TIME[slot] < TAKT) return 'Done, waiting for screw and cut'
  const of = (total: number) => `${Math.min(total, Math.floor(w * total) + 1)} of ${total}`
  switch (id) {
    case 'prep': return w < 0.3 ? 'Crane is collecting the next frame' : w < 0.62 ? 'Carrying the frame to the line' : 'Crew is setting out the next frame'
    case 'fasten-a':
    case 'fasten-b': return `Fastening joint ${Math.min(20, (Math.floor(w * 10) + 1) * 2)} of 20`
    case 'flip-1':
    case 'flip-2': return w < 0.15 ? 'Clamping the frame' : w > 0.85 ? 'Releasing the clamps' : `Turning over, ${Math.round(span(w, 0.15, 0.85) * 180)}°`
    case 'board': return `Placing board ${of(3)}`
    case 'finish': return w < SCREWS_UNTIL ? `Screwing boards, ${Math.round((w / SCREWS_UNTIL) * 100)}% done` : 'Cutting the window opening'
    case 'services': return w < 0.12 ? 'Tilting the walls upright' : w > 0.88 ? 'Lowering the walls' : 'Fitting conduit, boxes and pipework'
    case 'insulate': return `Filling bay ${of(9)}`
    default: return w < 0.9 ? 'Moving the wall to the rack' : `Rack holds ${(count % RACK_SIZE) + 1} of ${RACK_SIZE}`
  }
}

/** Re-renders the caller a few times a second, enough for text and progress bars. */
export function useSim(every = 250) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), every)
    return () => window.clearInterval(timer)
  }, [every])
  return sim
}
