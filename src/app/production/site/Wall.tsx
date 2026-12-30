import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { fastened, gap, line, moving, RACK_SIZE, SCREWS_UNTIL, SLOT, slotAlong, span, work } from './clock'
import { box, Copies, cyl, hose, mergeParts, plate, range, type Part, type Spot } from './kit'
import { M } from './materials'
import { along, type Key, type Pose } from './RobotArm'

/** The wall lies flat: x along the line, z up the wall (+z is its foot), +y is side A, the open face. */
export const WALL = { length: 3.6, height: 2.8, depth: 0.092, board: 0.014 }
/** Height of the frame's middle while it travels flat. */
export const CENTRE = 1
export const ROLL_TOP = CENTRE - WALL.depth / 2 - 0.016
/** The assembly table the manipulator takes frames from, beside the start of the line. */
export const TABLE = { x: -2.8, z: 4.9 }
const DEG = Math.PI / 180
const UPRIGHT = 80 * DEG
export const WINDOW = { x0: 0.22, x1: 1.36, z0: -0.7, z1: 0.5 }

/* ---------- where a wall is at any moment ---------- */

export const RACK_ROBOT = { z: 3.2, scale: 1.35 }
const PICK = CENTRE + WALL.depth / 2
const HOLD = { height: 1.72, pitch: 84 * DEG }
/** Two rack positions: west of the robot, and south of it. */
const ZONES = [-90 * DEG, 0]
const rackReach = (n: number) => 3.62 - n * 0.15
export const rackZone = () => Math.floor(line.count / RACK_SIZE) % 2

/** Racking robot: lifts the frame flat above the racks, turns, then stands it upright in its place. */
export function rackPose(u: number, pose: Pose) {
  const goal = ZONES[rackZone()]
  const r = rackReach(line.count % RACK_SIZE)
  if (u > 0.55) {
    along([[0.55, goal, r - 0.7, HOLD.height + 0.1, HOLD.pitch], [0.78, 90 * DEG, 2.7, 1.8, 0], [1, 90 * DEG, 2.7, 1.8, 0]], u, pose)
    return
  }
  const keys: Key[] = [
    [0, 90 * DEG, 2.7, 1.8, 0],
    [0.12, 90 * DEG, RACK_ROBOT.z, PICK, 0],
    [0.2, 90 * DEG, RACK_ROBOT.z, PICK, 0],
    [0.34, 90 * DEG, 2.55, 3, 0],
    [0.6, goal, 2.1, 3.15, 0],
    [0.73, goal, 2.05, 2.55, 60 * DEG],
    [0.82, goal, r - 0.12, 1.9, HOLD.pitch],
    [0.88, goal, r, HOLD.height, HOLD.pitch],
    [0.93, goal, r, HOLD.height, HOLD.pitch],
    [1, goal, r - 0.7, HOLD.height + 0.1, HOLD.pitch],
  ]
  along(keys, work(SLOT.rack, u), pose)
}

const X = new THREE.Vector3()
const Y = new THREE.Vector3()
const Z = new THREE.Vector3()
const H = new THREE.Vector3()
const BASIS = new THREE.Matrix4()
const held: Pose = { yaw: 0, reach: 0, height: 0, pitch: 0 }

/** Places a wall against the racking robot's gripper, relative to the rack station. */
function onGripper(pose: Pose, target: THREE.Object3D) {
  H.set(Math.cos(pose.yaw), 0, -Math.sin(pose.yaw))
  X.set(-H.z, 0, H.x)
  Y.copy(H).multiplyScalar(-Math.sin(pose.pitch)).setY(Math.cos(pose.pitch))
  Z.crossVectors(X, Y)
  target.quaternion.setFromRotationMatrix(BASIS.makeBasis(X, Y, Z))
  target.position.set(0, pose.height, RACK_ROBOT.z).addScaledVector(H, pose.reach).addScaledVector(Y, -WALL.depth / 2)
}
function placed(zone: number, n: number, pose: Pose) {
  pose.yaw = ZONES[zone]
  pose.reach = rackReach(n)
  pose.height = HOLD.height
  pose.pitch = HOLD.pitch
}

export const tiltAt = (slot: number, u: number) => {
  const w = work(slot, u)
  return UPRIGHT * (span(w, 0, 0.12) - span(w, 0.88, 1))
}
/** The tables hinge along the wall's foot, on the crew side. */
export const HINGE = 1.42
export const tiltedY = (tilt: number) => CENTRE + HINGE * Math.sin(tilt)
export const tiltedZ = (tilt: number) => HINGE * (1 - Math.cos(tilt))
export const isServices = (slot: number) => slot >= SLOT.services && slot < SLOT.insulate

export function wallAt(slot: number, u: number, target: THREE.Object3D) {
  const w = work(slot, u)
  target.rotation.set(0, 0, 0)
  target.position.set(slotAlong(slot) + (slot === SLOT.load ? span(u, 0.8, 0.95) : moving(u)) * gap(slot), CENTRE, 0)
  if (slot === SLOT.load) {
    // Carried by the overhead crane, which waits north of the line until the first bed is clear.
    const across = 1 - span(w, 0.4, 0.62)
    target.position.x += TABLE.x * across
    target.position.z = TABLE.z * across
    target.position.y = CENTRE + 1.35 * (span(w, 0.3, 0.4) - span(u, 0.94, 1))
  } else if (slot === SLOT.flipA) target.rotation.x = Math.PI * span(w, 0.15, 0.85)
  else if (slot > SLOT.flipA && slot < SLOT.flipB) target.rotation.x = Math.PI
  else if (slot === SLOT.flipB) target.rotation.x = Math.PI * (1 + span(w, 0.15, 0.85))
  else if (isServices(slot)) {
    const tilt = tiltAt(slot, u)
    target.rotation.x = tilt
    target.position.y = tiltedY(tilt)
    target.position.z = tiltedZ(tilt)
  } else if (slot === SLOT.rack && w > 0.16) {
    if (w > 0.9) placed(rackZone(), line.count % RACK_SIZE, held)
    else rackPose(u, held)
    onGripper(held, target)
    target.position.x += slotAlong(slot)
  }
}

/* ---------- what a wall is made of ---------- */

const cached = <T,>(make: () => T) => {
  let value: T | undefined
  return () => (value ??= make())
}

const HALF = WALL.depth / 2
const section = (flange: number, lip: number) => {
  const t = 0.003
  const s = new THREE.Shape()
  const points: Array<[number, number]> = [
    [0, -HALF], [flange, -HALF], [flange, -HALF + lip], [flange - t, -HALF + lip], [flange - t, -HALF + t], [t, -HALF + t],
    [t, HALF - t], [flange - t, HALF - t], [flange - t, HALF - lip], [flange, HALF - lip], [flange, HALF], [0, HALF],
  ]
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)))
  return s
}
const STUD = section(0.043, 0.012)
const TRACK = section(0.05, 0.004)
const stud = (x: number, z0: number, z1: number): Part => {
  const part = plate(STUD, z1 - z0, M.galv, 0)
  part.g.translate(x - 0.02, 0, (z0 + z1) / 2)
  return part
}
const track = (z: number, x0: number, x1: number, out: 1 | -1): Part => {
  const part = plate(TRACK, x1 - x0, M.galv, 0)
  part.g.rotateY((out * Math.PI) / 2).translate((x0 + x1) / 2, 0, z)
  return part
}

export const STUDS = 10
const BAY = 3.56 / (STUDS - 1)
export const studX = (i: number) => -1.78 + i * BAY
const HEAD = WALL.height / 2
const SIDE = WALL.length / 2

/** In the order the crew sets them out: tracks, full studs, then the window framing. */
export const members = cached<Part[]>(() => [
  track(HEAD, -SIDE, SIDE, 1),
  track(-HEAD, -SIDE, SIDE, -1),
  ...range(STUDS).filter((i) => i !== 6 && i !== 7).map((i) => stud(studX(i), -HEAD, HEAD)),
  track(WINDOW.z0, studX(5), studX(8), 1),
  track(WINDOW.z1, studX(5), studX(8), -1),
  ...[6, 7].flatMap((i) => [stud(studX(i), -HEAD, WINDOW.z0), stud(studX(i), WINDOW.z1, HEAD)]),
])
export const frame = cached(() => mergeParts(members().map((part) => ({ g: part.g.clone(), m: part.m }))))

const SCREW = new THREE.CylinderGeometry(0.016, 0.018, 0.012, 6)
/** Joints on one face, nearest robot first. `face` is 1 for side A. */
const joints = (face: 1 | -1, z: number, reverse: boolean): Spot[] =>
  range(STUDS).map((k) => ({ p: [studX(reverse ? STUDS - 1 - k : k), face * (HALF + 0.004), z * (HEAD - 0.025)] }))
const JOINTS = { a: [joints(1, 1, false), joints(1, -1, true)], b: [joints(-1, -1, false), joints(-1, 1, true)] }

const inWindow = (x: number, z: number) => x > WINDOW.x0 + 0.03 && x < WINDOW.x1 - 0.03 && z > WINDOW.z0 + 0.03 && z < WINDOW.z1 - 0.03
/** Up one stud and down the next, the way the robot drives them. */
export const BOARD_SCREWS: Spot[] = range(STUDS).flatMap((i) =>
  range(10)
    .map((k) => ({ x: studX(i), z: (i % 2 ? 1 : -1) * (1.35 - k * 0.3) }))
    .filter(({ x, z }) => !inWindow(x, z))
    .map(({ x, z }): Spot => ({ p: [x, -HALF - WALL.board - 0.002, z], s: [0.7, 0.6, 0.7] })),
)

const slab = (x0: number, x1: number, z0: number, z1: number): Part =>
  box((x0 + x1) / 2, -HALF - WALL.board, (z0 + z1) / 2, x1 - x0, WALL.board, z1 - z0, M.board, { r: 0 })
export const boardX = (k: number) => -1.2 + k * 1.2
const EDGE = 0.002
const wholeBoards = cached(() => range(3).map((k) => mergeParts([slab(boardX(k) - 0.6 + EDGE, boardX(k) + 0.6 - EDGE, -HEAD, HEAD)])[0]))
const cutBoards = cached(() => {
  const { x0, x1, z0, z1 } = WINDOW
  return mergeParts([
    slab(-SIDE, -0.6 - EDGE, -HEAD, HEAD),
    slab(-0.6 + EDGE, x0, -HEAD, HEAD),
    slab(x0, 0.6 - EDGE, -HEAD, z0),
    slab(x0, 0.6 - EDGE, z1, HEAD),
    slab(0.6 + EDGE, x1, -HEAD, z0),
    slab(0.6 + EDGE, x1, z1, HEAD),
    slab(x1, SIDE, -HEAD, HEAD),
  ])
})
export const looseBoard = cached(() => box(0, 0, 0, 1.196, WALL.board, WALL.height, M.board, { r: 0 }))

/* The saw runs once round the opening. */
const RUN = [WINDOW.x1 - WINDOW.x0, WINDOW.z1 - WINDOW.z0]
export const CUT_FROM = 0.62
export const CUT_TO = 0.94
/** Saw position in wall coordinates, 0 to 1 round the opening. */
export function sawAt(v: number): [x: number, z: number] {
  let d = v * 2 * (RUN[0] + RUN[1])
  if (d < RUN[0]) return [WINDOW.x0 + d, WINDOW.z0]
  d -= RUN[0]
  if (d < RUN[1]) return [WINDOW.x1, WINDOW.z0 + d]
  d -= RUN[1]
  if (d < RUN[0]) return [WINDOW.x1 - d, WINDOW.z1]
  d -= RUN[0]
  return [WINDOW.x0, Math.max(WINDOW.z0, WINDOW.z1 - d)]
}
const KERF: Spot[] = range(120).map((i) => {
  const [x, z] = sawAt(i / 120)
  return { p: [x, -HALF - WALL.board - 0.001, z] }
})
const KERF_DOT = new THREE.BoxGeometry(0.045, 0.004, 0.045)

const FACE = 0.036
const conduit = (x: number, z0: number, z1: number) => hose([[x, FACE, z0], [x + 0.03, FACE, (z0 * 2 + z1) / 3], [x - 0.02, FACE, (z0 + z1 * 2) / 3], [x, FACE, z1]], 0.013, M.conduit)
const outlet = (x: number, z: number) => box(x, -0.01, z, 0.09, 0.062, 0.09, M.boxes)
const pipe = (z: number, x0: number, x1: number, r: number, m: THREE.Material) => cyl((x0 + x1) / 2, FACE, z, r, x1 - x0, m, 'x', r, 10)
/** Two groups are fitted at each of the four upright tables. */
const services = cached(() =>
  [
    [outlet(-1.58, 1.08), conduit(-1.58, 1.03, -1.36)],
    [outlet(-0.8, 0.22), conduit(-0.8, 0.17, -1.36)],
    [pipe(1.22, -1.76, 0.1, 0.034, M.waste), cyl(-0.4, FACE, 1.1, 0.034, 0.24, M.waste, 'z', 0.034, 12)],
    [pipe(0.86, -1.76, 0.16, 0.014, M.cold), cyl(-0.6, FACE, 0.72, 0.014, 0.28, M.cold, 'z', 0.014, 10), cyl(0.06, FACE, 0.72, 0.014, 0.28, M.cold, 'z', 0.014, 10)],
    [pipe(0.75, -1.76, 0.16, 0.014, M.hot), cyl(-0.45, FACE, 0.66, 0.014, 0.18, M.hot, 'z', 0.014, 10)],
    [outlet(1.58, 1.08), conduit(1.58, 1.03, 0.27)],
    [outlet(1.58, 0.22), conduit(1.58, 0.17, -1.36)],
    [conduit(-0.02, -0.4, -1.36), outlet(-0.02, -0.35)],
  ].map(mergeParts),
)

const BATT = new THREE.BoxGeometry(1, 1, 1)
const BATTS = range(STUDS - 1).flatMap((i) => {
  const x = (studX(i) + studX(i + 1)) / 2
  const one = (z0: number, z1: number) => ({ bay: i, spot: { p: [x, -0.008, (z0 + z1) / 2], s: [BAY - 0.05, 0.074, z1 - z0 - 0.02] } as Spot })
  return i >= 5 && i <= 7 ? [one(-HEAD, WINDOW.z0), one(WINDOW.z1, HEAD)] : [one(-HEAD, HEAD)]
})

const Mesh = ({ part }: { part: Part }) => <mesh geometry={part.g} material={part.m} castShadow receiveShadow />

/* ---------- one wall per slot ---------- */

export function Wall({ slot }: { slot: number }) {
  const root = useRef<THREE.Group>(null)
  const boards = useRef<Array<THREE.Mesh | null>>([])
  const cut = useRef<THREE.Group>(null)
  const near = useRef<THREE.InstancedMesh>(null)
  const far = useRef<THREE.InstancedMesh>(null)
  const pattern = useRef<THREE.InstancedMesh>(null)
  const kerf = useRef<THREE.InstancedMesh>(null)
  const batts = useRef<THREE.InstancedMesh>(null)
  const fitted = useRef<Array<THREE.Group | null>>([])
  const spots = useMemo(() => BATTS.map((row) => row.spot), [])

  useFrame(() => {
    if (!root.current) return
    const w = work(slot)
    wallAt(slot, line.u, root.current)
    if (slot === SLOT.fastenA || slot === SLOT.fastenB) for (const mesh of [near.current, far.current]) if (mesh) mesh.count = Math.min(STUDS, Math.floor(fastened(slot) * STUDS + 0.3))
    if (slot === SLOT.board) boards.current.forEach((board, k) => board && (board.visible = w > (k + 0.84) / 3))
    if (slot === SLOT.finish) {
      if (pattern.current) pattern.current.count = Math.floor(Math.min(1, w / SCREWS_UNTIL) * BOARD_SCREWS.length)
      const sawn = Math.min(1, Math.max(0, (w - CUT_FROM) / (CUT_TO - CUT_FROM)))
      if (kerf.current) {
        kerf.current.count = Math.floor(sawn * KERF.length)
        kerf.current.visible = sawn < 1
      }
      boards.current.forEach((board) => board && (board.visible = sawn < 1))
      if (cut.current) cut.current.visible = sawn >= 1
    }
    if (isServices(slot)) fitted.current.forEach((group, k) => group && (group.visible = k < (slot - SLOT.services) * 2 + (w > 0.35 ? 1 : 0) + (w > 0.68 ? 1 : 0)))
    if (slot === SLOT.insulate && batts.current) {
      const bays = Math.floor(w * (STUDS - 1) + 0.15)
      batts.current.count = BATTS.filter((row) => row.bay < bays).length
    }
  })

  return (
    <group ref={root}>
      {frame().map((part, i) => <Mesh key={i} part={part} />)}
      {slot >= SLOT.fastenA && JOINTS.a.map((list, i) => <Copies key={i} g={SCREW} m={M.cast} spots={list} shadow={false} meshRef={slot === SLOT.fastenA ? [near, far][i] : undefined} />)}
      {(slot === SLOT.fastenB || slot === SLOT.board) && JOINTS.b.map((list, i) => <Copies key={i} g={SCREW} m={M.cast} spots={list} shadow={false} meshRef={slot === SLOT.fastenB ? [near, far][i] : undefined} />)}
      {(slot === SLOT.board || slot === SLOT.finish) &&
        wholeBoards().map((part, k) => (
          <mesh
            key={k}
            geometry={part.g}
            material={part.m}
            castShadow
            receiveShadow
            ref={(node) => {
              boards.current[k] = node
            }}
          />
        ))}
      {slot >= SLOT.finish && <group ref={cut}>{cutBoards().map((part, i) => <Mesh key={i} part={part} />)}</group>}
      {(slot === SLOT.finish || slot === SLOT.flipB) && <Copies g={SCREW} m={M.cast} spots={BOARD_SCREWS} shadow={false} meshRef={slot === SLOT.finish ? pattern : undefined} />}
      {slot === SLOT.finish && <Copies g={KERF_DOT} m={M.kerf} spots={KERF} shadow={false} meshRef={kerf} />}
      {slot >= SLOT.services &&
        services().map((parts, k) => (
          <group
            key={k}
            ref={(node) => {
              fitted.current[k] = node
            }}
          >
            {parts.map((part, i) => <Mesh key={i} part={part} />)}
          </group>
        ))}
      {slot >= SLOT.insulate && <Copies g={BATT} m={M.wool} spots={spots} meshRef={slot === SLOT.insulate ? batts : undefined} />}
    </group>
  )
}

const finished = cached(() =>
  mergeParts([
    ...[...frame(), ...cutBoards(), ...services().flat()].map((part) => ({ g: part.g.clone(), m: part.m })),
    ...BATTS.map(({ spot: { p, s } }) => box(p[0], p[1] - s![1] / 2, p[2], s![0], s![1], s![2], M.wool, { r: 0 })),
  ]),
)

/** Walls standing on both racks. One fills while the other waits for its truck. Placed at the rack station. */
export function RackedWalls() {
  const meshes = useRef<Array<THREE.InstancedMesh | null>>([])
  const shown = useRef(-1)
  const spot = useMemo(() => new THREE.Object3D(), [])
  useFrame(() => {
    if (shown.current === line.count) return
    shown.current = line.count
    const filling = rackZone()
    const list = [...range(line.count % RACK_SIZE).map((n) => [filling, n]), ...range(RACK_SIZE).map((n) => [1 - filling, n])]
    list.forEach(([zone, n], i) => {
      placed(zone, n, held)
      onGripper(held, spot)
      spot.updateMatrix()
      for (const mesh of meshes.current) mesh?.setMatrixAt(i, spot.matrix)
    })
    for (const mesh of meshes.current) {
      if (!mesh) continue
      mesh.count = list.length
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  })
  return (
    <>
      {finished().map(({ g, m }, i) => (
        <instancedMesh
          key={i}
          args={[g, m, RACK_SIZE * 2]}
          castShadow
          receiveShadow
          ref={(node) => {
            meshes.current[i] = node
          }}
        />
      ))}
    </>
  )
}
