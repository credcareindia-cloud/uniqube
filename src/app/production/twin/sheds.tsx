import { useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  Box,
  Boxes,
  Console,
  Conveyor,
  CYLINDER,
  Drum,
  ease,
  Fence,
  isMoving,
  MAT,
  poseAt,
  Robot,
  Station,
  useMachineClock,
  Workers,
  type Item,
  type Pose,
} from './parts'

type ShedProps = { onSelect: (machineId: string) => void }

/** Share of each cycle spent working before everything indexes forward. */
const DWELL = 0.72

/* ================= CNC and roll forming ================= */

const LINE_Z = -4.5

function usePunchedStrip() {
  return useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#cfd5dc'
    ctx.fillRect(0, 0, 512, 128)
    ctx.fillStyle = '#4a5260'
    for (let x = 32; x < 512; x += 64) {
      for (const y of [28, 100]) {
        ctx.beginPath()
        ctx.arc(x, y, 7, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    for (const x of [96, 352]) ctx.fillRect(x, 56, 62, 14)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.repeat.set(3, 1)
    return new THREE.MeshStandardMaterial({ map: texture, metalness: 0.5, roughness: 0.4 })
  }, [])
}

function Coil({ at, radius = 0.72, width = 0.55, axis = 'z' }: { at: [number, number, number]; radius?: number; width?: number; axis?: 'x' | 'z' }) {
  return (
    <>
      <Drum p={at} radius={radius} length={width} m={MAT.steel} axis={axis} />
      <Drum p={at} radius={radius * 0.36} length={width + 0.03} m={MAT.black} axis={axis} />
    </>
  )
}

function Decoiler() {
  const reel = useRef<THREE.Group>(null)
  useMachineClock('decoiler', (_, step) => {
    if (reel.current) reel.current.rotation.z += step * 0.7
  })
  return (
    <>
      <Box p={[-20.4, 0, LINE_Z - 0.75]} s={[0.9, 1.75, 0.35]} m={MAT.machine} />
      <Box p={[-20.4, 0, LINE_Z - 0.5]} s={[1.7, 0.15, 1.6]} m={MAT.machine} />
      <group ref={reel} position={[-20.4, 1.45, LINE_Z]}>
        <Coil at={[0, 0, 0]} radius={0.95} width={0.6} />
        {[0, 1, 2].map((i) => (
          <Box key={i} p={[0, -0.05, 0.32]} s={[0.62, 0.1, 0.06]} m={MAT.orange} r={[0, 0, (i * Math.PI) / 3]} />
        ))}
      </group>
      <Box p={[-17.3, 0, LINE_Z]} s={[2, 0.82, 1.2]} m={MAT.machine} />
      <Box p={[-17.3, 1.34, LINE_Z]} s={[2, 0.34, 1.2]} m={MAT.orange} />
      {Array.from({ length: 6 }, (_, i) => (
        <Drum key={i} p={[-18.05 + i * 0.3, i % 2 ? 1.16 : 0.93, LINE_Z]} radius={0.12} length={1} m={MAT.steel} />
      ))}
    </>
  )
}

function PunchPress() {
  const ram = useRef<THREE.Group>(null)
  const strip = usePunchedStrip()
  useMachineClock('punch', (seconds, step) => {
    const beat = (seconds * 1.6) % 1
    if (ram.current) ram.current.position.y = beat < 0.22 ? -0.34 * Math.sin((beat / 0.22) * Math.PI) : 0
    // The strip only feeds while the ram is up.
    if (strip.map && beat > 0.25) strip.map.offset.x -= step * 0.16
  })
  return (
    <>
      {/* Bed, two side plates and a crown, with the ram running between them */}
      <Box p={[-11.5, 0, LINE_Z]} s={[2.3, 0.86, 2.1]} m={MAT.machine} />
      {[-0.86, 0.86].map((side) => (
        <group key={side}>
          <Box p={[-11.5, 0.86, LINE_Z + side]} s={[1.5, 0.42, 0.3]} m={MAT.machine} />
          {[-0.6, 0.6].map((x) => (
            <Drum key={x} p={[-11.5 + x, 1.72, LINE_Z + side]} radius={0.12} length={1.3} m={MAT.steel} axis="y" />
          ))}
        </group>
      ))}
      <Box p={[-11.5, 2.3, LINE_Z]} s={[2.1, 0.75, 2.2]} m={MAT.orange} />
      <Box p={[-11.5, 2.3, LINE_Z + 1.105]} s={[2.1, 0.14, 0.02]} m={MAT.hazard} />
      <Box p={[-11.5, 0.7, LINE_Z + 1.055]} s={[2.3, 0.14, 0.02]} m={MAT.hazard} />
      <Drum p={[-11.5, 3.35, LINE_Z]} radius={0.34} length={0.65} m={MAT.machineLight} axis="y" />
      <Drum p={[-11.5, 3.72, LINE_Z]} radius={0.4} length={0.12} m={MAT.darkSteel} axis="y" />
      {/* Hydraulic power pack behind the press */}
      <Box p={[-11.5, 0, LINE_Z - 1.9]} s={[1.7, 1, 0.9]} m={MAT.machineLight} />
      <Drum p={[-11.8, 1.22, LINE_Z - 1.9]} radius={0.22} length={0.7} m={MAT.blue} axis="x" />
      <Drum p={[-10.9, 1.7, LINE_Z - 1.6]} radius={0.05} length={1.5} m={MAT.black} axis="y" />
      <group ref={ram}>
        <Drum p={[-11.5, 2, LINE_Z]} radius={0.2} length={0.7} m={MAT.steel} axis="y" />
        <Box p={[-11.5, 1.5, LINE_Z]} s={[1.5, 0.24, 1.3]} m={MAT.darkSteel} />
        <Box p={[-11.5, 1.38, LINE_Z]} s={[1, 0.12, 0.62]} m={MAT.steel} />
        {[-0.3, 0, 0.3].map((x) => [-0.2, 0.2].map((z) => (
          <Drum key={`${x}${z}`} p={[-11.5 + x, 1.32, LINE_Z + z]} radius={0.04} length={0.16} m={MAT.steel} axis="y" />
        )))}
      </group>
      <Box p={[-13.7, 0, LINE_Z]} s={[0.5, 0.84, 1]} m={MAT.machine} />
      <Drum p={[-13.7, 1.18, LINE_Z]} radius={0.14} length={0.9} m={MAT.steel} />
      <Drum p={[-13.7, 1.18, LINE_Z - 0.62]} radius={0.2} length={0.4} m={MAT.blue} />
      <Console at={[-13.2, LINE_Z + 1.9]} />
      <mesh material={strip} position={[-13.4, 1.04, LINE_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[12.4, 0.62]} />
      </mesh>
    </>
  )
}

function FormingStands({ from, count, step, z, y }: { from: number; count: number; step: number; z: number; y: number }) {
  const parts = useMemo(() => {
    const posts: Item[] = []
    const rolls: Item[] = []
    for (let i = 0; i < count; i += 1) {
      const x = from + i * step
      posts.push([x, y - 0.35, z - 0.62, 0.22, 1.15, 0.16], [x, y - 0.35, z + 0.62, 0.22, 1.15, 0.16], [x, y + 0.78, z, 0.26, 0.12, 1.42])
      // Laid on their side, so the item's height is the roll length.
      for (const centre of [y + 0.22, y - 0.2]) rolls.push([x, centre - 0.45, z, 0.19, 0.9, 0.19, Math.PI / 2])
    }
    return { posts, rolls }
  }, [count, from, step, y, z])
  return (
    <>
      <Boxes items={parts.posts} m={MAT.darkSteel} />
      <Boxes items={parts.rolls} m={MAT.steel} geometry={CYLINDER} />
    </>
  )
}

function SigmaFormer() {
  return (
    <>
      <Box p={[-3, 0, LINE_Z]} s={[11.4, 0.7, 1.7]} m={MAT.machine} />
      <Box p={[-3, 0.1, LINE_Z + 0.86]} s={[11.4, 0.16, 0.03]} m={MAT.orange} />
      <Console at={[-6.4, LINE_Z + 2]} />
      <FormingStands from={-8.1} count={10} step={1.12} z={LINE_Z} y={1.05} />
      <Box p={[-3, 0.98, LINE_Z]} s={[11.6, 0.09, 0.42]} m={MAT.steel} />
    </>
  )
}

function FlyingShear() {
  const head = useRef<THREE.Group>(null)
  const blade = useRef<THREE.Group>(null)
  useMachineClock('shear', (seconds) => {
    const beat = (seconds / 6) % 1
    // Follows the moving section, cuts mid-travel, then returns.
    if (head.current) head.current.position.x = beat < 0.5 ? ease(beat * 2) * 1.1 : (1 - ease((beat - 0.5) * 2)) * 1.1
    if (blade.current) blade.current.position.y = beat > 0.2 && beat < 0.34 ? -0.5 * Math.sin(((beat - 0.2) / 0.14) * Math.PI) : 0
  })
  return (
    <>
      <Box p={[4.7, 0, LINE_Z]} s={[2.5, 0.55, 1.6]} m={MAT.machine} />
      <group ref={head}>
        <Box p={[4.1, 0.55, LINE_Z - 0.72]} s={[0.55, 2, 0.24]} m={MAT.orange} />
        <Box p={[4.1, 0.55, LINE_Z + 0.72]} s={[0.55, 2, 0.24]} m={MAT.orange} />
        <Box p={[4.1, 2.5, LINE_Z]} s={[0.6, 0.35, 1.7]} m={MAT.orange} />
        <group ref={blade}>
          <Box p={[4.1, 1.65, LINE_Z]} s={[0.12, 0.7, 1]} m={MAT.steel} />
        </group>
      </group>
    </>
  )
}

const MEMBER_LENGTH = 5
const STACK: Item[] = Array.from({ length: 5 }, (_, bay) => bay).flatMap((bay) =>
  Array.from({ length: [8, 8, 6, 3, 1][bay] }, (_, row) => [
    11.4 + (row % 2) * 0.04,
    0.12 + row * 0.13,
    LINE_Z + 3.1 + bay * 0.62,
    MEMBER_LENGTH,
    0.11,
    0.4,
  ] as Item),
)
const STACK_BEARERS: Item[] = [9.4, 11.4, 13.4].map((x) => [x, 0, LINE_Z + 4.3, 0.14, 0.12, 3.2])
const STACK_POSES: Pose[] = [poseAt(-2.2, 1.1, -1.4), poseAt(-2.0, 1.1, -1.4), poseAt(-1.9, 1.35, 1.2), poseAt(-2.2, 0.85, 1.9), poseAt(-1.7, 1.9, 0.3)].map(
  // Keep every angle on the same side of ±180° so the arm never spins the long way round.
  ([angle, reach, height]) => [angle < 0 ? angle + 360 : angle, reach, height] as Pose,
)

function RunOut() {
  const member = useRef<THREE.Mesh>(null)
  const clock = useRef(0)
  const PERIOD = 6
  useMachineClock('stacker', (seconds) => {
    clock.current = (seconds / PERIOD) % 1
    if (!member.current) return
    const travel = Math.min(1, clock.current / 0.8)
    member.current.position.x = 5.6 + travel * 5.8
  })
  return (
    <>
      <Conveyor from={6.2} to={17} z={LINE_Z} width={0.9} height={0.92} />
      <mesh ref={member} material={MAT.steel} position={[8, 1.04, LINE_Z]} castShadow>
        <boxGeometry args={[MEMBER_LENGTH, 0.12, 0.4]} />
      </mesh>
      <Boxes items={STACK_BEARERS} m={MAT.wood} />
      <Boxes items={STACK} m={MAT.steel} />
      <Robot
        at={[16.2, LINE_Z + 2.3]}
        poses={STACK_POSES}
        period={PERIOD}
        // Lifts each member as the next one leaves the shear.
        phase={0.2}
        machine="stacker"
        colour={MAT.white}
        foot={MAT.blue}
        held={<Box p={[0.6, 0, 0]} s={[2.6, 0.12, 0.4]} m={MAT.steel} />}
        holding={(u) => u >= 0.2 && u < 0.57}
      />
    </>
  )
}

function XhhFormer() {
  const z = 3.2
  const reel = useRef<THREE.Group>(null)
  const stud = useRef<THREE.Mesh>(null)
  useMachineClock('xhh', (seconds, step) => {
    if (reel.current) reel.current.rotation.z += step * 1.4
    if (stud.current) stud.current.position.x = -7.2 + ((seconds / 3.4) % 1) * 4.6
  })
  return (
    <>
      <Box p={[-18.8, 0, z - 0.6]} s={[0.6, 1.3, 0.3]} m={MAT.green} />
      <Box p={[-18.8, 0, z - 0.2]} s={[1.3, 0.12, 1.2]} m={MAT.green} />
      <group ref={reel} position={[-18.8, 1.1, z]}>
        <Coil at={[0, 0, 0]} radius={0.65} width={0.3} />
        <Box p={[0, -0.05, 0.18]} s={[0.5, 0.1, 0.05]} m={MAT.orange} />
      </group>
      {/* 8,000 × 1,200 × 1,100 mm in the datasheet */}
      <Box p={[-12.5, 0, z]} s={[8, 0.72, 1.2]} m={MAT.green} />
      <FormingStands from={-15.6} count={12} step={0.5} z={z} y={1} />
      <Box p={[-9.2, 0.72, z]} s={[1.1, 0.95, 1.15]} m={MAT.machineLight} />
      <Box p={[-12.5, 0, z + 1.9]} s={[1.4, 0.95, 0.8]} m={MAT.darkSteel} />
      <Console at={[-9.4, z + 1.8]} />
      <Conveyor from={-8.3} to={-1.4} z={z} width={0.7} height={0.85} />
      <mesh ref={stud} material={MAT.steel} position={[-6, 0.95, z]} castShadow>
        <boxGeometry args={[2.8, 0.05, 0.1]} />
      </mesh>
    </>
  )
}

const PLATE_NEST: Item[] = Array.from({ length: 15 }, (_, i) => [8.3 + (i % 5) * 0.85, 0.915, 3.75 + Math.floor(i / 5) * 0.82, 0.52, 0.012, 0.46])

function PlateCutter() {
  const gantry = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const flame = useRef<THREE.Mesh>(null)
  useMachineClock('plate', (seconds, step) => {
    const x = Math.sin(seconds * 0.23) * 1.95
    if (gantry.current) gantry.current.position.x = x
    if (head.current) head.current.position.z = Math.sin(seconds * 0.9) * 1
    if (flame.current) {
      flame.current.visible = step > 0
      flame.current.scale.setScalar(0.05 + Math.random() * 0.05)
    }
  })
  return (
    <>
      <Box p={[10, 0, 4.6]} s={[5, 0.86, 3]} m={MAT.machine} />
      <Box p={[10, 0.86, 4.6]} s={[4.7, 0.05, 2.7]} m={MAT.steel} />
      <Boxes items={PLATE_NEST} m={MAT.darkSteel} shadow={false} />
      <group ref={gantry} position={[0, 0, 0]}>
        <Box p={[10, 0.5, 3]} s={[0.5, 1.05, 0.16]} m={MAT.orange} />
        <Box p={[10, 0.5, 6.2]} s={[0.5, 1.05, 0.16]} m={MAT.orange} />
        <Box p={[10, 1.5, 4.6]} s={[0.42, 0.3, 3.36]} m={MAT.white} />
        <group ref={head} position={[0, 0, 0]}>
          <Box p={[10.28, 1.05, 4.6]} s={[0.22, 0.75, 0.3]} m={MAT.black} />
          <mesh ref={flame} material={MAT.spark} position={[10.28, 0.95, 4.6]}>
            <sphereGeometry args={[1, 10, 8]} />
          </mesh>
        </group>
      </group>
    </>
  )
}

const COILS: Array<[number, number]> = Array.from({ length: 7 }, (_, i) => [-21 + i * 1.75, 7.6])

export function CncShed({ onSelect }: ShedProps) {
  return (
    <>
      <Station id="decoiler" lamp={[-16.4, 2, LINE_Z - 0.9]} onSelect={onSelect}><Decoiler /></Station>
      <Station id="punch" lamp={[-10.3, 3.4, LINE_Z - 0.95]} onSelect={onSelect}><PunchPress /></Station>
      <Station id="former" lamp={[2.4, 2.2, LINE_Z - 0.95]} onSelect={onSelect}><SigmaFormer /></Station>
      <Station id="shear" lamp={[5.9, 3.1, LINE_Z - 0.9]} onSelect={onSelect}><FlyingShear /></Station>
      <Station id="stacker" lamp={[17.4, 2.2, LINE_Z - 0.8]} onSelect={onSelect}><RunOut /></Station>
      <Station id="xhh" lamp={[-8.4, 2.4, 2.4]} onSelect={onSelect}><XhhFormer /></Station>
      <Station id="plate" lamp={[12.8, 2.3, 3]} onSelect={onSelect}><PlateCutter /></Station>
      {COILS.map(([x, z]) => (
        <Coil key={x} at={[x, 0.72, z]} width={0.6} />
      ))}
      <Fence from={6.4} to={19} z={-6.9} />
      <Workers at={[[-13.2, -1.7], [-8.7, 5.9], [6.4, 5.3], [2.4, -1.9], [-15.2, 6]]} />
      <OverheadCrane from={-19} to={2} />
    </>
  )
}

/** Bridge crane carrying a coil along the bay. */
function OverheadCrane({ from, to, load = 'coil' }: { from: number; to: number; load?: 'coil' | 'panel' }) {
  const bridge = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (bridge.current) bridge.current.position.x = from + (to - from) * (0.5 - 0.5 * Math.cos(clock.elapsedTime * 0.12))
  })
  return (
    <>
      <Box p={[0, 5.55, -10.6]} s={[47, 0.26, 0.24]} m={MAT.yellow} />
      <Box p={[0, 5.55, 10.6]} s={[47, 0.26, 0.24]} m={MAT.yellow} />
      <group ref={bridge}>
        <Box p={[0, 5.8, 0]} s={[0.5, 0.42, 21.4]} m={MAT.yellow} />
        <Box p={[0, 5.5, 7.6]} s={[1, 0.4, 1]} m={MAT.black} />
        <Drum p={[0, 4.4, 7.6]} radius={0.03} length={2.2} m={MAT.black} axis="y" />
        {load === 'coil' ? (
          <Coil at={[0, 2.75, 7.6]} radius={0.62} width={0.6} />
        ) : (
          <Box p={[0, 1.7, 7.6]} s={[4.2, 2.6, 0.18]} m={MAT.concrete} />
        )}
      </group>
    </>
  )
}

/* ================= Robotic panel line ================= */

const PANEL = { length: 5.2, width: 2.8 }
const BELT = 0.86
const PITCH = 7
const panelX = (slot: number) => -17.5 + slot * PITCH
const PANEL_PERIOD = 15

const TRACKS: Item[] = [
  [0, 0, -PANEL.width / 2, PANEL.length, 0.12, 0.05],
  [0, 0, PANEL.width / 2, PANEL.length, 0.12, 0.05],
]
const STUDS: Item[] = Array.from({ length: 14 }, (_, i) => [-PANEL.length / 2 + 0.03 + (i * (PANEL.length - 0.06)) / 13, 0, 0, 0.05, 0.12, PANEL.width])
const BATTS: Item[] = Array.from({ length: 13 }, (_, i) => [-PANEL.length / 2 + 0.23 + (i * (PANEL.length - 0.06)) / 13, 0.015, 0, 0.3, 0.09, PANEL.width - 0.12])
const PIPES: Item[] = [
  [0, 0.11, -0.5, PANEL.length - 0.5, 0.04, 0.04],
  [0, 0.11, 0.35, PANEL.length - 0.5, 0.04, 0.04],
  [1.1, 0.11, 0.05, 0.04, 0.04, 0.8],
]
const HALF_BOARD = PANEL.length / 2 - 0.02
const SOLID_BOARD: Item[] = [[0, 0, 0, HALF_BOARD, 0.03, PANEL.width]]
/** Same board with a window opening cut out of it. */
const WINDOW_BOARD: Item[] = [
  [-0.95, 0, 0, HALF_BOARD - 1.9, 0.03, PANEL.width],
  [0.95, 0, 0, HALF_BOARD - 1.9, 0.03, PANEL.width],
  [0, 0, -1, 1.26, 0.03, 0.8],
  [0, 0, 0.9, 1.26, 0.03, 1],
]

function Boards({ y }: { y: number }) {
  return (
    <>
      <group position={[-PANEL.length / 4, y, 0]}><Boxes items={SOLID_BOARD} m={MAT.board} /></group>
      <group position={[PANEL.length / 4, y, 0]}><Boxes items={WINDOW_BOARD} m={MAT.board} /></group>
    </>
  )
}

function PanelFlow({ cycle }: { cycle: RefObject<number> }) {
  const slots = useRef<Array<THREE.Group | null>>([])
  const studs = useRef<THREE.InstancedMesh>(null)
  const batts = useRef<THREE.InstancedMesh>(null)
  const pipes = useRef<THREE.Group>(null)
  const topA = useRef<THREE.Group>(null)
  const topB = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Mesh>(null)

  useFrame(() => {
    const u = cycle.current
    const work = Math.min(1, u / DWELL)
    const move = ease((u - DWELL) / (1 - DWELL))
    slots.current.forEach((slot, i) => {
      if (!slot) return
      slot.position.set(panelX(i) + move * PITCH, BELT, 0)
      slot.rotation.set(0, 0, 0)
      if (i === 1) {
        // Turned over on the way out so the open face is up for services.
        slot.rotation.x = Math.PI * move
        slot.position.y = BELT + Math.sin(Math.PI * move) * 1.6 + 0.12 * move
      }
      if (i === 5) {
        // Tilted upright into the rack.
        slot.position.x = panelX(5) + move * 3.4
        slot.rotation.x = -move * 1.45
        slot.position.y = BELT + move * 1.25
        slot.position.z = -move * 1.2
      }
    })
    if (studs.current) studs.current.count = Math.max(1, Math.ceil(work * STUDS.length))
    if (batts.current) batts.current.count = Math.max(1, Math.ceil(work * BATTS.length))
    if (pipes.current) pipes.current.visible = work > 0.35
    if (topA.current) topA.current.visible = u >= PLACED
    if (topB.current) topB.current.visible = u >= PLACED
    if (beam.current) {
      beam.current.visible = u < DWELL
      beam.current.position.x = panelX(5) - PANEL.length / 2 + PANEL.length * (0.5 - 0.5 * Math.cos(work * Math.PI * 2))
    }
  })

  return (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <group
          key={i}
          ref={(node) => {
            slots.current[i] = node
          }}
        >
          <Boxes items={TRACKS} m={MAT.steel} />
          <Boxes items={STUDS} m={MAT.steel} meshRef={i === 0 ? studs : undefined} />
          {i === 1 && <group ref={topA}><Boards y={0.12} /></group>}
          {i >= 2 && <Boards y={-0.03} />}
          {i >= 2 && i <= 3 && <Boxes items={BATTS} m={MAT.insulation} meshRef={i === 2 ? batts : undefined} />}
          {i === 2 && <group ref={pipes}><Boxes items={PIPES} m={MAT.orange} /></group>}
          {i === 3 && <Boxes items={PIPES} m={MAT.orange} />}
          {i === 3 && <group ref={topB}><Boards y={0.12} /></group>}
          {i > 3 && <Boards y={0.12} />}
        </group>
      ))}
      <mesh ref={beam} material={MAT.scan} position={[17.5, 1.7, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[PANEL.width + 0.3, 1.6]} />
      </mesh>
    </>
  )
}

const ROBOT_Z = 3.15
/** Boarding poses share the line clock, so the board lands when the panel shows it. */
const PLACED = 0.56
const boardPoses = (outward: 1 | -1): Pose[] => {
  // Swings away from the neighbouring robot: through 0° on the right, through 180° on the left.
  const stack = outward === 1 ? -90 : 270
  return [
    [outward === 1 ? 0 : 180, 2, 2.3],
    [stack, 2.9, 0.95],
    [outward === 1 ? 0 : 180, 2.7, 2.3],
    [90, ROBOT_Z, BELT + 0.17],
    [90, 2.2, 2.2],
  ]
}

function BoardingCell({ slot, machine, cycle }: { slot: number; machine: string; cycle: RefObject<number> }) {
  const x = panelX(slot)
  const right = useMemo(() => boardPoses(1), [])
  const left = useMemo(() => boardPoses(-1), [])
  const holding = (u: number) => u > 0.17 && u < PLACED
  const drive = () => cycle.current
  return (
    <>
      <Robot at={[x - 1.3, ROBOT_Z]} poses={left} machine={machine} drive={drive} lift={0.5} holding={holding} held={<Boxes items={SOLID_BOARD} m={MAT.board} />} />
      <Robot at={[x + 1.3, ROBOT_Z]} poses={right} machine={machine} drive={drive} lift={0.5} holding={holding} held={<Boxes items={WINDOW_BOARD} m={MAT.board} />} />
      <Box p={[x, 0, 6.1]} s={[5.3, 0.14, 2.9]} m={MAT.wood} />
      <Box p={[x, 0.14, 6.1]} s={[5.2, 0.72, 2.8]} m={MAT.board} />
    </>
  )
}

/** Points along the panel edges, relative to a robot standing beside it. */
const alongPanel = (side: 1 | -1, count: number, spread: number): Pose[] =>
  Array.from({ length: count }, (_, i) => poseAt(-spread + (2 * spread * i) / (count - 1), BELT + 0.16, side * -(ROBOT_Z - (i % 2 ? 1.3 : 0.5))))

function ToolCell({ slot, machine, tool }: { slot: number; machine: string; tool: 'weld' | 'screw' }) {
  const x = panelX(slot)
  const near = useMemo(() => alongPanel(1, 7, 1.7), [])
  const far = useMemo(() => alongPanel(-1, 7, 1.7), [])
  return (
    <>
      <Robot at={[x, ROBOT_Z]} poses={near} period={11} machine={machine} tool={tool} lift={0.12} />
      <Robot at={[x, -ROBOT_Z]} poses={far} period={11} phase={0.45} machine={machine} tool={tool} lift={0.12} />
    </>
  )
}

const RACKED: Item[] = Array.from({ length: 12 }, (_, i) => [15.4 + i * 0.42, 0.25, -7, 0.18, 2.8, 3.4])
const RACK_FRAME: Item[] = [
  [17.7, 0, -8.6, 5.6, 0.22, 0.2],
  [17.7, 0, -5.4, 5.6, 0.22, 0.2],
  ...Array.from({ length: 13 }, (_, i) => [15.19 + i * 0.42, 0.2, -8.75, 0.05, 2.2, 0.05] as Item),
]
const STUD_BUNDLES: Item[] = Array.from({ length: 18 }, (_, i) => [-19.6 + (i % 6) * 0.7, 0.12 + Math.floor(i / 6) * 0.28, 7, 0.6, 0.24, 3])

export function PanelShed({ onSelect }: ShedProps) {
  const cycle = useRef(0)
  useFrame((_, delta) => {
    // One stopped cell holds the whole line, as it would in the shed.
    const running = ['framer', 'boarder-a', 'services', 'boarder-b', 'fastener', 'scanner'].every((id) => isMoving(id))
    if (running) cycle.current = (cycle.current + Math.min(delta, 0.05) / PANEL_PERIOD) % 1
  })
  return (
    <>
      <Conveyor from={-21} to={21} z={0} width={PANEL.width} height={0.78} />
      <PanelFlow cycle={cycle} />
      <Station id="framer" lamp={[-20.2, 2.3, 2.4]} onSelect={onSelect}><ToolCell slot={0} machine="framer" tool="weld" /><Console at={[-20.6, 4.4]} /></Station>
      <Station id="boarder-a" lamp={[-10.5, 2.3, -2.2]} onSelect={onSelect}><BoardingCell slot={1} machine="boarder-a" cycle={cycle} /></Station>
      <Station id="services" lamp={[-3.5, 3.4, -2.2]} onSelect={onSelect}>
        <Box p={[-3.5, 3, 0]} s={[5, 0.14, 0.2]} m={MAT.orange} />
        <Box p={[-6, 0, -2.2]} s={[0.16, 3.1, 0.16]} m={MAT.orange} />
        <Box p={[-1, 0, -2.2]} s={[0.16, 3.1, 0.16]} m={MAT.orange} />
        <Box p={[-6, 3, -1.1]} s={[0.16, 0.14, 2.4]} m={MAT.orange} />
        <Box p={[-1, 3, -1.1]} s={[0.16, 0.14, 2.4]} m={MAT.orange} />
        <Box p={[-4.6, 0, 3.6]} s={[1.6, 1, 0.8]} m={MAT.insulation} />
        <Box p={[-2.4, 0, 3.6]} s={[1.6, 0.9, 0.7]} m={MAT.machineLight} />
        <Workers at={[[-5, 2], [-2.6, 2.1], [-4.4, -2.1], [-1.9, -2]]} />
      </Station>
      <Station id="boarder-b" lamp={[3.5, 2.3, -2.2]} onSelect={onSelect}><BoardingCell slot={3} machine="boarder-b" cycle={cycle} /></Station>
      <Station id="fastener" lamp={[13.3, 2.3, 2.4]} onSelect={onSelect}><ToolCell slot={4} machine="fastener" tool="screw" /></Station>
      <Station id="scanner" lamp={[17.5, 3.3, 2]} onSelect={onSelect}>
        <Box p={[17.5, 0, 1.9]} s={[0.6, 2.8, 0.4]} m={MAT.navy} />
        <Box p={[17.5, 0, -1.9]} s={[0.6, 2.8, 0.4]} m={MAT.navy} />
        <Box p={[17.5, 2.7, 0]} s={[0.7, 0.4, 4.2]} m={MAT.navy} />
        <Console at={[19.2, 2.9]} />
      </Station>
      <Boxes items={RACK_FRAME} m={MAT.machine} />
      <Boxes items={RACKED} m={MAT.board} />
      <Boxes items={STUD_BUNDLES} m={MAT.steel} />
      <Fence from={-21} to={-7.2} z={-4.9} />
      <Fence from={0} to={14} z={-4.9} />
      <Workers at={[[-15.4, 5.4], [15.2, 4], [8.4, -6.2], [20.4, 3.6]]} />
    </>
  )
}

/* ================= Precast hall ================= */

const BED_Z = -3
const PALLET = { length: 5.6, width: 3 }
const bedX = (slot: number) => -18 + slot * 7
const BED_PERIOD = 20
const FORMWORK: Item[] = [
  [0, 0, -1.3, 5, 0.2, 0.08],
  [0, 0, 1.3, 5, 0.2, 0.08],
  [-2.5, 0, 0, 0.08, 0.2, 2.68],
  [2.5, 0, 0, 0.08, 0.2, 2.68],
]
const MESH_BARS: Item[] = [
  ...Array.from({ length: 13 }, (_, i) => [-2.3 + i * 0.383, 0.1, 0, 0.03, 0.03, 2.5] as Item),
  ...Array.from({ length: 7 }, (_, i) => [0, 0.13, -1.1 + i * 0.366, 4.8, 0.03, 0.03] as Item),
]
const CHAMBER_PALLETS: Item[] = Array.from({ length: 16 }, (_, i) => [
  i % 4 < 2 ? 3.05 : 8.95,
  0.45 + Math.floor(i / 4) * 0.95,
  i % 2 ? BED_Z - 1.55 : BED_Z + 1.55,
  5.3,
  0.24,
  2.5,
])
const CHAMBER_FRAME: Item[] = [
  ...[0, 6, 12].flatMap((x) => [-3.3, 0, 3.3].map((z) => [x, 0, BED_Z + z, 0.18, 4.4, 0.18] as Item)),
  [6, 4.4, BED_Z, 12.4, 0.16, 7],
  [6, 0, BED_Z, 12.4, 0.16, 7],
]

function PrecastFlow() {
  const slots = useRef<Array<THREE.Group | null>>([])
  const bars = useRef<THREE.InstancedMesh>(null)
  const pour = useRef<THREE.Mesh>(null)
  const forms = useRef<THREE.InstancedMesh>(null)
  const spreader = useRef<THREE.Group>(null)
  const tilt = useRef<THREE.Group>(null)
  const cycle = useRef(0)

  useFrame((_, delta) => {
    if (['shutter', 'rebar', 'caster'].every((id) => isMoving(id))) cycle.current = (cycle.current + Math.min(delta, 0.05) / BED_PERIOD) % 1
    const u = cycle.current
    const work = Math.min(1, u / DWELL)
    const move = ease((u - DWELL) / (1 - DWELL))
    slots.current.forEach((slot, i) => {
      if (slot) slot.position.x = bedX(i) + move * 7
    })
    if (forms.current) forms.current.count = Math.max(1, Math.ceil(work * FORMWORK.length))
    if (bars.current) bars.current.count = Math.max(1, Math.ceil(work * MESH_BARS.length))
    if (pour.current) {
      pour.current.scale.x = Math.max(0.01, 4.9 * work)
      pour.current.position.x = -2.45 + 2.45 * work
    }
    if (spreader.current) spreader.current.position.x = bedX(2) - 2.45 + 4.9 * (u < DWELL ? work : 1 - move)
    if (tilt.current) tilt.current.rotation.x = -1.3 * (0.5 - 0.5 * Math.cos(u * Math.PI * 2))
  })

  return (
    <>
      {[0, 1, 2].map((i) => (
        <group
          key={i}
          position={[bedX(i), 0.8, BED_Z]}
          ref={(node) => {
            slots.current[i] = node
          }}
        >
          <Box p={[0, -0.14, 0]} s={[PALLET.length, 0.14, PALLET.width]} m={MAT.darkSteel} />
          <Boxes items={FORMWORK} m={MAT.orange} meshRef={i === 0 ? forms : undefined} />
          {i > 0 && <Boxes items={MESH_BARS} m={MAT.rebar} meshRef={i === 1 ? bars : undefined} />}
          {i === 2 && (
            <mesh ref={pour} material={MAT.wetConcrete} position={[0, 0.09, 0]} receiveShadow>
              <boxGeometry args={[1, 0.17, 2.5]} />
            </mesh>
          )}
        </group>
      ))}
      <group ref={spreader} position={[bedX(2), 0, BED_Z]}>
        <Box p={[0, 0, -2.5]} s={[1.1, 3.2, 0.24]} m={MAT.orange} />
        <Box p={[0, 0, 2.5]} s={[1.1, 3.2, 0.24]} m={MAT.orange} />
        <Box p={[0, 3.1, 0]} s={[1, 0.3, 5.2]} m={MAT.orange} />
        <Box p={[0, 1.9, 0]} s={[1.3, 1.2, 2.3]} m={MAT.machineLight} />
        <Box p={[0, 1.4, 0]} s={[0.5, 0.5, 2.1]} m={MAT.darkSteel} />
      </group>
      <group position={[16.5, 0.8, BED_Z - 1.4]}>
        <group ref={tilt}>
          <Box p={[0, -0.14, 1.4]} s={[PALLET.length, 0.16, PALLET.width]} m={MAT.orange} />
          <Box p={[0, 0.02, 1.4]} s={[4.9, 0.18, 2.5]} m={MAT.concrete} />
        </group>
      </group>
      <Box p={[14.4, 0, BED_Z - 1.4]} s={[0.4, 0.7, 0.5]} m={MAT.machine} />
      <Box p={[18.6, 0, BED_Z - 1.4]} s={[0.4, 0.7, 0.5]} m={MAT.machine} />
    </>
  )
}

const STORED_PANELS: Item[] = Array.from({ length: 4 }, (_, rack) => rack).flatMap((rack) =>
  Array.from({ length: 6 }, (_, i) => [-17 + rack * 7.2, 0.3, 4.6 + i * 0.42 + (i > 2 ? 0.5 : 0), 4.8, 2.5, 0.18, i > 2 ? -0.09 : 0.09] as Item),
)
const A_FRAMES: Item[] = Array.from({ length: 4 }, (_, rack) => [-17 + rack * 7.2, 0, 5.9, 4.4, 0.28, 3.4])

export function PrecastShed({ onSelect }: ShedProps) {
  const rebarPoses = useMemo(() => Array.from({ length: 6 }, (_, i) => poseAt(-1.6 + i * 0.64, 1.02, i % 2 ? -2.2 : -3)), [])
  return (
    <>
      <Conveyor from={-21.5} to={-0.4} z={BED_Z} width={2.6} height={0.58} />
      <PrecastFlow />
      <Station id="shutter" lamp={[-20.6, 2, BED_Z - 1.9]} onSelect={onSelect}>
        <Box p={[-18, 0, BED_Z - 2.5]} s={[3.4, 0.9, 0.7]} m={MAT.machineLight} />
        <Workers at={[[-19, BED_Z + 2.1], [-16.8, BED_Z + 2.1], [-17.6, BED_Z - 1.85]]} />
      </Station>
      <Station id="rebar" lamp={[-8.8, 2.2, BED_Z - 1.9]} onSelect={onSelect}>
        <Robot at={[-11, BED_Z + 3]} poses={rebarPoses} period={9} machine="rebar" tool="weld" lift={0.2} />
        <Box p={[-11, 0, BED_Z - 2.7]} s={[4.6, 0.5, 0.9]} m={MAT.rebar} />
      </Station>
      <Station id="caster" lamp={[-4, 3.8, BED_Z - 2.5]} onSelect={onSelect}>
        <Console at={[-4, BED_Z + 3.4]} />
        <Workers at={[[-4, BED_Z + 4.2]]} />
      </Station>
      <Station id="curing" lamp={[0.2, 4.9, BED_Z + 3.2]} onSelect={onSelect}>
        <Boxes items={CHAMBER_FRAME} m={MAT.machine} />
        <Boxes items={CHAMBER_PALLETS} m={MAT.concrete} />
        <mesh material={MAT.glass} position={[6, 2.3, BED_Z + 3.42]}><boxGeometry args={[12.2, 4.2, 0.05]} /></mesh>
        <mesh material={MAT.glass} position={[6, 2.3, BED_Z - 3.42]}><boxGeometry args={[12.2, 4.2, 0.05]} /></mesh>
      </Station>
      <Station id="tilter" lamp={[19.8, 2.2, BED_Z - 1.8]} onSelect={onSelect}>
        <Console at={[19.6, BED_Z + 1.2]} />
        <Workers at={[[19.7, BED_Z + 2.2], [14, BED_Z + 2.6]]} />
      </Station>
      <Boxes items={A_FRAMES} m={MAT.machine} />
      <Boxes items={STORED_PANELS} m={MAT.concrete} />
      <OverheadCrane from={-14} to={16} load="panel" />
      <Workers at={[[8.4, 3.4], [-13.2, 3]]} />
    </>
  )
}

/* ================= Pod assembly ================= */

const POD = { length: 3.6, width: 3, height: 2.7 }
const podX = (slot: number) => -18.2 + slot * 5.2
const POD_PERIOD = 26

const POD_WALLS: Item[] = [
  [0, 0.16, -POD.width / 2, POD.length, POD.height, 0.1],
  [-POD.length / 2, 0.16, 0, 0.1, POD.height, POD.width],
  [POD.length / 2, 0.16, 0, 0.1, POD.height, POD.width],
]
const POD_STUDS: Item[] = [
  ...Array.from({ length: 8 }, (_, i) => [-1.75 + i * 0.5, 0.16, -POD.width / 2, 0.06, POD.height, 0.09] as Item),
  ...[-1, 1].flatMap((side) => Array.from({ length: 6 }, (_, i) => [(side * POD.length) / 2, 0.16, -1.4 + i * 0.56, 0.09, POD.height, 0.06] as Item)),
  [0, 2.8, -POD.width / 2, POD.length, 0.08, 0.1],
  [-POD.length / 2, 2.8, 0, 0.1, 0.08, POD.width],
  [POD.length / 2, 2.8, 0, 0.1, 0.08, POD.width],
]
const POD_TILES: Item[] = [
  [0, 0.17, -POD.width / 2 + 0.07, POD.length - 0.12, POD.height - 0.1, 0.04],
  [-POD.length / 2 + 0.07, 0.17, 0, 0.04, POD.height - 0.1, POD.width - 0.12],
  [POD.length / 2 - 0.07, 0.17, 0, 0.04, POD.height - 0.1, POD.width - 0.12],
]

function PodAt({ stage }: { stage: number }) {
  return (
    <>
      <Box p={[0, 0, 0]} s={[POD.length, 0.16, POD.width]} m={stage === 0 ? MAT.concrete : MAT.tile} />
      {stage === 1 && <Boxes items={POD_STUDS} m={MAT.steel} />}
      {stage >= 2 && <Boxes items={POD_WALLS} m={MAT.white} />}
      {stage >= 3 && stage < 7 && <Boxes items={POD_TILES} m={MAT.tile} />}
      {stage >= 4 && stage < 7 && (
        <>
          <Box p={[-1.2, 0.16, -1.1]} s={[0.42, 0.42, 0.6]} m={MAT.white} />
          <Box p={[-1.2, 0.58, -1.32]} s={[0.42, 0.42, 0.16]} m={MAT.white} />
          <Box p={[0, 0.16, -1.1]} s={[0.9, 0.8, 0.5]} m={MAT.wood} />
          <Box p={[0, 0.96, -1.1]} s={[0.95, 0.09, 0.55]} m={MAT.white} />
        </>
      )}
      {stage >= 5 && stage < 7 && (
        <>
          <Box p={[0, 1.4, -1.38]} s={[0.9, 0.9, 0.03]} m={MAT.steel} />
          <mesh material={MAT.glass} position={[0.85, 1.2, -0.5]}><boxGeometry args={[0.04, 2, 1.8]} /></mesh>
        </>
      )}
      {stage === 7 && (
        <mesh material={MAT.wrap} position={[0, 1.5, 0]} castShadow>
          <boxGeometry args={[POD.length + 0.16, POD.height + 0.35, POD.width + 0.16]} />
        </mesh>
      )}
    </>
  )
}

function PodRow({ z, flip, phase }: { z: number; flip?: boolean; phase: number }) {
  const slots = useRef<Array<THREE.Group | null>>([])
  const cycle = useRef(phase)
  useFrame((_, delta) => {
    cycle.current = (cycle.current + Math.min(delta, 0.05) / POD_PERIOD) % 1
    const move = ease((cycle.current - 0.8) / 0.2)
    slots.current.forEach((slot, i) => {
      if (slot) slot.position.x = podX(i) + move * 5.2 * (i === 7 ? 0.7 : 1)
    })
  })
  return (
    <group position={[0, 0, z]}>
      <Conveyor from={-21} to={21.6} z={0} width={2.4} height={0.34} />
      {Array.from({ length: 8 }, (_, i) => (
        <group
          key={i}
          position={[podX(i), 0.42, 0]}
          rotation={[0, flip ? Math.PI : 0, 0]}
          ref={(node) => {
            slots.current[i] = node
          }}
        >
          <PodAt stage={i} />
        </group>
      ))}
    </group>
  )
}

const POD_STATIONS: Array<{ id: string; x: number; crew: Array<[number, number]>; bench: Item[]; mat: THREE.Material }> = [
  { id: 'pod-floor', x: -18.2, crew: [[-18.8, 1.4], [-17, -1.3], [-19.8, -0.6]], bench: [[-18.2, 0, 0, 1.6, 0.8, 0.9]], mat: MAT.tile },
  { id: 'pod-assembly', x: -13, crew: [[-14, 1.5], [-12.2, 1.3], [-13.6, -1.4], [-11.8, -1.3]], bench: [[-13, 0, 0, 2.4, 0.7, 0.9]], mat: MAT.steel },
  { id: 'pod-tiling', x: -5.2, crew: [[-8.6, 1.4], [-6.6, -1.4], [-4.2, 1.4], [-2.4, -1.3], [-5.4, 1.1]], bench: [[-7.6, 0, 0, 1.8, 0.8, 1], [-3, 0, 0, 1.8, 0.6, 1]], mat: MAT.tile },
  { id: 'pod-mep', x: 5.2, crew: [[2, 1.4], [4.2, -1.4], [6.4, 1.3], [8.4, -1.3], [7.4, 1.5]], bench: [[3, 0, 0, 2, 0.8, 1], [7.4, 0, 0, 2, 0.8, 1]], mat: MAT.wood },
  { id: 'pod-dispatch', x: 15.6, crew: [[13.6, 1.4], [16.6, -1.3]], bench: [[15.6, 0, 0, 1.6, 0.8, 0.9]], mat: MAT.machineLight },
]

export function PodShed({ onSelect }: ShedProps) {
  return (
    <>
      <PodRow z={-5} phase={0} />
      <PodRow z={5} flip phase={0.4} />
      {POD_STATIONS.map((station) => (
        <Station key={station.id} id={station.id} lamp={[station.x, 2.4, 0]} onSelect={onSelect}>
          <Boxes items={station.bench} m={station.mat} />
          <Workers at={station.crew} />
        </Station>
      ))}
    </>
  )
}

/* ================= Yard, roads and vehicles ================= */

function Truck({ at, turn = 0, load }: { at: [number, number]; turn?: number; load: 'pods' | 'panels' | 'none' }) {
  const wheels = useMemo<Item[]>(
    () => [-6.2, -5, -3.8, 2.7, 5].flatMap((x) => [-1.05, 1.05].map((z) => [x, 0.48 - 0.17, z, 0.48, 0.34, 0.48, Math.PI / 2] as Item)),
    [],
  )
  return (
    <group position={[at[0], 0, at[1]]} rotation={[0, turn, 0]}>
      <Boxes items={wheels} m={MAT.black} geometry={CYLINDER} />
      <Box p={[-1.6, 0.95, 0]} s={[11.4, 0.28, 2.5]} m={MAT.darkSteel} />
      <Box p={[5.5, 0.6, 0]} s={[2.1, 2.6, 2.4]} m={MAT.white} />
      <Box p={[6.4, 1.9, 0]} s={[0.34, 0.95, 2.2]} m={MAT.black} />
      <Box p={[5.5, 0.6, 0]} s={[2.14, 0.4, 2.44]} m={MAT.orange} />
      {load === 'pods' &&
        [-5, -1.2, 2.4].map((x) => (
          <mesh key={x} material={MAT.wrap} position={[x, 2.65, 0]} castShadow>
            <boxGeometry args={[3.3, 2.8, 2.5]} />
          </mesh>
        ))}
      {load === 'panels' &&
        [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75].map((z) => <Box key={z} p={[-1.8, 1.23, z]} s={[9.6, 2.6, 0.16]} m={MAT.board} />)}
    </group>
  )
}

/** Follows a route there and back, pausing at each end. */
function Shuttle({ route, speed, load }: { route: Array<[number, number]>; speed: number; load: 'steel' | 'panels' }) {
  const body = useRef<THREE.Group>(null)
  const path = useMemo(() => {
    const curve = new THREE.CurvePath<THREE.Vector3>()
    for (let i = 1; i < route.length; i += 1) {
      curve.add(new THREE.LineCurve3(new THREE.Vector3(route[i - 1][0], 0, route[i - 1][1]), new THREE.Vector3(route[i][0], 0, route[i][1])))
    }
    return { curve, length: curve.getLength() }
  }, [route])
  useFrame(({ clock }) => {
    if (!body.current) return
    const trip = path.length / speed + 5
    const t = (clock.elapsedTime / trip) % 2
    const along = ease(Math.min(1, ((t % 1) * trip) / (trip - 5)))
    const u = t < 1 ? along : 1 - along
    const point = path.curve.getPointAt(u)
    const heading = path.curve.getTangentAt(Math.min(0.999, Math.max(0.001, u)))
    body.current.position.set(point.x, 0, point.z)
    body.current.rotation.y = Math.atan2(-heading.z, heading.x)
  })
  return (
    <group ref={body}>
      <Box p={[0, 0.1, 0]} s={[3, 0.32, 1.5]} m={MAT.white} />
      <Box p={[0, 0.12, 0]} s={[3.08, 0.1, 1.58]} m={MAT.orange} />
      {load === 'steel' ? (
        <Box p={[0, 0.42, 0]} s={[3.6, 0.4, 0.95]} m={MAT.steel} />
      ) : (
        [-0.4, 0, 0.4].map((z) => <Box key={z} p={[0, 0.42, z]} s={[3.4, 2.3, 0.16]} m={MAT.board} />)
      )}
    </group>
  )
}

const ROADS: Item[] = [
  [6, -0.09, 0, 150, 0.03, 8.4],
  [66, -0.085, 0, 20, 0.03, 66],
  [-64, -0.088, 0, 8, 0.03, 66],
]
const DASHES: Item[] = Array.from({ length: 26 }, (_, i) => [-60 + i * 4.6, -0.055, 0, 2.2, 0.01, 0.16])
const PARKING: Item[] = Array.from({ length: 6 }, (_, i) => [66, -0.05, -27 + i * 5.2, 15, 0.01, 0.14])
const STEEL_ROUTE: Array<[number, number]> = [[-13, -14.6], [-13, -17], [6.4, -17], [6.4, -12]]
const PANEL_ROUTE: Array<[number, number]> = [[49, -21.5], [49, -17], [62, -17]]

export function Yard() {
  return (
    <>
      <mesh material={MAT.ground} position={[0, -0.1, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[700, 700]} />
      </mesh>
      <Boxes items={ROADS} m={MAT.road} shadow={false} />
      <Boxes items={DASHES} m={MAT.white} shadow={false} />
      <Boxes items={PARKING} m={MAT.white} shadow={false} />
      <Truck at={[66, -14]} load="panels" />
      <Truck at={[66, 9]} load="pods" />
      <Truck at={[66, 19.5]} load="none" />
      <Shuttle route={STEEL_ROUTE} speed={1.6} load="steel" />
      <Shuttle route={PANEL_ROUTE} speed={1.3} load="panels" />
      <Workers at={[[58.5, 6], [59.5, 11.5], [58, -11]]} />
      {/* Batching plant feeding the precast hall */}
      {[0, 3.6].map((x) => (
        <group key={x} position={[-57.6, 0, 11 + x]}>
          <Drum p={[0, 6, 0]} radius={1.4} length={6.4} m={MAT.white} axis="y" />
          <mesh material={MAT.machineLight} position={[0, 2.1, 0]} rotation={[Math.PI, 0, 0]} castShadow>
            <coneGeometry args={[1.4, 1.5, 24]} />
          </mesh>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => (
            <Box key={`${a}${b}`} p={[a, 0, b]} s={[0.16, 3, 0.16]} m={MAT.darkSteel} />
          ))}
        </group>
      ))}
      <Box p={[-55, 3.4, 12.8]} s={[5, 0.5, 0.7]} m={MAT.orange} r={[0, 0, -0.18]} />
    </>
  )
}
