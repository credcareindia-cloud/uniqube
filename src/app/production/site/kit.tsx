import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { FINISH, M } from './materials'

export type V3 = [number, number, number]
export type Part = { g: THREE.BufferGeometry; m: THREE.Material }
type Turn = { rx?: number; ry?: number; rz?: number; r?: number }

/* ---------- parts: plain geometry in metres, merged per material before drawing ---------- */

/** Maps textures in metres from whichever side a face points to. */
function metreUv(g: THREE.BufferGeometry) {
  const p = g.attributes.position
  const n = g.attributes.normal
  const uv = g.attributes.uv
  for (let i = 0; i < p.count; i += 1) {
    const ax = Math.abs(n.getX(i))
    const ay = Math.abs(n.getY(i))
    const az = Math.abs(n.getZ(i))
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i), p.getZ(i))
    else if (ax >= az) uv.setXY(i, p.getZ(i), p.getY(i))
    else uv.setXY(i, p.getX(i), p.getY(i))
  }
}

function place(g: THREE.BufferGeometry, x: number, y: number, z: number, t: Turn = {}) {
  const flat = g.index ? g.toNonIndexed() : g
  if (t.rx) flat.rotateX(t.rx)
  if (t.ry) flat.rotateY(t.ry)
  if (t.rz) flat.rotateZ(t.rz)
  return flat.translate(x, y, z)
}

/** Box centred on x and z, with `y` at its underside. Edges are slightly rounded unless r is 0. */
export function box(x: number, y: number, z: number, sx: number, sy: number, sz: number, m: THREE.Material, t: Turn = {}): Part {
  const r = Math.min(t.r ?? 0.015, sx / 2.5, sy / 2.5, sz / 2.5)
  const g = r > 0.002 ? new RoundedBoxGeometry(sx, sy, sz, 1, r) : new THREE.BoxGeometry(sx, sy, sz)
  metreUv(g)
  return { g: place(g, x, y + sy / 2, z, t), m }
}

/** Cylinder centred on the point, lying along `axis`. */
export function cyl(x: number, y: number, z: number, radius: number, length: number, m: THREE.Material, axis: 'x' | 'y' | 'z' = 'y', top = radius, sides = 24): Part {
  const g = new THREE.CylinderGeometry(top, radius, length, sides)
  return { g: place(g, x, y, z, axis === 'x' ? { rz: Math.PI / 2 } : axis === 'z' ? { rx: Math.PI / 2 } : {}), m }
}

const UP = new THREE.Vector3(0, 1, 0)
/** Capsule from one point to another. */
export function limb(a: V3, b: V3, radius: number, m: THREE.Material, sides = 10): Part {
  const from = new THREE.Vector3(...a)
  const to = new THREE.Vector3(...b)
  const dir = to.clone().sub(from)
  const g = new THREE.CapsuleGeometry(radius, dir.length(), 4, sides).toNonIndexed()
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()))
  const mid = from.add(to).multiplyScalar(0.5)
  g.translate(mid.x, mid.y, mid.z)
  return { g, m }
}

export function hose(points: V3[], radius: number, m: THREE.Material): Part {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
  return { g: new THREE.TubeGeometry(curve, points.length * 7, radius, 8).toNonIndexed(), m }
}

/** Flat outline given thickness along z, centred on z = 0, with a soft edge. */
export function plate(shape: THREE.Shape, thickness: number, m: THREE.Material, bevel = 0.02): Part {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 20 })
  return { g: (g.index ? g.toNonIndexed() : g).translate(0, 0, -(thickness - bevel * 2) / 2), m }
}

export const shift = (part: Part, x: number, y: number, z: number): Part => ({ g: part.g.translate(x, y, z), m: part.m })

/** Draws a list of parts with one mesh per material. */
export function Parts({ make, shadow = true }: { make: () => Part[]; shadow?: boolean }) {
  // The list is fixed for the life of the component. Named builders are shared by every copy.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const meshes = useMemo(() => built(make), [])
  return (
    <>
      {meshes.map(({ g, m }, i) => (
        <mesh key={i} geometry={g} material={m} castShadow={shadow} receiveShadow />
      ))}
    </>
  )
}

const BUILT = new WeakMap<() => Part[], Part[]>()
function built(make: () => Part[]) {
  const ready = BUILT.get(make) ?? mergeParts(make())
  BUILT.set(make, ready)
  return ready
}

/** Moves a plain finish onto a shared material, keeping its colour in the geometry. */
function share({ g, m }: Part): Part {
  if (!(m instanceof THREE.MeshStandardMaterial) || m.map || m.vertexColors || m.polygonOffset || m.transparent) return { g, m }
  const count = g.attributes.position.count
  const colour = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) m.color.toArray(colour, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3))
  return { g, m: m.metalness > 0.4 ? FINISH.metal : m.roughness < 0.62 ? FINISH.paint : FINISH.matte }
}

export function mergeParts(list: Part[]): Part[] {
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>()
  for (const part of list.map(share)) {
    const group = groups.get(part.m)
    if (group) group.push(part.g)
    else groups.set(part.m, [part.g])
  }
  return [...groups].map(([m, list]) => ({ m, g: list.length > 1 ? mergeGeometries(list)! : list[0] }))
}

export type Spot = { p: V3; s?: V3; r?: V3 }

/** Many copies of one shape in a single draw call. */
export function Copies({ g, m, spots, meshRef, shadow = true }: { g: THREE.BufferGeometry; m: THREE.Material; spots: Spot[]; meshRef?: RefObject<THREE.InstancedMesh | null>; shadow?: boolean }) {
  const own = useRef<THREE.InstancedMesh>(null)
  const ref = meshRef ?? own
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const dummy = new THREE.Object3D()
    spots.forEach((spot, i) => {
      dummy.position.set(...spot.p)
      dummy.rotation.set(...(spot.r ?? [0, 0, 0]))
      dummy.scale.set(...(spot.s ?? [1, 1, 1]))
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [ref, spots])
  return <instancedMesh ref={ref} args={[g, m, spots.length]} castShadow={shadow} receiveShadow />
}

export const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/* ---------- equipment used in several places ---------- */

const ROLLER = new THREE.CylinderGeometry(0.045, 0.045, 1, 14).rotateX(Math.PI / 2)
const AXLE = new THREE.CylinderGeometry(0.018, 0.018, 1, 8).rotateX(Math.PI / 2)

/** Powered roller bed. `y` is the top of the rollers. */
export function RollerBed({ length, width, y, legs = true }: { length: number; width: number; y: number; legs?: boolean }) {
  const rollers = useMemo<Spot[]>(() => {
    const count = Math.floor(length / 0.24)
    return range(count).map((i) => ({ p: [-length / 2 + 0.12 + (i * (length - 0.24)) / (count - 1), y - 0.045, 0], s: [1, 1, width] }))
  }, [length, width, y])
  const axles = useMemo<Spot[]>(() => rollers.map((row) => ({ p: row.p, s: [1, 1, width + 0.16] })), [rollers, width])
  return (
    <>
      <Copies g={ROLLER} m={M.steel} spots={rollers} />
      <Copies g={AXLE} m={M.cast} spots={axles} shadow={false} />
      <Parts
        make={() => [
          ...[-1, 1].flatMap((side) => [
            box(0, y - 0.2, side * (width / 2 + 0.06), length, 0.18, 0.07, M.frame),
            box(0, y - 0.13, side * (width / 2 + 0.1), length, 0.03, 0.02, M.steel, { r: 0 }),
          ]),
          ...(legs
            ? range(Math.max(2, Math.round(length / 2.2)) + 1).flatMap((i, _, all) => {
                const x = -length / 2 + 0.25 + (i * (length - 0.5)) / (all.length - 1)
                return [-1, 1].flatMap((side) => [
                  box(x, 0.02, side * (width / 2 + 0.06), 0.09, y - 0.2, 0.09, M.frame),
                  box(x, 0, side * (width / 2 + 0.06), 0.2, 0.02, 0.2, M.cast, { r: 0 }),
                ]).concat(box(x, 0.28, 0, 0.06, 0.06, width, M.frame))
              })
            : []),
          ...(legs ? [box(-length / 2 + 0.7, y - 0.42, width / 2 + 0.2, 0.34, 0.2, 0.2, M.dark), cyl(-length / 2 + 0.7, y - 0.32, width / 2 + 0.4, 0.09, 0.26, M.dark, 'z')] : []),
        ]}
      />
    </>
  )
}

export function Cabinet({ at, turn = 0 }: { at: [number, number]; turn?: number }) {
  return (
    <group position={[at[0], 0, at[1]]} rotation={[0, turn, 0]}>
      <Parts
        make={() => [
          box(0, 0, 0, 1.2, 0.1, 0.5, M.black),
          box(-0.3, 0.1, 0, 0.6, 1.9, 0.5, M.grey),
          box(0.3, 0.1, 0, 0.6, 1.9, 0.5, M.grey),
          box(-0.08, 0.95, 0.26, 0.03, 0.18, 0.03, M.black),
          box(0.08, 0.95, 0.26, 0.03, 0.18, 0.03, M.black),
          cyl(0.42, 1.62, 0.26, 0.035, 0.03, M.red, 'z'),
          cyl(0.3, 1.62, 0.26, 0.025, 0.03, M.green, 'z'),
          box(-0.3, 1.5, 0.25, 0.3, 0.2, 0.012, M.black, { r: 0 }),
        ]}
      />
    </group>
  )
}

/** Operator screen on a post, facing +z before turning. */
export function Terminal({ at, turn = 0 }: { at: [number, number]; turn?: number }) {
  return (
    <group position={[at[0], 0, at[1]]} rotation={[0, turn, 0]}>
      <Parts make={() => [box(0, 0, 0, 0.4, 0.03, 0.4, M.cast), box(0, 0.03, 0, 0.09, 1.02, 0.09, M.dark), box(0, 1.02, 0.02, 0.56, 0.4, 0.07, M.black, { rx: -0.35 }), cyl(0.34, 1.12, 0.03, 0.035, 0.05, M.red, 'z')]} />
      <mesh material={M.screen} position={[0, 1.232, 0.06]} rotation={[-0.35, 0, 0]}>
        <planeGeometry args={[0.48, 0.32]} />
      </mesh>
    </group>
  )
}

/** Status beacon beside a station. */
export function Beacon({ at, slow }: { at: V3; slow?: boolean }) {
  return (
    <group position={at}>
      <Parts make={() => [cyl(0, 0.9, 0, 0.022, 1.8, M.steel), cyl(0, 1.84, 0, 0.045, 0.09, slow ? M.black : M.green), cyl(0, 1.94, 0, 0.045, 0.09, slow ? M.amber : M.black), cyl(0, 2.02, 0, 0.048, 0.03, M.black)]} />
    </group>
  )
}
