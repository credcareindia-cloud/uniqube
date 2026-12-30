import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { BRAND_ASPECT, useBrandSign } from '../brandSign'
import { plantNow, SHED_LENGTH, SHED_WIDTH, type ShedId } from '../plant'

/* ---------- shared materials and geometry ---------- */

const std = (color: string, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const SCREEN = paint(256, 192, (ctx) => {
  ctx.fillStyle = '#0c1b33'
  ctx.fillRect(0, 0, 256, 192)
  ctx.fillStyle = '#2fd08a'
  ctx.fillRect(14, 14, 92, 20)
  ctx.fillStyle = '#7fa6d8'
  for (let i = 0; i < 4; i += 1) ctx.fillRect(14, 52 + i * 17, 60 + ((i * 37) % 40), 8)
  ctx.fillStyle = '#fdaa48'
  for (let i = 0; i < 8; i += 1) ctx.fillRect(130 + i * 14, 150 - ((i * 29) % 60), 9, 20 + ((i * 29) % 60))
})

const HAZARD = paint(256, 32, (ctx) => {
  ctx.fillStyle = '#f5c02e'
  ctx.fillRect(0, 0, 256, 32)
  ctx.fillStyle = '#1b1e26'
  for (let x = -32; x < 256; x += 32) {
    ctx.beginPath()
    ctx.moveTo(x, 32)
    ctx.lineTo(x + 32, 0)
    ctx.lineTo(x + 48, 0)
    ctx.lineTo(x + 16, 32)
    ctx.fill()
  }
})

export const MAT = {
  screen: new THREE.MeshBasicMaterial({ map: SCREEN, toneMapped: false }),
  hazard: std('#ffffff', 0.6, 0, { map: HAZARD }),
  red: std('#d3302f', 0.4),
  steel: std('#c3c9d1', 0.32, 0.8),
  darkSteel: std('#5b6472', 0.45, 0.6),
  frame: std('#eef1f5', 0.6, 0.1),
  machine: std('#33415c', 0.5, 0.25),
  machineLight: std('#dfe4ea', 0.5, 0.15),
  green: std('#2f7d5b', 0.5, 0.2),
  navy: std('#10103f', 0.55, 0.15),
  orange: std('#f07c1e', 0.42, 0.1),
  black: std('#1b1e26', 0.6, 0.2),
  white: std('#f7f8fa', 0.5, 0.05),
  blue: std('#2b6fd6', 0.45, 0.1),
  yellow: std('#f5c02e', 0.6),
  board: std('#efe6d6', 0.85),
  insulation: std('#e9b949', 0.95),
  concrete: std('#b7b5af', 0.95),
  wetConcrete: std('#8d8b86', 0.5),
  rebar: std('#8a5a3c', 0.7, 0.4),
  tile: std('#8fb3c4', 0.3),
  wood: std('#b98a56', 0.85),
  skin: std('#a9744f', 0.8),
  floor: std('#e3e5e8', 0.6, 0.02),
  road: std('#7d8693', 0.95),
  ground: std('#b3bdc4', 1),
  wall: std('#f1f3f6', 0.7, 0.05, { side: THREE.DoubleSide }),
  roof: std('#d5dae1', 0.55, 0.25, { side: THREE.DoubleSide }),
  skylight: std('#ffffff', 0.3, 0, { emissive: '#dcecff', emissiveIntensity: 0.9, side: THREE.DoubleSide }),
  glass: std('#a9cbe0', 0.1, 0.1, { transparent: true, opacity: 0.35, depthWrite: false }),
  mesh: std('#6d7788', 0.7, 0.2, { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
  wrap: std('#f3f7fb', 0.18, 0, { transparent: true, opacity: 0.82 }),
  spark: new THREE.MeshBasicMaterial({ color: '#fff3c4', toneMapped: false }),
  scan: new THREE.MeshBasicMaterial({ color: '#ff5a36', transparent: true, opacity: 0.55, toneMapped: false, side: THREE.DoubleSide }),
}

const LAMP = {
  running: new THREE.MeshBasicMaterial({ color: '#19b46b', toneMapped: false }),
  slow: new THREE.MeshBasicMaterial({ color: '#f59e0b', toneMapped: false }),
  stopped: new THREE.MeshBasicMaterial({ color: '#e5383b', toneMapped: false }),
}

const BOX = new THREE.BoxGeometry(1, 1, 1)
export const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 24)
const SPHERE = new THREE.SphereGeometry(1, 16, 12)

type V3 = [number, number, number]

/* ---------- primitives: `y` is always the underside, so parts sit on what is below them ---------- */

export function Box({ p, s, m, r }: { p: V3; s: V3; m: THREE.Material; r?: V3 }) {
  return <mesh geometry={BOX} material={m} position={[p[0], p[1] + s[1] / 2, p[2]]} scale={s} rotation={r} castShadow receiveShadow />
}

/** Cylinder lying along `axis`, centred on `p`. */
export function Drum({ p, radius, length, m, axis = 'z' }: { p: V3; radius: number; length: number; m: THREE.Material; axis?: 'x' | 'y' | 'z' }) {
  const rotation: V3 = axis === 'z' ? [Math.PI / 2, 0, 0] : axis === 'x' ? [0, 0, Math.PI / 2] : [0, 0, 0]
  return <mesh geometry={CYLINDER} material={m} position={p} scale={[radius, length, radius]} rotation={rotation} castShadow receiveShadow />
}

/** x, underside y, z, size x, size y, size z, optional rotation about x and y. */
export type Item = [number, number, number, number, number, number, number?, number?]

/** Many boxes in one draw call. */
export function Boxes({
  items,
  m,
  geometry = BOX,
  shadow = true,
  pickable = true,
  meshRef,
}: {
  items: Item[]
  m: THREE.Material
  geometry?: THREE.BufferGeometry
  shadow?: boolean
  /** three.js still hits invisible meshes, so hidden cladding has to opt out. */
  pickable?: boolean
  meshRef?: RefObject<THREE.InstancedMesh | null>
}) {
  const own = useRef<THREE.InstancedMesh>(null)
  const ref = meshRef ?? own
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const dummy = new THREE.Object3D()
    items.forEach(([x, y, z, sx, sy, sz, rx = 0, ry = 0], i) => {
      dummy.position.set(x, y + sy / 2, z)
      dummy.rotation.set(rx, ry, 0)
      dummy.scale.set(sx, sy, sz)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items, ref])
  return <instancedMesh ref={ref} args={[geometry, m, items.length]} castShadow={shadow} receiveShadow {...(pickable ? {} : { raycast: noRaycast })} />
}
const noRaycast = () => null

/** Rollers across the direction of travel (x). */
export function Rollers({ from, to, y, z, width, step = 0.45, radius = 0.07 }: { from: number; to: number; y: number; z: number; width: number; step?: number; radius?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const count = Math.floor((to - from) / step) + 1
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D()
    dummy.rotation.x = Math.PI / 2
    dummy.scale.set(radius, width, radius)
    for (let i = 0; i < count; i += 1) {
      dummy.position.set(from + i * step, y, z)
      dummy.updateMatrix()
      ref.current?.setMatrixAt(i, dummy.matrix)
    }
    if (ref.current) {
      ref.current.instanceMatrix.needsUpdate = true
      ref.current.computeBoundingSphere()
    }
  }, [count, from, radius, step, width, y, z])
  return <instancedMesh ref={ref} args={[CYLINDER, MAT.steel, count]} receiveShadow />
}

export function Conveyor({ from, to, z, width, height = 0.75 }: { from: number; to: number; z: number; width: number; height?: number }) {
  const items = useMemo<Item[]>(() => {
    const length = to - from
    const rows: Item[] = [
      [from + length / 2, height - 0.16, z - width / 2 - 0.06, length, 0.22, 0.1],
      [from + length / 2, height - 0.16, z + width / 2 + 0.06, length, 0.22, 0.1],
    ]
    for (let x = from + 0.3; x <= to; x += 2.2) {
      rows.push([x, 0, z - width / 2 - 0.06, 0.12, height - 0.16, 0.12], [x, 0, z + width / 2 + 0.06, 0.12, height - 0.16, 0.12])
    }
    return rows
  }, [from, height, to, width, z])
  return (
    <>
      <Boxes items={items} m={MAT.machine} />
      <Rollers from={from + 0.2} to={to - 0.2} y={height} z={z} width={width} />
    </>
  )
}

export function Fence({ from, to, z }: { from: number; to: number; z: number }) {
  const posts = useMemo<Item[]>(() => {
    const count = Math.max(1, Math.round((to - from) / 2.3))
    return Array.from({ length: count + 1 }, (_, i) => [from + ((to - from) * i) / count, 0, z, 0.07, 1.9, 0.07] as Item)
  }, [from, to, z])
  return (
    <>
      <Boxes items={posts} m={MAT.yellow} />
      <mesh geometry={BOX} material={MAT.mesh} position={[(from + to) / 2, 1, z]} scale={[to - from, 1.7, 0.02]} />
    </>
  )
}

export function Workers({ at }: { at: Array<[x: number, z: number]> }) {
  const parts = useMemo(() => {
    const legs: Item[] = []
    const vests: Item[] = []
    const bands: Item[] = []
    const heads: Item[] = []
    const helmets: Item[] = []
    at.forEach(([x, z], i) => {
      // Everyone faces their own way, with one arm reaching forward.
      const turn = i * 2.1 + x
      const place = (side: number, ahead = 0): [number, number] => [
        x + side * Math.cos(turn) + ahead * Math.sin(turn),
        z - side * Math.sin(turn) + ahead * Math.cos(turn),
      ]
      for (const side of [-0.1, 0.1]) {
        const [lx, lz] = place(side)
        legs.push([lx, 0, lz, 0.085, 0.9, 0.1, 0, turn])
      }
      vests.push([x, 0.8, z, 0.2, 0.68, 0.13, 0, turn])
      bands.push([x, 1.02, z, 0.206, 0.05, 0.136, 0, turn])
      const [ax, az] = place(-0.25)
      const [bx, bz] = place(0.25, 0.14)
      vests.push([ax, 0.8, az, 0.055, 0.6, 0.06, 0, turn], [bx, 0.92, bz, 0.055, 0.55, 0.06, -0.7, turn])
      heads.push([x, 1.46, z, 0.1, 0.27, 0.11])
      helmets.push([x, 1.62, z, 0.14, 0.13, 0.16, 0, turn])
    })
    return { legs, vests, bands, heads, helmets }
  }, [at])
  return (
    <>
      <Boxes items={parts.legs} m={MAT.navy} geometry={CAPSULE} />
      <Boxes items={parts.vests} m={MAT.yellow} geometry={CAPSULE} />
      <Boxes items={parts.bands} m={MAT.white} geometry={CYLINDER} />
      <Boxes items={parts.heads} m={MAT.skin} geometry={CAPSULE} />
      <Boxes items={parts.helmets} m={MAT.white} geometry={SPHERE_HALF} />
    </>
  )
}
/** Unit height, radius 1, so it scales like the other parts. */
const CAPSULE = new THREE.CapsuleGeometry(1, 2, 6, 14).scale(1, 0.25, 1)

/** Operator console with a lit screen facing +z. */
export function Console({ at }: { at: [x: number, z: number] }) {
  return (
    <group position={[at[0], 0, at[1]]}>
      <Box p={[0, 0, 0]} s={[0.62, 0.95, 0.42]} m={MAT.machineLight} />
      <Box p={[0, 0.95, -0.06]} s={[0.7, 0.55, 0.12]} m={MAT.black} r={[-0.3, 0, 0]} />
      <mesh geometry={BOX} material={MAT.screen} position={[0, 1.245, 0.01]} scale={[0.58, 0.42, 0.02]} rotation={[-0.3, 0, 0]} />
      <Drum p={[0.2, 0.98, 0.12]} radius={0.04} length={0.06} m={MAT.red} axis="y" />
    </group>
  )
}
const SPHERE_HALF = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)

/* ---------- motion ---------- */

export const isMoving = (machineId?: string) => !machineId || plantNow().machines[machineId]?.status !== 'stopped'
export const ease = (v: number) => {
  const c = Math.min(1, Math.max(0, v))
  return c * c * (3 - 2 * c)
}

/** Seconds that stop counting while the machine is stopped. */
export function useMachineClock(machineId: string | undefined, tick: (seconds: number, delta: number) => void, start = 0) {
  const seconds = useRef(start)
  useFrame((_, delta) => {
    const step = isMoving(machineId) ? Math.min(delta, 0.05) : 0
    seconds.current += step
    tick(seconds.current, step)
  })
}

/* ---------- six-axis robot ---------- */

const SHOULDER = { x: 0.28, y: 1.2 }
const LOWER = 1.6
const UPPER = 1.7
const TOOL = 0.42

/** Tool position around the robot: angle in degrees (90 faces −z), reach and height. */
export type Pose = [angle: number, reach: number, height: number]

/** Pose that puts the tool at a point given relative to the robot base. */
export const poseAt = (x: number, y: number, z: number): Pose => [THREE.MathUtils.radToDeg(Math.atan2(-z, x)), Math.hypot(x, z), y]

export function Robot({
  at,
  poses,
  period = 8,
  phase = 0,
  machine,
  drive,
  lift = 0.35,
  tool = 'grip',
  colour = MAT.orange,
  foot = MAT.white,
  held,
  holding,
}: {
  at: [x: number, z: number]
  poses: Pose[]
  period?: number
  phase?: number
  machine?: string
  /** Returns 0..1 through the pose list. Defaults to the robot's own clock. */
  drive?: () => number
  lift?: number
  tool?: 'grip' | 'weld' | 'screw'
  colour?: THREE.Material
  foot?: THREE.Material
  held?: ReactNode
  /** Given 0..1 through the pose list, says whether the part is on the tool. */
  holding?: (u: number) => boolean
}) {
  const yaw = useRef<THREE.Group>(null)
  const lower = useRef<THREE.Group>(null)
  const upper = useRef<THREE.Group>(null)
  const wrist = useRef<THREE.Group>(null)
  const part = useRef<THREE.Group>(null)
  const spark = useRef<THREE.Mesh>(null)

  useMachineClock(
    machine,
    (seconds, step) => {
      if (!yaw.current || !lower.current || !upper.current || !wrist.current) return
      const u = drive ? drive() : (seconds / period) % 1
      const place = u * poses.length
      const i = Math.floor(place) % poses.length
      const raw = place - Math.floor(place)
      const f = ease(raw / 0.7)
      const a = poses[i]
      const b = poses[(i + 1) % poses.length]
      const angle = THREE.MathUtils.degToRad(a[0] + (b[0] - a[0]) * f)
      const reach = a[1] + (b[1] - a[1]) * f
      const height = a[2] + (b[2] - a[2]) * f + Math.sin(Math.PI * f) * lift

      // Two-link reach from the shoulder to the wrist, with the tool always pointing down.
      const dx = reach - SHOULDER.x
      const dy = height + TOOL - SHOULDER.y
      const d = Math.min(LOWER + UPPER - 0.02, Math.max(0.5, Math.hypot(dx, dy)))
      const line = Math.atan2(dx, dy)
      const back = Math.acos(THREE.MathUtils.clamp((LOWER * LOWER + d * d - UPPER * UPPER) / (2 * LOWER * d), -1, 1))
      const elbow = Math.acos(THREE.MathUtils.clamp((LOWER * LOWER + UPPER * UPPER - d * d) / (2 * LOWER * UPPER), -1, 1))
      const first = line - back
      const second = Math.PI - elbow

      yaw.current.rotation.y = angle
      lower.current.rotation.z = -first
      upper.current.rotation.z = -second
      wrist.current.rotation.z = -(Math.PI - first - second)
      if (part.current) {
        part.current.rotation.y = angle
        part.current.visible = holding ? holding(u) : true
      }
      if (spark.current) {
        const working = raw > 0.7 && step > 0
        spark.current.visible = working
        spark.current.scale.setScalar(0.05 + Math.random() * 0.08)
      }
    },
    phase * period,
  )

  return (
    <group position={[at[0], 0, at[1]]}>
      <Box p={[0, 0, 0]} s={[1.15, 0.35, 1.15]} m={foot} />
      <Drum p={[0, 0.5, 0]} radius={0.42} length={0.32} m={MAT.black} axis="y" />
      <group ref={yaw}>
        <Drum p={[0, 0.82, 0]} radius={0.4} length={0.36} m={colour} axis="y" />
        <Box p={[0.12, 0.85, 0]} s={[0.62, 0.55, 0.5]} m={colour} />
        <group position={[SHOULDER.x, SHOULDER.y, 0]}>
          <Drum p={[0, 0, 0]} radius={0.27} length={0.72} m={MAT.black} />
          <group ref={lower}>
            <Box p={[0, 0, 0]} s={[0.34, LOWER, 0.3]} m={colour} />
            <Box p={[-0.2, 0.25, 0.12]} s={[0.09, LOWER - 0.4, 0.09]} m={MAT.black} />
            <group position={[0, LOWER, 0]}>
              <Drum p={[0, 0, 0]} radius={0.23} length={0.56} m={MAT.black} />
              <group ref={upper}>
                <Box p={[0, -0.25, 0]} s={[0.36, 0.55, 0.38]} m={colour} />
                <Box p={[0, 0.2, 0]} s={[0.24, UPPER - 0.25, 0.22]} m={colour} />
                <group position={[0, UPPER, 0]}>
                  <Drum p={[0, 0, 0]} radius={0.14} length={0.3} m={MAT.black} />
                  <group ref={wrist}>
                    <Drum p={[0, 0.14, 0]} radius={0.1} length={0.22} m={MAT.darkSteel} axis="y" />
                    {tool === 'grip' ? (
                      <Box p={[0, 0.26, 0]} s={[0.7, 0.08, 0.5]} m={MAT.darkSteel} />
                    ) : (
                      <Drum p={[0, 0.32, 0]} radius={tool === 'weld' ? 0.035 : 0.06} length={0.22} m={MAT.black} axis="y" />
                    )}
                    {tool === 'weld' && <mesh ref={spark} geometry={SPHERE} material={MAT.spark} position={[0, TOOL, 0]} visible={false} />}
                    {held && (
                      <group position={[0, TOOL, 0]} ref={part}>
                        {held}
                      </group>
                    )}
                  </group>
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}

/* ---------- selectable machine with a status lamp ---------- */

export function Station({
  id,
  lamp,
  onSelect,
  children,
}: {
  id: string
  lamp: V3
  onSelect: (machineId: string) => void
  children: ReactNode
}) {
  const light = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (!light.current) return
    const status = plantNow().machines[id]?.status ?? 'running'
    light.current.material = LAMP[status]
    light.current.scale.setScalar(status === 'stopped' ? 0.15 + Math.sin(clock.elapsedTime * 6) * 0.03 : 0.13)
  })
  return (
    <group
      onClick={(event: ThreeEvent<MouseEvent>) => {
        if (event.delta > 4) return
        event.stopPropagation()
        onSelect(id)
      }}
    >
      {children}
      <Box p={[lamp[0], 0, lamp[2]]} s={[0.07, lamp[1], 0.07]} m={MAT.darkSteel} />
      <mesh ref={light} geometry={SPHERE} material={LAMP.running} position={[lamp[0], lamp[1] + 0.12, lamp[2]]} />
    </group>
  )
}

/* ---------- painted text ---------- */

export function usePaintedText(text: string, colour: string, width = 1024, height = 160) {
  return useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = colour
    ctx.font = `800 ${height * 0.62}px Inter, "Segoe UI", Arial, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, width / 2, height / 2, width - 20)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    return new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })
  }, [colour, height, text, width])
}

/* ---------- shed building ---------- */

const EAVE = 6.4
const RISE = 1.7
const HALF = SHED_WIDTH / 2
const SLOPE = Math.atan2(RISE, HALF)
const RAFTER = Math.hypot(HALF, RISE)
const DOOR = { width: 7, height: 4.8 }

const BAYS = Array.from({ length: 7 }, (_, i) => -SHED_LENGTH / 2 + (i * SHED_LENGTH) / 6)
const COLUMNS: Item[] = BAYS.flatMap((x) => [
  [x, 0, -HALF, 0.34, EAVE, 0.4] as Item,
  [x, 0, HALF, 0.34, EAVE, 0.4] as Item,
])
const RAFTERS: Item[] = BAYS.flatMap((x) => [
  [x, EAVE + RISE / 2 - 0.16, -HALF / 2, 0.2, 0.32, RAFTER, -SLOPE] as Item,
  [x, EAVE + RISE / 2 - 0.16, HALF / 2, 0.2, 0.32, RAFTER, SLOPE] as Item,
])
const EAVES: Item[] = [
  [0, EAVE - 0.3, -HALF, SHED_LENGTH, 0.3, 0.22],
  [0, EAVE - 0.3, HALF, SHED_LENGTH, 0.3, 0.22],
]
const sideWalls = (height: number): Item[] => {
  const pier = (SHED_WIDTH - DOOR.width) / 2
  const z = (DOOR.width + pier) / 2
  return [
    [0, 0, -HALF, SHED_LENGTH, height, 0.12],
    [0, 0, HALF, SHED_LENGTH, height, 0.12],
    ...[-1, 1].flatMap((end) => [
      [(end * SHED_LENGTH) / 2, 0, -z, 0.12, height, pier] as Item,
      [(end * SHED_LENGTH) / 2, 0, z, 0.12, height, pier] as Item,
    ]),
  ]
}
const LOW_WALLS = sideWalls(0.9)
const FULL_WALLS: Item[] = [
  ...sideWalls(EAVE),
  [-SHED_LENGTH / 2, DOOR.height, 0, 0.12, EAVE - DOOR.height, DOOR.width],
  [SHED_LENGTH / 2, DOOR.height, 0, 0.12, EAVE - DOOR.height, DOOR.width],
]
const ROOF: Item[] = [
  [0, EAVE + RISE / 2 + 0.16, -HALF / 2, SHED_LENGTH + 0.6, 0.08, RAFTER + 0.3, -SLOPE],
  [0, EAVE + RISE / 2 + 0.16, HALF / 2, SHED_LENGTH + 0.6, 0.08, RAFTER + 0.3, SLOPE],
]
const SKYLIGHTS: Item[] = BAYS.slice(0, 6).flatMap((x) => [
  [x + 4, EAVE + RISE / 2 + 0.13, -HALF / 2, 1.5, 0.15, RAFTER * 0.62, -SLOPE] as Item,
  [x + 4, EAVE + RISE / 2 + 0.13, HALF / 2, 1.5, 0.15, RAFTER * 0.62, SLOPE] as Item,
])
const WALKWAYS: Item[] = [-1, 1].flatMap((side) => [
  [0, 0.005, side * 9.9, SHED_LENGTH - 2, 0.012, 0.1] as Item,
  [0, 0.005, side * 8.7, SHED_LENGTH - 2, 0.012, 0.1] as Item,
])

export type ShellRefs = Record<ShedId, THREE.Group | null>

export function ShedShell({ id, name, shells, onOpen }: { id: ShedId; name: string; shells: RefObject<ShellRefs>; onOpen: () => void }) {
  const floorText = usePaintedText(name.toUpperCase(), '#8b93a1')
  const sign = useBrandSign()
  const signWidth = 5.2
  const signHeight = signWidth / BRAND_ASPECT
  return (
    <group
      onClick={(event: ThreeEvent<MouseEvent>) => {
        if (event.delta > 4) return
        event.stopPropagation()
        onOpen()
      }}
    >
      <Box p={[0, -0.1, 0]} s={[SHED_LENGTH, 0.1, SHED_WIDTH]} m={MAT.floor} />
      <Boxes items={WALKWAYS} m={MAT.yellow} shadow={false} />
      <mesh material={floorText} position={[0, 0.02, 9.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[6.4, 1]} />
      </mesh>
      <Boxes items={COLUMNS} m={MAT.frame} />
      <Boxes items={EAVES} m={MAT.frame} />
      <Boxes items={RAFTERS} m={MAT.frame} />
      <Boxes items={LOW_WALLS} m={MAT.wall} />
      <group
        visible={false}
        ref={(group) => {
          shells.current[id] = group
        }}
      >
        <Boxes items={FULL_WALLS} m={MAT.wall} shadow={false} pickable={false} />
        <Boxes items={ROOF} m={MAT.roof} shadow={false} pickable={false} />
        <Boxes items={SKYLIGHTS} m={MAT.skylight} shadow={false} pickable={false} />
        <mesh material={sign} raycast={noRaycast} position={[0, 3.45, HALF + 0.24]}>
          <planeGeometry args={[signWidth, signHeight]} />
        </mesh>
      </group>
    </group>
  )
}
