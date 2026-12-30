import { useMemo, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { span } from './clock'
import { box, cyl, hose, limb, Parts, plate, range, shift, type Part } from './kit'
import { M } from './materials'

/** Where the tool tip is, in metres around the robot base. Pitch 0 points down, 90° points straight out. */
export type Pose = { yaw: number; reach: number; height: number; pitch: number }

export const aim = (pose: Pose, x: number, y: number, z: number) => {
  pose.yaw = Math.atan2(-z, x)
  pose.reach = Math.hypot(x, z)
  pose.height = y
}

export type Key = [at: number, yaw: number, reach: number, height: number, pitch?: number]
/** Eases through a list of keyframes. */
export function along(keys: Key[], v: number, pose: Pose) {
  let i = 0
  while (i < keys.length - 2 && v > keys[i + 1][0]) i += 1
  const a = keys[i]
  const b = keys[i + 1]
  const f = span(v, a[0], b[0])
  pose.yaw = a[1] + (b[1] - a[1]) * f
  pose.reach = a[2] + (b[2] - a[2]) * f
  pose.height = a[3] + (b[3] - a[3]) * f
  pose.pitch = (a[4] ?? 0) + ((b[4] ?? 0) - (a[4] ?? 0)) * f
}

const SHOULDER = { x: 0.33, y: 0.86 }
const LOWER = 1.25
const UPPER = 1.35
export const TOOL = 0.42

/** Two circles joined by a hull, which is what a cast robot link looks like from the side. */
function link(length: number, r1: number, r2: number) {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, r1, Math.PI, Math.PI * 2, false)
  shape.absarc(0, length, r2, 0, Math.PI, false)
  shape.closePath()
  return shape
}

const pedestal = (): Part[] => [
  box(0, 0, 0, 0.95, 0.05, 0.95, M.cast),
  ...[-1, 1].flatMap((a) => [-1, 1].map((b) => cyl(a * 0.4, 0.07, b * 0.4, 0.03, 0.05, M.steel, 'y', 0.03, 6))),
  cyl(0, 0.2, 0, 0.4, 0.32, M.robot, 'y', 0.34, 32),
  box(-0.36, 0.08, 0, 0.3, 0.22, 0.34, M.robot, { r: 0.04 }),
  cyl(0, 0.39, 0, 0.37, 0.07, M.black, 'y', 0.37, 32),
]
const carousel = (): Part[] => [
  cyl(0, 0.5, 0, 0.38, 0.16, M.robot, 'y', 0.36, 32),
  box(0.08, 0.52, 0, 0.62, 0.3, 0.5, M.robot, { r: 0.09 }),
  box(SHOULDER.x, 0.6, 0.26, 0.4, 0.42, 0.13, M.robot, { r: 0.1 }),
  box(SHOULDER.x, 0.6, -0.26, 0.4, 0.42, 0.13, M.robot, { r: 0.1 }),
  cyl(SHOULDER.x, SHOULDER.y, 0.36, 0.17, 0.1, M.black, 'z', 0.17, 28),
  cyl(SHOULDER.x, SHOULDER.y, -0.44, 0.13, 0.26, M.black, 'z', 0.13, 28),
  // Counterbalance cylinder behind the shoulder
  limb([-0.3, 0.72, 0.13], [0.12, 1.08, 0.13], 0.075, M.black, 14),
  cyl(-0.12, 0.92, -0.1, 0.12, 0.34, M.black),
]
const lowerArm = (): Part[] => [
  plate(link(LOWER, 0.19, 0.15), 0.24, M.robot, 0.045),
  shift(plate(link(LOWER - 0.42, 0.075, 0.06), 0.27, M.cast, 0.01), 0, 0.2, 0),
  cyl(0, 0, 0, 0.13, 0.42, M.black, 'z', 0.13, 28),
  hose([[-0.2, -0.1, 0.17], [-0.24, 0.3, 0.19], [-0.22, 0.8, 0.19], [-0.1, LOWER + 0.02, 0.21]], 0.034, M.rubber),
  hose([[-0.17, -0.1, 0.23], [-0.2, 0.34, 0.24], [-0.17, 0.8, 0.24], [-0.06, LOWER, 0.25]], 0.02, M.rubber),
]
const upperArm = (): Part[] => [
  cyl(0, 0, 0, 0.16, 0.44, M.black, 'z', 0.16, 28),
  box(-0.02, -0.26, 0, 0.36, 0.52, 0.32, M.robot, { r: 0.1 }),
  ...[-0.1, 0.1].map((z) => cyl(-0.05, -0.37, z, 0.07, 0.24, M.black)),
  cyl(0, 0.62, 0, 0.145, 0.84, M.robot, 'y', 0.095, 28),
  cyl(0, 1.08, 0, 0.1, 0.1, M.cast, 'y', 0.1, 24),
  box(0, 1.1, 0.08, 0.17, 0.32, 0.05, M.robot, { r: 0.04 }),
  box(0, 1.1, -0.08, 0.17, 0.32, 0.05, M.robot, { r: 0.04 }),
  hose([[-0.02, 0.02, 0.23], [-0.2, 0.3, 0.17], [-0.2, 0.8, 0.1], [-0.17, 1.2, 0.02]], 0.032, M.rubber),
]
const wristParts = (): Part[] => [
  cyl(0, 0, 0, 0.085, 0.2, M.black, 'z', 0.085, 24),
  cyl(0, 0.09, 0, 0.075, 0.13, M.robot, 'y', 0.065, 24),
  cyl(0, 0.165, 0, 0.08, 0.025, M.steel, 'y', 0.08, 24),
]

const driver = (): Part[] => [
  box(0, 0.18, 0, 0.13, 0.05, 0.16, M.cast),
  cyl(0, 0.27, 0.03, 0.05, 0.16, M.black),
  cyl(0, 0.27, -0.05, 0.03, 0.15, M.steel),
  cyl(0, 0.37, 0, 0.014, 0.1, M.steel, 'y', 0.014, 10),
  hose([[0.03, 0.2, -0.07], [0.16, 0.1, -0.12], [0.18, -0.14, -0.1]], 0.012, M.cold),
]

/** Screwdriver and cutting spindle on one head, sharing the same working point. */
const cutter = (): Part[] => [
  box(0, 0.18, 0, 0.26, 0.05, 0.16, M.cast),
  cyl(0, 0.27, 0, 0.055, 0.17, M.black),
  cyl(0, 0.375, 0, 0.018, 0.1, M.steel, 'y', 0.018, 10),
  cyl(0.1, 0.25, 0, 0.032, 0.12, M.steel),
  box(-0.12, 0.2, 0, 0.09, 0.13, 0.13, M.safety),
  hose([[0.03, 0.2, -0.07], [0.18, 0.1, -0.12], [0.2, -0.14, -0.1]], 0.02, M.dark),
]

/** Aluminium frame with suction cups. */
const vacuum = (length: number, width: number): Part[] => [
  cyl(0, 0.24, 0, 0.09, 0.12, M.cast),
  box(0, 0.29, 0, 0.09, 0.05, width, M.steel),
  ...[-1, 0, 1].map((k) => box(0, 0.33, (k * width) / 2.1, length, 0.04, 0.05, M.steel)),
  ...[-1, 0, 1].flatMap((k) => range(4).map((i) => cyl((i / 3 - 0.5) * (length - 0.08), 0.39, (k * width) / 2.1, 0.036, 0.055, M.rubber, 'y', 0.016, 14))),
]
const TOOLS = { driver, cutter, boards: () => vacuum(0.62, 1.5), walls: () => vacuum(1.1, 2.2) }

export function RobotArm({
  at,
  scale = 1,
  tool,
  drive,
  held,
  holding,
}: {
  at: [x: number, z: number]
  scale?: number
  tool: keyof typeof TOOLS
  /** Sets the pose for this frame, in metres. */
  drive: (pose: Pose) => void
  held?: ReactNode
  holding?: () => boolean
}) {
  const yaw = useRef<THREE.Group>(null)
  const lower = useRef<THREE.Group>(null)
  const upper = useRef<THREE.Group>(null)
  const wrist = useRef<THREE.Group>(null)
  const grip = useRef<THREE.Group>(null)
  const part = useRef<THREE.Group>(null)
  const pose = useMemo<Pose>(() => ({ yaw: 0, reach: 1.6, height: 1.4, pitch: 0 }), [])

  useFrame(() => {
    if (!yaw.current || !lower.current || !upper.current || !wrist.current) return
    drive(pose)
    const reach = pose.reach / scale
    const height = pose.height / scale
    const dx = reach - TOOL * Math.sin(pose.pitch) - SHOULDER.x
    const dy = height + TOOL * Math.cos(pose.pitch) - SHOULDER.y
    const d = THREE.MathUtils.clamp(Math.hypot(dx, dy), 0.5, LOWER + UPPER - 0.01)
    const line = Math.atan2(dx, dy)
    const back = Math.acos(THREE.MathUtils.clamp((LOWER * LOWER + d * d - UPPER * UPPER) / (2 * LOWER * d), -1, 1))
    const elbow = Math.acos(THREE.MathUtils.clamp((LOWER * LOWER + UPPER * UPPER - d * d) / (2 * LOWER * UPPER), -1, 1))
    const first = line - back
    const second = Math.PI - elbow
    yaw.current.rotation.y = pose.yaw
    lower.current.rotation.z = -first
    upper.current.rotation.z = -second
    wrist.current.rotation.z = -(Math.PI - pose.pitch - first - second)
    // Boards stay square to the line while the arm swings.
    if (grip.current && tool === 'boards') grip.current.rotation.y = pose.yaw
    if (part.current) part.current.visible = holding?.() ?? false
  })

  return (
    <group position={[at[0], 0, at[1]]} scale={scale}>
      <Parts make={pedestal} />
      <group ref={yaw}>
        <Parts make={carousel} />
        <group position={[SHOULDER.x, SHOULDER.y, 0]}>
          <group ref={lower}>
            <Parts make={lowerArm} />
            <group ref={upper} position={[0, LOWER, 0]}>
              <Parts make={upperArm} />
              <group ref={wrist} position={[0, UPPER, 0]}>
                <Parts make={wristParts} />
                <group ref={grip}>
                  <Parts make={TOOLS[tool]} />
                  {held && <group ref={part} position={[0, TOOL, 0]} scale={1 / scale}>{held}</group>}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}
