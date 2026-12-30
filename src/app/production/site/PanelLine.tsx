import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp01, fastened, gap, line, LINE_X, SCREWS_UNTIL, sim, SLOT, slotAlong, SLOTS, slotY, span, work, world } from './clock'
import { box, Copies, cyl, hose, mergeParts, Parts, range, RollerBed, type Part, type Spot } from './kit'
import { M } from './materials'
import { Crew, type Stand } from './people'
import { aim, along, RobotArm, type Key, type Pose } from './RobotArm'
import { BOARD_SCREWS, boardX, CENTRE, CUT_FROM, CUT_TO, frame, looseBoard, members, RACK_ROBOT, RackedWalls, rackPose, ROLL_TOP, sawAt, STUDS, studX, TABLE, tiltAt, tiltedY, tiltedZ, HINGE, Wall, WALL, wallAt } from './Wall'

/*
 * Drawn along x with the crew side facing +z, then turned so that it runs north to south with
 * the crew side facing west, as on the plan.
 */

const BED = { width: 3 }

/* ---------- frame assembly ---------- */

const tableParts = (): Part[] => [
  ...[-1.25, 0, 1.25].map((z) => box(0, ROLL_TOP - 0.1, z, 3.9, 0.1, 0.14, M.frame)),
  ...[-1.75, 0, 1.75].flatMap((x) => [box(x, ROLL_TOP - 0.18, 0, 0.12, 0.08, 2.9, M.frame), ...[-1.3, 1.3].map((z) => box(x, 0, z, 0.1, ROLL_TOP - 0.18, 0.1, M.frame))]),
  ...[-1.2, 0, 1.2].flatMap((x) => [-1.47, 1.47].map((z) => box(x, ROLL_TOP - 0.02, z, 0.16, 0.09, 0.08, M.safety))),
]

/** Eight manual assembly tables in two rows, relative to the first place on the line. */
const ROWS = [42.7, 46.7, 50.7, 54.7].map((y) => y - slotY(0))
const EAST_ROW = -4.85
const TABLES = ROWS.flatMap((x, row) => [TABLE.z, EAST_ROW].map((z) => ({ x, z, row }))).filter((t) => !(t.row === 3 && t.z === TABLE.z))
const PREP_CREW: Stand[] = [
  ...[TABLE, ...TABLES].flatMap(({ x, z }, i): Stand[] => [
    { p: [x - 0.9, 0, z + 1.95], turn: Math.PI, reach: i % 2 === 0 },
    ...(i % 3 ? [{ p: [x + 0.8, 0, z - 1.95] as [number, number, number], turn: 0, reach: i % 2 === 1 }] : []),
  ]),
]

function Prep() {
  const laid = useRef<Array<THREE.Mesh | null>>([])
  const bridge = useRef<THREE.Group>(null)
  const trolley = useRef<THREE.Group>(null)
  const mast = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Group>(null)
  const wall = useRef(new THREE.Object3D())
  useFrame(() => {
    const w = work(SLOT.load)
    const built = w < 0.42 ? 0 : Math.ceil(span(w, 0.42, 0.98) * members().length)
    laid.current.forEach((mesh, i) => mesh && (mesh.visible = i < built))
    if (!bridge.current || !trolley.current || !mast.current || !beam.current) return
    wallAt(SLOT.load, line.u, wall.current)
    // Lets go on the first bed, comes back for the next frame, then carries it south.
    const holding = w >= 0.3
    const back = span(w, 0.05, 0.2)
    const start = gap(SLOT.load)
    bridge.current.position.x = holding ? wall.current.position.x : start + (TABLE.x - start) * back
    trolley.current.position.z = holding ? wall.current.position.z : TABLE.z * back
    const y = holding ? wall.current.position.y : CENTRE + 1.35 * (span(w, 0, 0.05) - span(w, 0.21, 0.29))
    beam.current.position.y = y
    mast.current.scale.y = 3.96 - y
    mast.current.position.y = y
  })
  return (
    <>
      <group position={[TABLE.x, 0, TABLE.z]}>
        <Parts make={tableParts} />
        <group position={[0, CENTRE, 0]}>
          {members().map((part, i) => (
            <mesh
              key={i}
              geometry={part.g}
              material={part.m}
              castShadow
              receiveShadow
              ref={(node) => {
                laid.current[i] = node
              }}
            />
          ))}
        </group>
      </group>
      {TABLES.map(({ x, z }, i) => (
        <group key={i} position={[x, 0, z]}>
          <Parts make={tableParts} />
          {i % 3 !== 1 && <group position={[0, CENTRE, 0]}>{frame().map(({ g, m }, k) => <mesh key={k} geometry={g} material={m} castShadow receiveShadow />)}</group>}
        </group>
      ))}
      {/* Crane runways over both table rows, hung from four girders across the hall */}
      <Parts
        make={() => [
          ...[TABLE.z, EAST_ROW].map((z) => box((-17.4 + 3.6) / 2, 4.62, z, 21, 0.24, 0.16, M.safety)),
          ...[40, 47, 54, 61].flatMap((y) => {
            const x = y - slotY(0)
            return [
              box(x, 5.1, (8.7 - 6.9) / 2, 0.2, 0.3, 15.6, M.frame),
              ...[TABLE.z, EAST_ROW].map((z) => box(x, 4.84, z, 0.1, 0.28, 0.1, M.frame)),
              ...[8.6, -6.8].map((z) => box(x, 0, z, 0.2, 5.1, 0.2, M.frame)),
            ]
          }),
        ]}
      />
      <group ref={bridge}>
        <Parts make={() => [box(0, 4.36, (TABLE.z + EAST_ROW) / 2, 0.26, 0.24, TABLE.z - EAST_ROW + 0.5, M.robot), ...[TABLE.z, EAST_ROW].map((z) => box(0, 4.52, z, 0.7, 0.14, 0.28, M.black))]} />
        <group ref={trolley}>
          <Parts make={() => [box(0, 3.96, 0, 0.5, 0.4, 0.6, M.black), cyl(0, 4.16, 0.42, 0.11, 0.4, M.dark, 'z')]} />
          <group ref={mast}><Parts make={() => [box(0, 0, 0, 0.13, 1, 0.13, M.steel, { r: 0 })]} /></group>
          <group ref={beam}>
            <Parts
              make={() => [
                box(0, 0.12, 0, 2.7, 0.09, 0.12, M.orange),
                ...[-1.3, 1.3].flatMap((x) => [box(x, 0.12, 0, 0.09, 0.08, 2.7, M.orange), ...[-1.36, 1.36].flatMap((z) => [box(x, -0.05, z, 0.07, 0.2, 0.05, M.black), box(x, -0.06, z * 0.985, 0.12, 0.03, 0.09, M.rubber)])]),
              ]}
            />
          </group>
        </group>
      </group>
      <Crew at={PREP_CREW} />
    </>
  )
}

/* ---------- robotic fastening ---------- */

const fasteningParts = (): Part[] => [
  ...[-1.5, -0.5, 0.5, 1.5].flatMap((x) => [-1.62, 1.62].map((z) => box(x, ROLL_TOP - 0.02, z, 0.22, 0.1, 0.12, M.safety))),
  ...[-1, 1].flatMap((s) => [
    box(s * 1.25, 0, s * 2.8, 0.44, 0.75, 0.44, M.grey),
    cyl(s * 1.25, 0.86, s * 2.8, 0.19, 0.2, M.steel, 'y', 0.22, 24),
    hose([[s * 1.25, 0.98, s * 2.8], [s * 1, 1.5, s * 2.85], [s * 0.45, 1.3, s * 2.76], [s * 0.3, 0.6, s * 2.68]], 0.018, M.rubber),
  ]),
]

function Fastening({ slot }: { slot: number }) {
  const sparks = useRef<Array<THREE.Mesh | null>>([])
  const last = STUDS - 1
  const drive = (side: 1 | -1) => (pose: Pose) => {
    const w = fastened(slot)
    const place = Math.min(STUDS - 0.001, w * STUDS)
    const k = Math.floor(place)
    const f = place - k
    // One robot works left to right, the other right to left.
    const order = (n: number) => studX(side === 1 ? Math.min(last, n) : last - Math.min(last, n))
    const x = order(k) + (order(k + 1) - order(k)) * span(f, 0.62, 1)
    const down = w >= 1 ? 0 : span(f, 0.02, 0.2) - span(f, 0.5, 0.66)
    const away = span(w, 0.985, 1) * (1 - span(line.u, 0.99, 1))
    aim(pose, x * (1 - away), CENTRE + WALL.depth / 2 + 0.012 + (1 - down) * 0.14 + away * 0.7, -side * (0.985 + away * 0.45))
    pose.pitch = 0
    const spark = sparks.current[side === 1 ? 0 : 1]
    if (spark) {
      spark.visible = down > 0.95 && !sim.paused
      spark.position.set(x, CENTRE + WALL.depth / 2 + 0.02, side * 1.375)
      spark.scale.setScalar(0.012 + Math.random() * 0.016)
    }
  }
  return (
    <>
      <RollerBed {...BED} length={slot === SLOT.fastenA ? 3.5 : 4.4} y={ROLL_TOP} />
      <RobotArm at={[0, 2.36]} tool="driver" drive={drive(1)} />
      <RobotArm at={[0, -2.36]} tool="driver" drive={drive(-1)} />
      {[0, 1].map((i) => (
        <mesh
          key={i}
          material={M.spark}
          geometry={SPARK}
          visible={false}
          ref={(node) => {
            sparks.current[i] = node
          }}
        />
      ))}
      <Parts make={fasteningParts} />
    </>
  )
}
const SPARK = new THREE.SphereGeometry(1, 8, 6)

/* ---------- flipping ring ---------- */

const hoop = (x: number): Part => {
  const shape = new THREE.Shape().absarc(0, 0, 2.16, 0, Math.PI * 2, false)
  shape.holes.push(new THREE.Path().absarc(0, 0, 1.97, 0, Math.PI * 2, true))
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1, curveSegments: 56 })
  return { g: g.translate(0, 0, -0.08).rotateY(Math.PI / 2).translate(x, 0, 0), m: M.robot }
}
export const PIT = { length: 3.8, width: 4.7, depth: 1.4 }
const ringParts = (): Part[] => [
  hoop(-1.15),
  hoop(1.15),
  ...range(8).map((i) => {
    const a = (i + 0.5) * (Math.PI / 4)
    return cyl(0, Math.sin(a) * 2.065, Math.cos(a) * 2.065, 0.05, 2.3, M.dark, 'x', 0.05, 12)
  }),
  ...[-1.15, 1.15].flatMap((x) => [
    ...[-1, 1].flatMap((s) => [box(x, -0.5, s * 1.8, 0.12, 1, 0.42, M.frame), box(x, -0.09, s * 1.62, 0.2, 0.18, 0.1, M.steel)]),
    ...range(24).map((i) => {
      const a = (i * Math.PI) / 12
      return cyl(x + Math.sign(x) * 0.1, Math.sin(a) * 2.065, Math.cos(a) * 2.065, 0.02, 0.03, M.cast, 'x', 0.02, 6)
    }),
  ]),
]
const pitParts = (): Part[] => [
  box(0, -PIT.depth - 0.1, 0, PIT.length, 0.1, PIT.width, M.pit, { r: 0 }),
  ...[-1, 1].flatMap((s) => [
    box(0, -PIT.depth, s * (PIT.width / 2 + 0.05), PIT.length + 0.2, PIT.depth - 0.012, 0.1, M.pit, { r: 0 }),
    box(s * (PIT.length / 2 + 0.05), -PIT.depth, 0, 0.1, PIT.depth - 0.012, PIT.width, M.pit, { r: 0 }),
    box(0, -0.012, s * (PIT.width / 2 + 0.08), PIT.length, 0.024, 0.16, M.hazard, { r: 0 }),
  ]),
  ...[-1.15, 1.15].flatMap((x) => [-1, 1].flatMap((s) => [box(x, -PIT.depth, s * 1.25, 0.4, 0.34, 0.36, M.frame), cyl(x, -0.88, s * 1.2, 0.17, 0.2, M.steel, 'x')])),
  box(0, -PIT.depth, 1.25, 0.6, 0.3, 0.4, M.dark),
  cyl(0.1, -0.98, 1.25, 0.14, 0.5, M.dark, 'x'),
  cyl(0, -0.88, 1.2, 0.04, 2.3, M.steel, 'x'),
]

function Flipper({ slot }: { slot: number }) {
  const ring = useRef<THREE.Group>(null)
  const top = useRef<THREE.Group>(null)
  const bottom = useRef<THREE.Group>(null)
  useFrame(() => {
    const w = work(slot)
    const shut = span(w, 0, 0.12) * (1 - span(w, 0.88, 1))
    if (ring.current) ring.current.rotation.x = Math.PI * span(w, 0.15, 0.85)
    // Whichever bed is above opens to let the wall in and out.
    if (top.current) top.current.position.y = w < 0.5 ? (1 - shut) * 0.32 : 0
    if (bottom.current) bottom.current.position.y = w >= 0.5 ? -(1 - shut) * 0.32 : 0
  })
  return (
    <>
      <group ref={ring} position={[0, CENTRE, 0]}>
        <Parts make={ringParts} />
        <group ref={top}><group rotation={[Math.PI, 0, 0]}><RollerBed length={3.7} width={3} y={ROLL_TOP - CENTRE} legs={false} /></group></group>
        <group ref={bottom}><RollerBed length={3.7} width={3} y={ROLL_TOP - CENTRE} legs={false} /></group>
      </group>
      <Parts make={pitParts} />
    </>
  )
}

/* ---------- board placement ---------- */

const STACK = { x: 1.12, z: 5.45, top: 0.72 }
const BOARD_ROBOT_Z = 2.7
const boardSwing = (): Key[][] => {
  const down = CENTRE + WALL.depth / 2 + WALL.board
  const reachStack = Math.hypot(STACK.x, STACK.z - BOARD_ROBOT_Z)
  // Swings round whichever side keeps the arm clear of the stacks.
  const stack = (k: number) => (k === 0 ? Math.atan2(BOARD_ROBOT_Z - STACK.z, -STACK.x) + Math.PI * 2 : Math.atan2(BOARD_ROBOT_Z - STACK.z, STACK.x))
  return range(3).map((k) => {
    const yaw = Math.atan2(BOARD_ROBOT_Z, boardX(k))
    const reach = Math.hypot(BOARD_ROBOT_Z, boardX(k))
    return [
      [0, stack(k), reachStack, 1.7],
      [0.14, stack(k), reachStack, STACK.top + WALL.board],
      [0.22, stack(k), reachStack, STACK.top + WALL.board],
      [0.36, stack(k), reachStack, 1.9],
      [0.68, yaw, reach, 1.75],
      [0.8, yaw, reach, down],
      [0.86, yaw, reach, down],
      [0.9, yaw, reach, 1.6],
      [1, stack(k === 2 ? 0 : k + 1), reachStack, 1.7],
    ]
  })
}
const SWING = boardSwing()
const stackParts = (): Part[] =>
  [-1, 1].flatMap((s) => [
    ...[-0.45, 0, 0.45].map((x) => box(s * STACK.x + x, 0, STACK.z, 0.1, 0.1, 2.8, M.wood)),
    ...range(24).map((i) => box(s * STACK.x + ((i * 7) % 5) * 0.003, 0.11 + i * 0.0254, STACK.z + ((i * 11) % 7) * 0.003, 1.196, 0.023, 2.8, M.board, { r: 0 })),
    ...[-0.66, 0.66].map((x) => box(s * STACK.x + x, 0, STACK.z + 1.44, 0.05, 1, 0.05, M.safety)),
  ])

function Boarding() {
  const at = () => {
    const v = Math.min(2.9999, work(SLOT.board) * 3)
    return { k: Math.floor(v), f: v - Math.floor(v) }
  }
  return (
    <>
      <RollerBed {...BED} length={4.4} y={ROLL_TOP} />
      <RobotArm
        at={[0, BOARD_ROBOT_Z]}
        scale={1.35}
        tool="boards"
        drive={(pose) => {
          const { k, f } = at()
          along(SWING[k], f, pose)
        }}
        holding={() => {
          const { f } = at()
          return f > 0.17 && f < 0.84
        }}
        held={<mesh geometry={looseBoard().g} material={M.board} castShadow receiveShadow />}
      />
      <Parts make={stackParts} />
    </>
  )
}

/* ---------- screw and cut ---------- */

/** One robot on the east side drives every board screw, then runs round the window opening. */
const FINISH_ROBOT = { z: -2.6, scale: 1.5 }
const FACE_UP = CENTRE + WALL.depth / 2 + WALL.board

function Finishing() {
  const chips = useRef<THREE.Mesh>(null)
  const drive = (pose: Pose) => {
    const w = work(SLOT.finish)
    const place = Math.min(BOARD_SCREWS.length - 1.001, clamp01(w / SCREWS_UNTIL) * (BOARD_SCREWS.length - 1))
    const n = Math.floor(place)
    const f = span(place - n, 0.45, 1)
    const [a, b] = [BOARD_SCREWS[n].p, BOARD_SCREWS[n + 1].p]
    const [sx, sz] = sawAt(clamp01((w - CUT_FROM) / (CUT_TO - CUT_FROM)))
    const toSaw = span(w, SCREWS_UNTIL, CUT_FROM - 0.02)
    const lowered = span(w, CUT_FROM - 0.02, CUT_FROM) * (1 - span(w, CUT_TO, CUT_TO + 0.02))
    const mix = (from: number, to: number, v: number) => from + (to - from) * v
    // Stands clear while walls move, then starts at the first screw.
    const home = 1 - span(w, 0, 0.02) + span(w, CUT_TO + 0.02, 1)
    const x = mix(mix(mix(a[0], b[0], f), sx, toSaw), 0, home)
    // The wall lies face down here, so its z runs the other way.
    const z = mix(mix(-mix(a[2], b[2], f), -sz, toSaw), -1.2, home)
    const lift = 0.07 * Math.sin(Math.PI * f) * (1 - toSaw) + 0.3 * Math.sin(Math.PI * toSaw) + 0.16 * toSaw * (1 - lowered) - 0.02 * lowered
    aim(pose, x, mix(FACE_UP + lift, 2, home), z - FINISH_ROBOT.z)
    pose.pitch = 0
    if (!chips.current) return
    chips.current.visible = lowered > 0.95 && !sim.paused
    chips.current.position.set(sx, FACE_UP + 0.01, -sz)
    chips.current.scale.setScalar(0.015 + Math.random() * 0.02)
  }
  return (
    <>
      <RollerBed {...BED} length={4.4} y={ROLL_TOP} />
      {/* Tray under the bed for dust and offcuts */}
      <Parts make={() => [box(0, 0.24, 0, 2.8, 0.06, 2.1, M.dark), ...[-1.4, 1.4].map((x) => box(x, 0.24, 0, 0.05, 0.4, 2.1, M.dark)), ...[-1.05, 1.05].map((z) => box(0, 0.24, z, 2.8, 0.4, 0.05, M.dark))]} />
      <RobotArm at={[0, FINISH_ROBOT.z]} scale={FINISH_ROBOT.scale} tool="cutter" drive={drive} />
      <mesh ref={chips} geometry={SPARK} material={M.spark} visible={false} />
    </>
  )
}

/* ---------- upright tables, insulation and racking ---------- */

/** Raised walkway beside each upright table, with steps on the aisle side. */
const platformParts = (): Part[] => {
  const height = 0.85
  return [
    box(0, height - 0.09, 0, 2.5, 0.09, 0.95, M.safety),
    box(0, height - 0.005, 0, 2.4, 0.01, 0.86, M.dark, { r: 0 }),
    ...[-1.18, 1.18].flatMap((x) => [-0.4, 0.4].map((z) => box(x, 0, z, 0.08, height - 0.09, 0.08, M.dark))),
    ...range(4).map((i) => box(0, 0.17 * (i + 1) - 0.04, 1.16 - i * 0.19, 0.86, 0.04, 0.24, M.dark)),
    ...[-0.46, 0.46].map((x) => box(x, 0.3, 0.86, 0.04, 0.14, 0.95, M.dark, { rx: 0.73 })),
    ...[-1.2, -0.5, 0.5, 1.2].map((x) => cyl(x, height + 0.5, 0.45, 0.018, 1, M.safety, 'y', 0.018, 8)),
    ...[-0.85, 0.85].flatMap((x) => [0.55, 1].map((y) => cyl(x, height + y, 0.45, 0.018, 0.7, M.safety, 'x', 0.018, 8))),
  ]
}
const tiltBase = (): Part[] => [
  ...[-1.3, HINGE].map((z) => box(0, 0, z, 3.6, 0.12, 0.16, M.frame)),
  ...[-1.65, 1.65].flatMap((x) => [box(x, 0, 0.06, 0.16, 0.12, 2.8, M.frame), box(x, 0.12, HINGE, 0.14, 0.78, 0.16, M.frame), box(x, 0.12, -1.3, 0.1, 0.78, 0.1, M.frame)]),
]
const tiltStops = (): Part[] => [...[-1.4, 0, 1.4].map((x) => box(x, -0.1, 1.47, 0.3, 0.12, 0.05, M.safety)), ...[-1.2, 1.2].map((x) => box(x, -0.3, 0.1, 0.12, 0.1, 2.6, M.frame))]

function Tilting({ slot }: { slot: number }) {
  const table = useRef<THREE.Group>(null)
  useFrame(() => {
    if (!table.current) return
    const tilt = tiltAt(slot, line.u)
    table.current.rotation.x = tilt
    table.current.position.y = tiltedY(tilt)
    table.current.position.z = tiltedZ(tilt)
  })
  return (
    <>
      <group ref={table}>
        <RollerBed length={3.6} width={2.7} y={-0.064} legs={false} />
        <Parts make={tiltStops} />
      </group>
      <Parts make={tiltBase} />
      <group position={[0, 0, 2.5]}><Parts make={platformParts} /></group>
    </>
  )
}
const SERVICES_CREW: Stand[] = range(4).flatMap((i): Stand[] => {
  const x = slotAlong(SLOT.services + i)
  return [-0.6, 0.62].map((side) => ({ p: [x + side, 0.85, 2.34], turn: Math.PI, reach: true }))
})

const woolStacks = (): Part[] =>
  [-1.3, 1.3].flatMap((x) => [
    ...[-0.4, 0.4].map((a) => box(x + a, 0, 3.4, 0.12, 0.12, 1.3, M.wood)),
    ...range(7).map((i) => box(x + (i % 2) * 0.02, 0.12 + i * 0.125, 3.4, 1.15, 0.12, 1.2, M.wool, { r: 0.02 })),
  ])
const WOOL_CREW: Stand[] = [
  { p: [-0.2, 0, 1.95], turn: Math.PI, reach: true },
  { p: [0.2, 0, -1.95], reach: true },
].map((row) => ({ ...row, p: [row.p[0] + slotAlong(SLOT.insulate), 0, row.p[2]] }))

/** Rack frame facing the robot: `r` is how far away it stands. */
const rackFrame = (): Part[] => [
  ...[-1.5, 1.5].flatMap((x) => [box(x, 0, 3.3, 0.14, 0.14, 2.2, M.orange), box(x, 0.1, 4.02, 0.1, 2.7, 0.1, M.orange, { rx: 0.1 }), box(x, 0.1, 4.45, 0.09, 2.6, 0.09, M.orange, { rx: -0.2 })]),
  box(0, 0.14, 3.15, 3.5, 0.12, 1.6, M.wood),
  box(0, 2.55, 4.12, 3.2, 0.1, 0.1, M.orange),
]

function Racking() {
  return (
    <>
      <RollerBed {...BED} length={4} y={ROLL_TOP} />
      <RobotArm at={[0, RACK_ROBOT.z]} scale={RACK_ROBOT.scale} tool="walls" drive={(pose) => rackPose(line.u, pose)} />
      <group position={[0, 0, RACK_ROBOT.z]}>
        <Parts make={rackFrame} />
        <group rotation={[0, Math.PI / 2, 0]}><Parts make={rackFrame} /></group>
      </group>
      <RackedWalls />
    </>
  )
}

/* ---------- the line ---------- */

const BEAM = mergeParts([cyl(0, 0.9, 0, 0.022, 1.8, M.steel, 'y', 0.022, 8), cyl(0, 1.94, 0, 0.045, 0.2, M.black, 'y', 0.045, 12)])
const BEACONS: Spot[] = range(SLOTS - 1).slice(1).map((i) => ({ p: [slotAlong(i) + gap(i) / 2, 0, -2.1] }))
const LIGHT = new THREE.CylinderGeometry(0.047, 0.047, 0.09, 12)
const lamp = (slow: boolean): Spot[] => range(SLOTS - 1).slice(1).filter((i) => (i === SLOT.finish) === slow).map((i) => ({ p: [slotAlong(i) + gap(i) / 2, slow ? 1.98 : 1.89, -2.1], s: [1.04, 1, 1.04] }))
const [GREEN, AMBER] = [lamp(false), lamp(true)]

export function PanelLine() {
  return (
    <group position={world(LINE_X, slotY(0))} rotation={[0, -Math.PI / 2, 0]}>
      <Prep />
      {[SLOT.fastenA, SLOT.fastenB].map((slot) => <group key={slot} position={[slotAlong(slot), 0, 0]}><Fastening slot={slot} /></group>)}
      {[SLOT.flipA, SLOT.flipB].map((slot) => <group key={slot} position={[slotAlong(slot), 0, 0]}><Flipper slot={slot} /></group>)}
      <group position={[slotAlong(SLOT.board), 0, 0]}><Boarding /></group>
      <group position={[slotAlong(SLOT.finish), 0, 0]}><Finishing /></group>
      {range(4).map((i) => <group key={i} position={[slotAlong(SLOT.services + i), 0, 0]}><Tilting slot={SLOT.services + i} /></group>)}
      <group position={[slotAlong(SLOT.insulate), 0, 0]}><RollerBed {...BED} length={4.3} y={ROLL_TOP} /><Parts make={woolStacks} /></group>
      <group position={[slotAlong(SLOT.rack), 0, 0]}><Racking /></group>
      {range(SLOTS).map((slot) => <Wall key={slot} slot={slot} />)}
      <Crew at={[...SERVICES_CREW, ...WOOL_CREW]} />
      {BEAM.map(({ g, m }, i) => <Copies key={i} g={g} m={m} spots={BEACONS} shadow={false} />)}
      <Copies g={LIGHT} m={M.green} spots={GREEN} shadow={false} />
      <Copies g={LIGHT} m={M.amber} spots={AMBER} shadow={false} />
    </group>
  )
}
