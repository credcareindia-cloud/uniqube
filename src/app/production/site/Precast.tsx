import { useMemo, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp01, clocks, PRECAST_DWELL, sim, span, world } from './clock'
import { box, Cabinet, Copies, cyl, hose, limb, mergeParts, Parts, range, type Part, type Spot } from './kit'
import { M } from './materials'
import { Crew, type Stand } from './people'

/*
 * Pallets go round a loop: north up the west lane while formwork and reinforcement go in, across
 * to the batching plant, then south down the east lane through curing to the lifting table.
 */

const WEST = 50.25
const EAST = 58.35
const TOP = 0.78
/** Cross transfers between the lanes. Pallets use the first and last. */
const CROSS = [28.35, 44.95, 78, 101.7]
const LIVE = range(6).map((i) => 51.5 + i * 4)
const LOOP: Array<[number, number]> = [
  ...[97.7, 93.7, 89.7, 85.7, 81.7, 78, 73.7, 69.7, 65.7, 61.6, 57.6, 53.6, 49.6, 45, 41.7, 37.7, 33.5, CROSS[0]].map((y): [number, number] => [WEST, y]),
  ...[24.1, 32.2, 36.2, 40.2, 45, ...LIVE, 78, 81.7, 85.7, 89.7, 93.7, 97.7, 107.7].map((y): [number, number] => [EAST, y]),
]
const STAGE = { forms: 0, mesh: 16, pour: 18, cured: 24, strip: 30, lift: 35 }

/**
 * Where a pallet is while the loop moves on. The lanes only have one free place, so they take turns:
 * the empty pallet leaves first, then the east lane, then the pallet for the pour, then the west lane.
 */
function onLoop(i: number, g: number): [number, number] {
  const [x, y] = LOOP[i]
  const [nx, ny] = LOOP[(i + 1) % LOOP.length]
  const mix = (a: number, b: number, from: number, to: number) => a + (b - a) * span(g, from, to)
  if (i === STAGE.pour - 1) return [mix(x, nx, 0.54, 0.78), mix(y, ny, 0.78, 1)]
  if (i === STAGE.pour) return [x, mix(y, ny, 0.3, 0.7)]
  if (i === STAGE.lift - 1) return [x, mix(y, ny, 0.28, 0.75)]
  if (i === STAGE.lift) return [mix(x, nx, 0.15, 0.4), g < 0.5 ? mix(y, CROSS[3], 0, 0.15) : mix(CROSS[3], ny, 0.6, 1)]
  return x === WEST ? [x, mix(y, ny, 0.6, 1)] : [x, mix(y, ny, 0.3, 0.7)]
}

/* Product: a wall panel with a window opening. */
const slabParts = (m: THREE.Material): Part[] => [
  box(-1.05, 0.16, 0, 0.8, 0.2, 2.8, m, { r: 0.01 }), box(1.05, 0.16, 0, 0.8, 0.2, 2.8, m, { r: 0.01 }),
  box(0, 0.16, -0.95, 1.3, 0.2, 0.9, m, { r: 0 }), box(0, 0.16, 0.95, 1.3, 0.2, 0.9, m, { r: 0 }),
]
const SHAPES: Record<string, () => Part[]> = {
  pallet: () => [box(0, 0.06, 0, 4.2, 0.08, 3.2, M.steel, { r: 0 }), ...[-2, 2].map((x) => box(x, -0.06, 0, 0.12, 0.14, 3.2, M.dark)), ...[-1.4, 0, 1.4].map((z) => box(0, -0.06, z, 3.9, 0.12, 0.1, M.dark))],
  forms: () => [
    ...[-1.5, 1.5].flatMap((x) => [box(x, 0.14, 0, 0.07, 0.23, 3, M.orange), ...[-1, 0, 1].map((z) => box(x * 1.05, 0.14, z, 0.16, 0.15, 0.12, M.black))]),
    ...[-1.44, 1.44].map((z) => box(0, 0.14, z, 2.95, 0.23, 0.07, M.orange)),
    ...[-0.62, 0.62].map((x) => box(x, 0.14, 0, 0.05, 0.23, 1.02, M.safety)), ...[-0.48, 0.48].map((z) => box(0, 0.14, z, 1.24, 0.23, 0.05, M.safety)),
  ],
  mesh: () => [
    ...range(14).filter((i) => Math.abs(-1.36 + i * 0.209) > 0.66).map((i) => box(-1.36 + i * 0.209, 0.22, 0, 0.022, 0.022, 2.75, M.rebar, { r: 0 })),
    ...range(14).filter((i) => Math.abs(-1.33 + i * 0.205) > 0.52).map((i) => box(0, 0.24, -1.33 + i * 0.205, 2.8, 0.022, 0.022, M.rebar, { r: 0 })),
    ...[-1.05, 1.05].flatMap((x) => range(6).map((i) => box(x, 0.24, -0.45 + i * 0.18, 0.75, 0.022, 0.022, M.rebar, { r: 0 }))),
  ],
  wet: () => slabParts(M.wet),
  cured: () => slabParts(M.concrete),
}

/** Overhead crane at the lifting table: a bridge on two runway beams. */
const RUNWAY = 6.4
const runway = (): Part[] => {
  const [x, , a] = world(EAST, 104.2)
  const b = world(EAST, 115)[2]
  return [-3.1, 3.1].flatMap((s) => [box(x + s, RUNWAY, (a + b) / 2, 0.22, 0.34, b - a, M.robot), ...[a + 0.2, (a + b) / 2, b - 0.2].map((z) => box(x + s, 0, z, 0.2, RUNWAY, 0.2, M.robot))])
}
const bridge = (): Part[] => [box(0, RUNWAY + 0.34, 0, 6.7, 0.34, 0.36, M.robot), box(0, RUNWAY - 0.1, 0, 0.8, 0.44, 0.7, M.black), ...[-3.1, 3.1].map((s) => box(s, RUNWAY + 0.3, 0, 0.3, 0.2, 0.9, M.black))]
const cables = (): Part[] => [-0.9, 0.9].map((x) => cyl(x, 0.5, 0, 0.022, 1, M.black, 'y', 0.022, 6))
const spreader = (): Part[] => [box(0, 0, 0, 2.2, 0.12, 0.12, M.orange), ...[-0.9, 0.9].map((x) => box(x, -0.12, 0, 0.08, 0.14, 0.26, M.cast))]

function Pallets() {
  const crane = useRef<THREE.Group>(null)
  const rope = useRef<THREE.Group>(null)
  const bar = useRef<THREE.Group>(null)
  const sets = useMemo(() => Object.entries(SHAPES).map(([kind, make]) => ({ kind, parts: mergeParts(make()) })), [])
  const refs = useRef<Record<string, Array<THREE.InstancedMesh | null>>>({})
  const spot = useMemo(() => new THREE.Object3D(), [])
  const lift = useMemo(() => new THREE.Object3D(), [])
  useFrame(() => {
    const { u } = clocks.precast
    const part = clamp01(u / PRECAST_DWELL)
    const go = clamp01((u - PRECAST_DWELL) / (1 - PRECAST_DWELL))
    const zero = 0.0001
    LOOP.forEach((_, i) => {
      spot.position.set(...world(...onLoop(i, go), TOP))
      spot.rotation.set(0, 0, 0)
      const put = (kind: string, amount: number, axis?: 'x' | 'y') => {
        spot.scale.set(amount ? (axis === 'x' ? amount : 1) : zero, amount ? (axis === 'y' ? amount : 1) : zero, amount ? 1 : zero)
        spot.updateMatrix()
        for (const mesh of refs.current[kind] ?? []) mesh?.setMatrixAt(i, spot.matrix)
      }
      put('pallet', 1)
      put('forms', i === STAGE.forms ? Math.max(0.05, part) : i > STAGE.forms && i < STAGE.strip ? 1 : i === STAGE.strip ? Math.max(0, 1 - part * 1.1) : 0, 'y')
      put('mesh', i === STAGE.mesh ? Math.max(0.05, part) : i > STAGE.mesh && i <= STAGE.pour ? 1 : 0, 'x')
      put('wet', i === STAGE.pour ? Math.max(0.05, part) : i > STAGE.pour && i < STAGE.cured ? 1 : 0, 'y')
      if (i !== STAGE.lift) put('cured', i >= STAGE.cured && i < STAGE.lift ? 1 : 0)
    })
    // The finished panel tilts up on its edge, then the crane carries it south to the rack.
    const [x, y] = LOOP[STAGE.lift]
    const tilt = span(part, 0.08, 0.4) * 1.45
    const away = span(part, 0.62, 0.92) * 0.58
    const up = span(part, 0.45, 0.62) - span(part, 0.92, 1)
    lift.position.set(...world(x, y - 1.4 + away * 7.6, TOP + 0.1 + up * 1.1 - away * 0.95))
    lift.rotation.set(-tilt, 0, 0)
    lift.updateMatrix()
    spot.position.set(0, 0, 1.4)
    spot.scale.set(1, 1, 1)
    spot.updateMatrix()
    spot.matrix.premultiply(lift.matrix)
    for (const mesh of refs.current.cured ?? []) mesh?.setMatrixAt(STAGE.lift, spot.matrix)
    // The crane holds the panel's top edge, then comes back for the next one.
    const home = span(u, 0.76, 0.95)
    const top = lift.position.y + 2.8 * Math.sin(tilt) + 0.12
    const hold = span(part, 0.02, 0.08)
    const high = 3.9
    const barY = (high + (top - high) * hold) * (1 - home) + high * home
    if (crane.current) crane.current.position.set(lift.position.x, 0, (lift.position.z + 2.8 * Math.cos(tilt)) * (1 - home) + (world(x, y - 1.4)[2] + 2.8) * home)
    if (bar.current) bar.current.position.y = barY
    if (rope.current) {
      rope.current.position.y = barY
      rope.current.scale.y = RUNWAY - barY
    }
    for (const list of Object.values(refs.current)) for (const mesh of list) if (mesh) mesh.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <Parts make={runway} />
      <group ref={crane}>
        <Parts make={bridge} />
        <group ref={rope}><Parts make={cables} /></group>
        <group ref={bar}><Parts make={spreader} /></group>
      </group>
      {sets.map(({ kind, parts }) =>
        parts.map(({ g, m }, k) => (
          <instancedMesh
            key={`${kind}${k}`}
            args={[g, m, LOOP.length]}
            castShadow
            receiveShadow
            frustumCulled={false}
            ref={(node) => {
              ;(refs.current[kind] ??= [])[k] = node
            }}
          />
        )),
      )}
    </>
  )
}

/* ---------- lanes and machines ---------- */

const lane = (x: number, from: number, to: number): Part[] => {
  const [cx, , a] = world(x, from)
  const b = world(x, to)[2]
  return [
    ...[-1.2, 1.2].map((s) => box(cx + s, 0.4, (a + b) / 2, 0.16, 0.2, b - a, M.frame)),
    ...range(Math.floor((b - a) / 1.95)).flatMap((i) => [-1.2, 1.2].flatMap((s) => [box(cx + s, 0, a + 1 + i * 1.95, 0.14, 0.4, 0.14, M.frame), cyl(cx + s, 0.64, a + 1 + i * 1.95, 0.09, 0.2, M.rubber, 'x', 0.09, 14)])),
  ]
}

/** Gantry across one lane, on floor rails, with a tool that works over the pallet. */
function Gantry({ at, colour = M.orange, travel = 1, tool, active = 1 }: { at: [number, number]; colour?: THREE.Material; travel?: number; tool: () => Part[]; active?: number }) {
  const bridge = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  useFrame(() => {
    if (sim.paused) return
    const part = clamp01(clocks.precast.u / PRECAST_DWELL)
    const sweep = 0.5 - 0.5 * Math.cos(part * Math.PI * 2 * active)
    if (bridge.current) bridge.current.position.z = (sweep - 0.5) * 2 * travel
    if (head.current) head.current.position.x = Math.sin(part * Math.PI * 6 * active) * 1.1
  })
  return (
    <group position={world(...at)}>
      <Parts make={() => [-2.8, 2.8].flatMap((x) => [box(x, 0, 0, 0.12, 0.08, 4.4 + travel, M.steel)])} />
      <group ref={bridge}>
        <Parts
          make={() => [
            ...[-2.8, 2.8].flatMap((x) => [box(x, 0.08, 0, 0.3, 0.26, 1.9, M.black), box(x, 0.3, -0.6, 0.2, 2.5, 0.2, colour), box(x, 0.3, 0.6, 0.2, 2.5, 0.2, colour), box(x, 1.4, 0, 0.12, 0.14, 1.2, colour)]),
            ...[-0.6, 0.6].map((z) => box(0, 2.72, z, 5.8, 0.3, 0.24, colour, { r: 0.03 })),
            box(2.97, 0.9, 0, 0.12, 0.9, 0.6, M.grey),
          ]}
        />
        <group ref={head}><Parts make={tool} /></group>
      </group>
    </group>
  )
}
const gripTool = (): Part[] => [box(0, 2.5, 0, 0.7, 0.7, 1, M.grey), cyl(0, 2.1, 0, 0.09, 0.9, M.steel), box(0, 1.55, 0, 0.6, 0.12, 0.6, M.black), ...[-0.2, 0.2].map((x) => box(x, 1.38, 0, 0.06, 0.2, 0.3, M.cast))]
const meshTool = (): Part[] => [box(0, 2.5, 0, 0.7, 0.6, 1, M.grey), box(0, 1.75, 0, 1.9, 0.1, 0.1, M.steel), ...[-0.85, 0, 0.85].flatMap((x) => [cyl(x, 1.55, 0, 0.03, 0.45, M.steel, 'y', 0.03, 8), box(x, 1.3, 0, 0.1, 0.08, 1.4, M.black)]), cyl(0, 2.1, 0, 0.07, 0.8, M.steel)]
const floatTool = (): Part[] => [box(0, 2.5, 0, 0.7, 0.6, 1, M.grey), cyl(0, 1.9, 0, 0.07, 1.2, M.steel), cyl(0, 1.24, 0, 0.5, 0.05, M.steel, 'y', 0.5, 28), cyl(0, 1.32, 0, 0.18, 0.16, M.dark)]

/** Hopper that fills the mould from side to side. */
const hopperTool = (): Part[] => [
  { g: new THREE.CylinderGeometry(1.15, 0.42, 1.3, 4, 1).toNonIndexed().rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, 2.4, 0), m: M.grey },
  box(0, 3.04, 0, 1.75, 0.12, 1.4, M.dark),
  box(0, 1.5, 0, 0.7, 0.3, 0.6, M.dark),
  cyl(0, 1.44, 0, 0.12, 1.1, M.steel, 'x'),
]

/** Batching tower north of the spreader. Aggregate bins stand outside the shed and feed it by belt. */
const plant = (): Part[] => {
  const [x, , z] = world(EAST, 19.3)
  const silo = (sx: number, sy: number): Part[] => {
    const [a, , b] = world(sx, sy)
    return [
      cyl(a, 6.4, b, 1.5, 6, M.white, 'y', 1.5, 32), cyl(a, 2.8, b, 0.3, 1.3, M.white, 'y', 1.5, 32), cyl(a, 9.65, b, 1.51, 0.5, M.white, 'y', 0.5, 32),
      ...[-1, 1].flatMap((i) => [-1, 1].map((k) => box(a + i * 1.1, 0, b + k * 1.1, 0.16, 3.6, 0.16, M.dark))),
      ...range(3).map((i) => cyl(a, 4.2 + i * 2, b, 1.525, 0.08, M.dark, 'y', 1.525, 32)),
      limb([a - 0.3, 2.4, b], [x + 1.4, 6.6, z], 0.13, M.dark, 10),
    ]
  }
  const north = world(EAST, 13.15)[2]
  const hopper = (at: number): Part[] => [
    { g: new THREE.CylinderGeometry(1.5, 0.4, 1.5, 4, 1).toNonIndexed().rotateY(Math.PI / 4).scale(1.45, 1, 0.92).translate(at, 2.35, north), m: M.grey },
    box(at, 3.06, north, 3.1, 0.1, 2, M.dark), box(at, 3.17, north, 2.7, 0.16, 1.6, at < x ? M.sand : M.gravel, { r: 0.06 }),
    ...[-1.45, 1.45].flatMap((a) => [-0.95, 0.95].map((b) => box(at + a, 0, north + b, 0.14, 3.1, 0.14, M.dark))),
  ]
  return [
    ...[-3.1, 3.1].flatMap((a) => [-1.25, 1.25].map((b) => box(x + a, 0, z + b, 0.24, 6.2, 0.24, M.column))),
    ...[3.2, 6.2].map((h) => box(x, h, z, 6.5, 0.16, 2.8, M.dark)),
    box(x, 6.36, z, 4.6, 2.5, 2.6, M.white, { r: 0.04 }),
    box(x, 8.86, z, 5, 0.14, 3, M.dark),
    box(x, 6.9, z + 1.31, 2.6, 0.9, 0.03, M.glass, { r: 0 }),
    cyl(x, 4.6, z, 1.1, 1.5, M.grey, 'y', 1.2, 32),
    cyl(x, 3.3, z + 0.3, 0.32, 0.9, M.dark, 'y', 0.5, 20),
    hose([[x, 3, z + 0.5], [x, 3.2, z + 1.8], [x, 3.6, z + 3.2], [x, 3.75, z + 4.2], [x, 3.3, z + 4.8]], 0.16, M.dark), cyl(x, 3.36, z + 4.8, 0.24, 0.3, M.cast, 'y', 0.2, 20),
    ...[1.42].flatMap((b) => [3.9, 4.3].map((h) => cyl(x, h, z + b, 0.03, 6.4, M.safety, 'x', 0.03, 8))),
    ...silo(63.87, 16.55), ...silo(63.87, 20.1),
    ...hopper(x - 2.4), ...hopper(x + 2.4),
    // Collecting belt under the bins, then the inclined belt over the shed wall
    box(x, 1, north, 6.6, 0.16, 0.7, M.dark), box(x, 1.16, north, 6.4, 0.04, 0.5, M.black),
    ...[-0.5, 0.5].map((s) => limb([x + s, 0.9, north + 0.2], [x + s, 7.4, z - 1.2], 0.09, M.dark, 8)),
    limb([x, 0.94, north + 0.2], [x, 7.44, z - 1.2], 0.3, M.black, 8),
  ]
}

/** Stacked curing positions, with the live pallets passing through the lowest level. */
const LEVELS = 4
const CHAMBER = { from: 49, to: 74 }
const chamber = (): Part[] => {
  const [x, , a] = world(EAST, CHAMBER.from)
  const b = world(EAST, CHAMBER.to)[2]
  const mid = (a + b) / 2
  const h = 1.9 + LEVELS * 0.85
  return [
    ...range(7).flatMap((i) => [-2.55, 2.55].map((s) => box(x + s, 0, a + 0.1 + (i * (b - a - 0.2)) / 6, 0.16, h, 0.16, M.frame))),
    ...range(LEVELS).flatMap((l) => [-2.35, 2.35].map((s) => box(x + s, 1.62 + l * 0.85, mid, 0.3, 0.1, b - a, M.steel, { r: 0 }))),
    box(x, h, mid, 5.7, 0.2, b - a + 0.4, M.white),
    box(x - 2.8, 0.1, mid, 0.08, h - 0.1, b - a, M.white, { r: 0 }),
    ...[a - 0.1, b + 0.1].map((z) => box(x, 1.75, z, 5.6, h - 1.75, 0.1, M.white, { r: 0 })),
    ...range(3).map((i) => box(x + 1.4, h + 0.2, a + 4 + i * 8.4, 1.4, 0.8, 1.8, M.grey)),
    cyl(x + 2.75, h + 0.12, mid, 0.09, b - a, M.hot, 'z', 0.09, 12),
  ]
}
/** Hot water plant for the chamber, in the room against the east wall. */
const heating = (): Part[] => {
  const [tx, , tz] = world(65.6, 60.8)
  const [vx, , vz] = world(65.7, 63.7)
  const [wx, , wz] = world(63.6, 60.4)
  return [
    cyl(tx, 1.15, tz, 0.62, 2.3, M.white, 'z', 0.62, 28), ...[-0.8, 0.8].map((s) => box(tx, 0, tz + s, 1, 0.6, 0.18, M.dark)), cyl(tx, 0.8, tz - 1.6, 0.26, 0.7, M.orange, 'z', 0.26, 20),
    cyl(vx, 1.45, vz, 0.57, 2.3, M.white, 'y', 0.57, 28), cyl(vx, 2.72, vz, 0.57, 0.26, M.white, 'y', 0.2, 28), ...range(3).map((i) => cyl(vx + Math.cos(i * 2.1) * 0.42, 0.15, vz + Math.sin(i * 2.1) * 0.42, 0.05, 0.4, M.dark, 'y', 0.05, 8)),
    ...[-0.7, 0, 0.7].flatMap((s) => [box(wx, 0, wz + s, 0.7, 0.16, 0.34, M.dark), cyl(wx - 0.12, 0.34, wz + s, 0.13, 0.38, M.cold, 'x', 0.13, 14), cyl(wx + 0.2, 0.34, wz + s, 0.16, 0.12, M.cast, 'x', 0.16, 14)]),
    hose([[wx + 0.3, 0.4, wz], [wx + 0.7, 1.2, wz], [tx - 0.7, 1.9, tz], [tx, 1.9, tz]], 0.06, M.hot),
    hose([[vx, 2.8, vz], [vx - 0.6, 3, vz], [wx - 1.2, 3, vz], [wx - 2.6, 3, vz]], 0.07, M.hot),
  ]
}
const STORED: Spot[] = range(LEVELS).flatMap((l) => LIVE.map((y): Spot => ({ p: world(EAST, y, 1.72 + l * 0.85) })))
const RACKED: Spot[] = range(6).map((i) => ({ p: world(EAST, 111.6 + i * 0.32, 0.35), r: [-1.45, 0, 0] }))

const CREW: Stand[] = [
  { p: world(WEST - 2.45, 95.6), turn: Math.PI / 2, reach: true }, { p: world(WEST + 2.45, 92.4), turn: -Math.PI / 2, reach: true },
  { p: world(WEST - 2.45, 80.4), turn: Math.PI / 2, reach: true }, { p: world(WEST + 2.45, 66.4), turn: -Math.PI / 2, reach: true }, { p: world(WEST + 2.45, 55), turn: -Math.PI / 2 },
  { p: world(WEST + 2.45, 36.8), turn: -Math.PI / 2, reach: true }, { p: world(WEST - 2.45, 38.4), turn: Math.PI / 2, reach: true }, { p: world(EAST + 3.2, 27.4), turn: -Math.PI / 2, reach: true },
  { p: world(EAST + 2.4, 37.2), turn: -Math.PI / 2, reach: true }, { p: world(EAST + 2.4, 84.6), turn: -Math.PI / 2, reach: true },
  { p: world(EAST + 2.6, 105.4), turn: -Math.PI / 2, reach: true }, { p: world(EAST + 2.7, 110.4), turn: Math.PI },
]

export function Precast({ children }: { children?: ReactNode }) {
  const stored = useMemo(() => mergeParts([...SHAPES.pallet(), ...SHAPES.forms(), ...SHAPES.cured()]), [])
  const racked = useMemo(() => mergeParts(slabParts(M.concrete)), [])
  return (
    <>
      <Parts
        make={() => [
          ...lane(WEST, 26.7, 103.4), ...lane(EAST, 22.4, 109.4),
          ...CROSS.flatMap((y) => { const [a, , z] = world((WEST + EAST) / 2, y); return [-1, 1].flatMap((s) => [box(a, 0, z + s, 8.1, 0.14, 0.14, M.steel), box(a, 0.02, z + s * 1.4, 8.1, 0.02, 0.12, M.line, { r: 0 })]) }),
          // Formwork profiles in racks between the lanes
          ...[83, 87.6, 92.4, 96.9].flatMap((y) => { const [a, , z] = world(54.2, y); return [...[-1.6, 1.6].flatMap((s) => [box(a, 0, z + s, 0.9, 0.1, 0.1, M.dark), box(a, 0.1, z + s, 0.08, 1.3, 0.08, M.dark), ...[0.45, 0.9, 1.3].map((h) => box(a, h, z + s, 0.86, 0.06, 0.08, M.dark))]), ...[0.51, 0.96, 1.36].flatMap((h) => [-0.3, -0.17, 0.17, 0.3].map((s) => box(a + s, h, z, 0.07, 0.2, 4, M.orange)))] }),
        ]}
      />
      <Pallets />
      <Gantry at={[WEST, 97.2]} tool={gripTool} />
      <Gantry at={[WEST, 33.3]} tool={meshTool} colour={M.robot} />
      <Gantry at={[EAST, 24.1]} tool={hopperTool} travel={0.5} colour={M.robot} />
      <Gantry at={[EAST, 40]} tool={floatTool} active={2} />
      <Gantry at={[EAST, 81.6]} tool={gripTool} active={2} />
      <Parts make={heating} />
      <Parts make={plant} />
      <Parts make={chamber} />
      {stored.map(({ g, m }, i) => <Copies key={i} g={g} m={m} spots={STORED} />)}
      {racked.map(({ g, m }, i) => <Copies key={i} g={g} m={m} spots={RACKED} />)}
      <Parts
        make={() => {
          const [x, , z] = world(EAST, 112.2)
          const t = world(EAST, 106.1)[2]
          return [
            ...[-1.6, 1.6].flatMap((s) => [box(x + s, 0, z, 0.16, 0.2, 3.2, M.orange), box(x + s, 0.1, z + 1.3, 0.12, 2.8, 0.12, M.orange, { rx: 0.12 })]),
            // Tilting table hinge
            box(x, 0, t, 3.6, 0.5, 0.3, M.orange), ...[-1.2, 1.2].map((s) => cyl(x + s, 0.5, t + 1.4, 0.08, 1, M.steel)),
          ]
        }}
      />
      <group position={world(EAST + 3.2, 46.9)}><Cabinet at={[0, 0]} turn={-Math.PI / 2} /></group>
      <group position={world(WEST - 3.3, 78)}><Cabinet at={[0, 0]} turn={Math.PI / 2} /></group>
      <Crew at={CREW} />
      {children}
    </>
  )
}
