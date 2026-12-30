import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { sim, world } from './clock'
import { box, cyl, limb, mergeParts, Parts, range, type Part } from './kit'
import { M } from './materials'

/** x, height, z, turn. Facing +z before turning. `reach` lifts the arms. */
export type Stand = { p: [number, number, number]; turn?: number; reach?: boolean }

const arm = (side: 1 | -1, up: boolean): Part[] => {
  const shoulder: [number, number, number] = [side * 0.21, 1.34, 0.05]
  const elbow: [number, number, number] = up ? [side * 0.24, 1.3, 0.3] : [side * 0.24, 1.1, 0.12]
  const hand: [number, number, number] = up ? [side * 0.14, 1.46, 0.54] : [side * 0.15, 1.05, 0.4]
  return [limb(shoulder, elbow, 0.052, M.shirt, 8), limb(elbow, hand, 0.043, M.shirt, 8), limb(hand, [hand[0], hand[1], hand[2] + 0.05], 0.042, M.rubber, 6)]
}
const figure = (up: boolean): Part[] => [
  limb([-0.1, 0.14, 0], [-0.1, 0.84, 0], 0.075, M.trousers, 8),
  limb([0.1, 0.14, 0.06], [0.1, 0.84, 0], 0.075, M.trousers, 8),
  box(-0.1, 0, 0.04, 0.11, 0.1, 0.27, M.rubber, { r: 0.03 }),
  box(0.1, 0, 0.1, 0.11, 0.1, 0.27, M.rubber, { r: 0.03 }),
  box(0, 0.86, 0.03, 0.36, 0.56, 0.22, M.vest, { r: 0.08, rx: 0.06 }),
  box(0, 1, 0.02, 0.368, 0.05, 0.23, M.reflect, { r: 0.02 }),
  box(-0.1, 1.05, 0.035, 0.045, 0.34, 0.232, M.reflect, { r: 0.02, rx: 0.06 }),
  box(0.1, 1.05, 0.035, 0.045, 0.34, 0.232, M.reflect, { r: 0.02, rx: 0.06 }),
  cyl(0, 1.46, 0.04, 0.05, 0.12, M.skin, 'y', 0.05, 10),
  limb([0, 1.58, 0.06], [0, 1.64, 0.06], 0.093, M.skin, 12),
  { g: new THREE.SphereGeometry(0.126, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed().scale(1, 0.95, 1.14).translate(0, 1.65, 0.05), m: M.helmet },
  cyl(0, 1.655, 0.1, 0.14, 0.014, M.helmet, 'y', 0.138, 16),
  ...arm(1, up),
  ...arm(-1, up),
]
const FIGURES = new Map<boolean, Part[]>()
const poseParts = (up: boolean) => {
  const ready = FIGURES.get(up) ?? mergeParts(figure(up))
  FIGURES.set(up, ready)
  return ready
}

function Pose({ stands, up }: { stands: Stand[]; up: boolean }) {
  const meshes = useRef<Array<THREE.InstancedMesh | null>>([])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const set = (t: number) => {
    stands.forEach(({ p, turn = 0 }, i) => {
      const beat = t * 1.6 + p[0] * 1.7 + p[2] * 3.1
      dummy.position.set(p[0], p[1], p[2])
      // A slow shift of weight, enough to look alive from a distance.
      dummy.rotation.set(Math.sin(beat) * 0.03, turn + Math.sin(beat * 0.43) * 0.16, 0, 'YXZ')
      dummy.updateMatrix()
      for (const mesh of meshes.current) mesh?.setMatrixAt(i, dummy.matrix)
    })
    for (const mesh of meshes.current) if (mesh) mesh.instanceMatrix.needsUpdate = true
  }
  useLayoutEffect(() => {
    set(0)
    for (const mesh of meshes.current) mesh?.computeBoundingSphere()
  })
  useFrame(({ clock }) => {
    if (!sim.paused) set(clock.elapsedTime)
  })
  return (
    <>
      {poseParts(up).map(({ g, m }, i) => (
        <instancedMesh
          key={i}
          args={[g, m, stands.length]}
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

/** A whole crew in a few draw calls. */
export function Crew({ at }: { at: Stand[] }) {
  const [reaching, standing] = useMemo(() => [at.filter((row) => row.reach), at.filter((row) => !row.reach)], [at])
  return (
    <>
      {reaching.length > 0 && <Pose stands={reaching} up />}
      {standing.length > 0 && <Pose stands={standing} up={false} />}
    </>
  )
}

/* ---------- forklift ---------- */

const forklift = (): Part[] => [
  box(0, 0.32, -0.35, 1.05, 0.62, 1.7, M.orange, { r: 0.07 }),
  box(0, 0.42, -1.15, 1.1, 0.78, 0.36, M.black, { r: 0.08 }),
  box(0, 0.94, -0.45, 0.5, 0.12, 0.5, M.black, { r: 0.05 }),
  box(0, 1.06, -0.72, 0.5, 0.5, 0.1, M.black, { r: 0.04 }),
  ...[-0.46, 0.46].flatMap((x) => [box(x, 0.94, 0.28, 0.06, 1.2, 0.06, M.black), box(x, 0.94, -0.95, 0.06, 1.2, 0.06, M.black), box(x * 0.62, 0.08, 0.68, 0.09, 2.2, 0.12, M.cast), box(x * 0.6, 0.12, 1.32, 0.12, 0.05, 1.15, M.steel)]),
  box(0, 2.12, -0.33, 1.02, 0.05, 1.35, M.black),
  box(0, 0.2, 0.76, 0.86, 0.5, 0.05, M.cast),
  ...[-0.5, 0.5].flatMap((x) => [cyl(x, 0.33, 0.32, 0.33, 0.2, M.rubber, 'x', 0.33, 18), cyl(x, 0.26, -0.95, 0.26, 0.18, M.rubber, 'x', 0.26, 16)]),
]

export type Cargo = 'boards' | 'pod' | 'none'
const cargo: Record<Cargo, () => Part[]> = {
  none: () => [box(0, 0.05, 1.3, 1.1, 0.1, 1.1, M.wood)],
  boards: () => [box(0, 0.17, 1.4, 2.4, 0.1, 1.2, M.wood), box(0, 0.27, 1.4, 2.4, 0.5, 1.2, M.concrete)],
  pod: () => [box(0, 0.17, 2, 3, 2.6, 2.5, M.wrap, { r: 0.05 })],
}

/** Drives round a closed route given on the plan. */
export function Forklift({ route, start = 0, load = 'none', speed = 1.9 }: { route: Array<[number, number]>; start?: number; load?: Cargo; speed?: number }) {
  const body = useRef<THREE.Group>(null)
  const travelled = useRef<number | null>(null)
  const path = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(route.map(([x, y]) => new THREE.Vector3(...world(x, y))), true, 'catmullrom', 0.08)
    curve.arcLengthDivisions = 300
    return { curve, length: curve.getLength() }
  }, [route])
  const at = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    if (!body.current) return
    if (travelled.current === null) travelled.current = start
    else if (!sim.paused) travelled.current = (travelled.current + (Math.min(delta, 0.1) * speed) / path.length) % 1
    path.curve.getPointAt(travelled.current, at)
    body.current.position.copy(at)
    path.curve.getTangentAt(travelled.current, at)
    body.current.rotation.y = Math.atan2(at.x, at.z)
  })
  return (
    <group ref={body}>
      <Parts make={forklift} />
      <Parts make={cargo[load]} />
    </group>
  )
}

const truck = (): Part[] => [
  box(0, 0.95, -1.6, 2.5, 0.26, 11.4, M.dark),
  box(0, 0.62, 5.5, 2.4, 2.5, 2.1, M.white, { r: 0.12 }),
  box(0, 1.95, 6.46, 2.1, 0.85, 0.16, M.black, { r: 0.05 }),
  box(0, 0.5, 6.5, 2.44, 0.4, 0.2, M.dark),
  ...[-6.2, -5, -3.8, 2.7, 5].flatMap((z) => [-1.05, 1.05].map((x) => cyl(x, 0.5, z, 0.5, 0.32, M.rubber, 'x', 0.5, 20))),
]
export function Truck({ at, turn = 0, panels }: { at: [number, number]; turn?: number; panels?: boolean }) {
  return (
    <group position={world(at[0], at[1])} rotation={[0, turn, 0]}>
      <Parts make={truck} />
      {panels && <Parts make={() => range(6).map((i) => box(-0.75 + i * 0.3, 1.21, -1.8, 0.18, 2.6, 8.4, M.concrete))} />}
    </group>
  )
}
