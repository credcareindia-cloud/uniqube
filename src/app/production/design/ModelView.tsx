import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber'
import { CameraControls, Grid } from '@react-three/drei'
import { Maximize2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { GeometryEngine } from '@thatopen/fragments'
import { alongPlan, SolidCache, studGeometry, type Solid } from './geometry'
import { frameParts } from './ifc'
import { STUD, studOf, wallFraming, type Member } from './framing'
import { levelBase, wallThickness, wallType, type Design, type Item, type Pt, type Wall } from './model'
import type { Editor } from './useEditor'

const M = 0.001
const CLICK_PX = 5

export type Show = { framing: boolean; roofs: boolean; onlyLevel: boolean }

const colorOf = (item: Item) => (item.kind === 'wall' ? wallType(item.type).color : item.kind === 'slab' ? '#c6c9d0' : item.kind === 'roof' ? '#4a5168' : item.material === 'Steel' ? '#4d5a7a' : '#b4b1a9')

export function ModelView({ editor, engine, show }: { editor: Editor; engine: GeometryEngine; show: Show }) {
  const controls = useRef<CameraControls>(null)
  const cache = useMemo(() => new SolidCache(), [])
  const ghostCache = useMemo(() => new SolidCache(), [])
  useEffect(() => () => {
    cache.clear()
    ghostCache.clear()
  }, [cache, ghostCache])

  const { design, level, tool, selection, ghosts, hover } = editor
  const visible = useMemo(() => ({ ...design, items: design.items.filter((item) => (!show.onlyLevel || item.level === level) && (show.roofs || item.kind !== 'roof')) }), [design, level, show.onlyLevel, show.roofs])
  const solids = useMemo(() => cache.update(engine, visible), [cache, engine, visible])
  const ghostSolids = useMemo(() => ghostCache.update(engine, { ...design, items: ghosts }), [design, engine, ghostCache, ghosts])
  const base = levelBase(design, level) * M

  const fit = useCallback((animate = true) => {
    const box = new THREE.Box3()
    for (const solid of solids) {
      solid.geometry.computeBoundingBox()
      if (solid.geometry.boundingBox) box.union(solid.geometry.boundingBox.clone().translate(new THREE.Vector3(0, solid.base, 0)))
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, -7), new THREE.Vector3(10, 3, 0))
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    sphere.radius = Math.max(2, sphere.radius * 1.02)
    void controls.current?.fitToSphere(sphere, animate)
  }, [solids])
  // Frame the building the first time there is something to frame.
  const framed = useRef(false)
  const ready = useCallback((node: CameraControls | null) => {
    controls.current = node
    if (!node || framed.current) return
    framed.current = true
    void node.setLookAt(-7, 13, 15, 5, 0, -3.5, false)
    fit(false)
  }, [fit])
  // What UniQube AI or a drawing adds can be larger than the view. Pointer work never moves the camera.
  const seen = useRef({ group: editor.group, count: editor.saved.items.length })
  useEffect(() => {
    const before = seen.current
    const count = editor.saved.items.length
    seen.current = { group: editor.group, count }
    if (editor.group && count !== before.count) fit()
  }, [editor.group, editor.saved.items.length, fit])

  return (
    <div className={cn('relative h-full w-full bg-[#eef1f5]', tool !== 'select' && 'cursor-crosshair')} onPointerLeave={editor.leave}>
      <Canvas shadows frameloop="demand" dpr={[1, 2]} camera={{ fov: 38, near: 0.1, far: 900, position: [-7, 13, 15] }} onPointerMissed={(event) => event.type === 'click' && tool === 'select' && editor.select(null)}>
        <color attach="background" args={['#eef1f5']} />
        <hemisphereLight args={['#ffffff', '#b8bdca', 1.5]} />
        <Sun solids={solids} />
        <Grid position={[0, base - 0.004, 0]} args={[10, 10]} cellSize={1} sectionSize={5} cellColor="#d3d8e0" sectionColor="#b9c0cc" cellThickness={0.7} sectionThickness={1} fadeDistance={110} fadeStrength={1.5} infiniteGrid />
        {solids.map((solid) => (
          <SolidMesh
            key={solid.item.id}
            solid={solid}
            selected={selection.has(solid.item.id)}
            thin={show.framing && solid.item.kind === 'wall' && Boolean(studOf(solid.item))}
            onPick={tool === 'select' ? editor.select : undefined}
          />
        ))}
        <Openings design={visible} selection={selection} onPick={tool === 'select' ? editor.select : undefined} />
        {show.framing && WEBS.map((web) => <Framing key={web} engine={engine} design={visible} web={web} />)}
        {ghostSolids.map((solid) => (
          <mesh key={solid.item.id} geometry={solid.geometry} position-y={solid.base}>
            <meshBasicMaterial color="#fdaa48" transparent opacity={0.5} depthWrite={false} />
          </mesh>
        ))}
        {hover && <OpeningGhost wall={hover.wall} opening={hover.opening} base={base} />}
        <DrawingPlane editor={editor} base={base} />
        <CameraControls ref={ready} makeDefault minDistance={1} maxDistance={400} maxPolarAngle={Math.PI / 2 - 0.02} smoothTime={0.18} draggingSmoothTime={0.08} />
      </Canvas>
      <button
        type="button"
        onClick={() => fit()}
        title="Fit the model to the window"
        aria-label="Fit the model to the window"
        className="absolute bottom-3 right-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-black/10 bg-white text-[var(--uq-ink)] shadow-sm hover:bg-[var(--uq-yellow-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
      >
        <Maximize2 className="h-4 w-4" />
      </button>
    </div>
  )
}

/** Light and ground shadow sized to the building. */
function Sun({ solids }: { solids: Solid[] }) {
  const light = useRef<THREE.DirectionalLight>(null)
  const invalidate = useThree((state) => state.invalidate)
  const { center, radius } = useMemo(() => {
    const box = new THREE.Box3()
    for (const solid of solids) {
      if (!solid.geometry.boundingBox) solid.geometry.computeBoundingBox()
      box.union(solid.geometry.boundingBox!.clone().translate(new THREE.Vector3(0, solid.base, 0)))
    }
    if (box.isEmpty()) return { center: new THREE.Vector3(5, 0, -3.5), radius: 10 }
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    return { center: sphere.center, radius: Math.max(6, Math.ceil(sphere.radius * 1.25)) }
  }, [solids])
  useLayoutEffect(() => {
    const node = light.current
    if (!node) return
    node.position.set(center.x - radius * 0.9, center.y + radius * 1.9, center.z + radius * 1.1)
    node.target.position.copy(center)
    node.target.updateMatrixWorld()
    const camera = node.shadow.camera
    camera.left = camera.bottom = -radius
    camera.right = camera.top = radius
    camera.near = 0.1
    camera.far = radius * 5
    camera.updateProjectionMatrix()
    invalidate()
  }, [center, invalidate, radius])
  return (
    <>
      <directionalLight ref={light} intensity={2.1} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.03} />
      <mesh rotation-x={-Math.PI / 2} position={[center.x, -0.21, center.z]} receiveShadow>
        <planeGeometry args={[radius * 6, radius * 6]} />
        <shadowMaterial opacity={0.16} />
      </mesh>
    </>
  )
}

type Pick = ((id: string, extend?: boolean) => void) | undefined

const pick = (onPick: Pick, id: string) =>
  onPick
    ? (event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation()
        if (event.delta < CLICK_PX) onPick(id, event.nativeEvent.shiftKey)
      }
    : undefined

function SolidMesh({ solid, selected, thin, onPick }: { solid: Solid; selected: boolean; thin: boolean; onPick: Pick }) {
  return (
    <group position-y={solid.base}>
      <mesh geometry={solid.geometry} castShadow={!thin} receiveShadow={!thin} onClick={pick(onPick, solid.item.id)}>
        <meshStandardMaterial key={thin ? 'thin' : 'solid'} color={selected ? '#fdaa48' : colorOf(solid.item)} roughness={0.85} transparent={thin} opacity={thin ? 0.16 : 1} depthWrite={!thin} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </mesh>
      <lineSegments geometry={solid.edges} raycast={() => null}>
        <lineBasicMaterial color={selected ? '#a85a00' : '#2a2d45'} transparent opacity={selected ? 1 : 0.55} />
      </lineSegments>
    </group>
  )
}

const BOX = new THREE.BoxGeometry(1, 1, 1)

/** Boxes of a door or window, placed in the world. */
function partMatrices(wall: Wall, opening: Wall['openings'][number], base: number) {
  const place = alongPlan(wall.a, wall.b).setPosition(wall.a[0] * M, base, -wall.a[1] * M)
  const x0 = opening.at - opening.width / 2
  return frameParts(opening).map(([x, y, z, w, d, h]) =>
    place.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3((x0 + x + w / 2) * M, (opening.sill + z + h / 2) * M, -(y + d / 2) * M), new THREE.Quaternion(), new THREE.Vector3(w * M, h * M, d * M))),
  )
}

function Openings({ design, selection, onPick }: { design: Design; selection: ReadonlySet<string>; onPick: Pick }) {
  const groups = useMemo(() => {
    const frame = { matrices: [] as THREE.Matrix4[], ids: [] as string[] }
    const leaf = { matrices: [] as THREE.Matrix4[], ids: [] as string[] }
    const glass = { matrices: [] as THREE.Matrix4[], ids: [] as string[] }
    for (const wall of design.items) {
      if (wall.kind !== 'wall') continue
      const base = levelBase(design, wall.level) * M
      for (const opening of wall.openings) {
        const parts = partMatrices(wall, opening, base)
        parts.forEach((matrix, i) => {
          const into = i < parts.length - 1 ? frame : opening.kind === 'door' ? leaf : glass
          into.matrices.push(matrix)
          into.ids.push(opening.id)
        })
      }
    }
    return { frame, leaf, glass }
  }, [design])
  return (
    <>
      <Boxes {...groups.frame} color="#3a4058" selection={selection} onPick={onPick} />
      <Boxes {...groups.leaf} color="#a5764c" selection={selection} onPick={onPick} />
      <Boxes {...groups.glass} color="#8fc1de" opacity={0.45} selection={selection} onPick={onPick} />
    </>
  )
}

function Boxes({ matrices, ids, color, opacity = 1, selection, onPick }: { matrices: THREE.Matrix4[]; ids: string[]; color: string; opacity?: number; selection: ReadonlySet<string>; onPick: Pick }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const invalidate = useThree((state) => state.invalidate)
  useLayoutEffect(() => {
    const node = mesh.current
    if (!node) return
    const plain = new THREE.Color(color)
    const picked = new THREE.Color('#fdaa48')
    matrices.forEach((matrix, i) => {
      node.setMatrixAt(i, matrix)
      node.setColorAt(i, selection.has(ids[i]) ? picked : plain)
    })
    node.instanceMatrix.needsUpdate = true
    if (node.instanceColor) node.instanceColor.needsUpdate = true
    node.computeBoundingSphere()
    invalidate()
  }, [color, ids, invalidate, matrices, selection])
  if (!matrices.length) return null
  return (
    <instancedMesh
      key={matrices.length}
      ref={mesh}
      args={[BOX, undefined, matrices.length]}
      castShadow={opacity === 1}
      onClick={
        onPick
          ? (event) => {
              event.stopPropagation()
              if (event.delta < CLICK_PX && event.instanceId !== undefined) onPick(ids[event.instanceId], event.nativeEvent.shiftKey)
            }
          : undefined
      }
    >
      <meshStandardMaterial roughness={opacity < 1 ? 0.15 : 0.7} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
    </instancedMesh>
  )
}

function OpeningGhost({ wall, opening, base }: { wall: Wall; opening: Wall['openings'][number]; base: number }) {
  const matrix = useMemo(() => {
    const place = alongPlan(wall.a, wall.b).setPosition(wall.a[0] * M, base, -wall.a[1] * M)
    const depth = wallThickness(wall) + 40
    return place.multiply(new THREE.Matrix4().compose(new THREE.Vector3(opening.at * M, (opening.sill + opening.height / 2) * M, 0), new THREE.Quaternion(), new THREE.Vector3(opening.width * M, opening.height * M, depth * M)))
  }, [base, opening, wall])
  return (
    <mesh geometry={BOX} matrixAutoUpdate={false} matrix={matrix}>
      <meshBasicMaterial color="#fdaa48" transparent opacity={0.6} depthWrite={false} />
    </mesh>
  )
}

const WEBS = [STUD.web, 92.1]
const ACCENT = new Set<Member['role']>(['header', 'sill', 'jamb'])

/** Every stud, track and nogging as an instance of one extruded C-section. */
function Framing({ engine, design, web }: { engine: GeometryEngine; design: Design; web: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const invalidate = useThree((state) => state.invalidate)
  const geometry = useMemo(() => studGeometry(engine, web), [engine, web])
  useEffect(() => () => geometry.dispose(), [geometry])
  const pieces = useMemo(() => {
    const rows: Array<{ matrix: THREE.Matrix4; accent: boolean }> = []
    const z = new THREE.Vector3(0, 0, 1)
    for (const wall of design.items) {
      if (wall.kind !== 'wall' || studOf(wall)?.web !== web) continue
      const place = alongPlan(wall.a, wall.b, levelBase(design, wall.level))
      for (const member of wallFraming(wall, design.studSpacing)) {
        const length = Math.hypot(member.x1 - member.x0, member.y1 - member.y0)
        // Horizontal pieces sit fully inside the wall or beside the opening they trim.
        const lift = member.role === 'track' ? (member.y0 > 1 ? -STUD.flange / 2 : STUD.flange / 2) : member.role === 'header' ? STUD.flange / 2 : member.role === 'sill' ? -STUD.flange / 2 : 0
        const turn = new THREE.Quaternion().setFromAxisAngle(z, Math.atan2(member.y1 - member.y0, member.x1 - member.x0))
        rows.push({ matrix: place.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(member.x0 * M, (member.y0 + lift) * M, 0), turn, new THREE.Vector3(length * M, 1, 1))), accent: ACCENT.has(member.role) })
      }
    }
    return rows
  }, [design, web])
  useLayoutEffect(() => {
    const node = mesh.current
    if (!node) return
    const steel = new THREE.Color('#8b97b5')
    const accent = new THREE.Color('#fdaa48')
    pieces.forEach((piece, i) => {
      node.setMatrixAt(i, piece.matrix)
      node.setColorAt(i, piece.accent ? accent : steel)
    })
    node.instanceMatrix.needsUpdate = true
    if (node.instanceColor) node.instanceColor.needsUpdate = true
    node.computeBoundingSphere()
    invalidate()
  }, [invalidate, pieces])
  if (!pieces.length) return null
  return (
    <instancedMesh key={pieces.length} ref={mesh} args={[geometry, undefined, pieces.length]} castShadow raycast={() => null}>
      <meshStandardMaterial roughness={0.45} metalness={0.35} side={THREE.DoubleSide} />
    </instancedMesh>
  )
}

/** Catches the pointer on the open level so the drawing tools work in 3D as they do in plan. */
function DrawingPlane({ editor, base }: { editor: Editor; base: number }) {
  const height = useThree((state) => state.size.height)
  const [geometry] = useState(() => new THREE.PlaneGeometry(2000, 2000))
  if (editor.tool === 'select') return null
  const read = (event: ThreeEvent<PointerEvent | MouseEvent>): [Pt, number] => {
    const camera = event.camera as THREE.PerspectiveCamera
    const pixel = (2 * event.distance * Math.tan((camera.fov * Math.PI) / 360)) / height
    return [[event.point.x / M, -event.point.z / M], (12 * pixel) / M]
  }
  return (
    <mesh
      geometry={geometry}
      rotation-x={-Math.PI / 2}
      position-y={base}
      onPointerMove={(event) => {
        if (event.nativeEvent.buttons) return
        const [point, reach] = read(event)
        editor.move(point, reach, event.nativeEvent.shiftKey)
      }}
      onClick={(event) => {
        if (event.delta >= CLICK_PX) return
        const [point, reach] = read(event)
        editor.press(point, reach, event.nativeEvent.shiftKey)
      }}
    >
      <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  )
}
