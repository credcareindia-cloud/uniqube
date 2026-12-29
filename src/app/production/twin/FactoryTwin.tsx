import { Component, useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { CameraControls, Html } from '@react-three/drei'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { cn } from '@/lib/utils'
import {
  CAMERAS,
  machineById,
  machinesOf,
  shedById,
  SHEDS,
  usePlant,
  type Camera,
  type ShedId,
} from '../plant'
import { STATUS, worstStatus } from '../status'
import { ShedShell, type ShellRefs } from './parts'
import { CncShed, PanelShed, PodShed, PrecastShed, Yard } from './sheds'

const SKY = '#e8ecf1'
const INTERIOR = { cnc: CncShed, panels: PanelShed, precast: PrecastShed, pods: PodShed }

/** Small canvases in the page that want a CCTV picture, keyed by camera id. */
export type Feeds = RefObject<Map<string, HTMLCanvasElement>>

type TwinProps = {
  shed: ShedId | null
  machine: string | null
  /** When set, the stage shows this camera's view instead of the free camera. */
  camera: Camera | null
  roofs: boolean
  feeds: Feeds
  onShed: (shed: ShedId) => void
  onMachine: (machine: string) => void
}

const FEED = { width: 384, height: 216, every: 0.11 }

function Lighting() {
  const { gl, scene } = useThree()
  const sun = useRef<THREE.DirectionalLight>(null)
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const target = generator.fromScene(room, 0.04)
    scene.environment = target.texture
    scene.environmentIntensity = 0.38
    return () => {
      scene.environment = null
      target.dispose()
      generator.dispose()
    }
  }, [gl, scene])
  return (
    <>
      <hemisphereLight args={['#ffffff', '#9aa3b2', 0.55]} />
      <directionalLight
        ref={sun}
        position={[34, 72, 46]}
        intensity={2.5}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-82}
        shadow-camera-right={82}
        shadow-camera-top={62}
        shadow-camera-bottom={-62}
        shadow-camera-near={10}
        shadow-camera-far={190}
        shadow-bias={-0.0004}
        shadow-normalBias={0.05}
      />
    </>
  )
}

function CameraRig({ shed, machine, parked }: { shed: ShedId | null; machine: string | null; parked: boolean }) {
  const controls = useRef<CameraControls>(null)
  const aspect = useThree((state) => state.size.width / state.size.height)
  const first = useRef(true)

  useEffect(() => {
    if (!controls.current) return
    const still = first.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    first.current = false
    // Narrow stages need to stand further back to keep the subject in frame.
    const room = Math.max(1, 1.75 / aspect)
    const target = machineById(machine)
    const place = shedById(target?.shed ?? shed)
    let eye: [number, number, number]
    let look: [number, number, number]
    if (target && place) {
      const x = place.at[0] + target.at[0]
      const z = place.at[1] + target.at[1]
      const back = target.view * Math.min(room, 1.5)
      eye = [x + back * 0.42, 1 + back * 0.55, z + back * 0.86 * (target.side ?? 1)]
      look = [x, 1.1, z]
    } else if (place) {
      eye = [place.at[0] + 5 * room, 24 * room, place.at[1] + 27 * room]
      look = [place.at[0], 0, place.at[1] + 0.6]
    } else {
      eye = [17 * room, 61 * room, 79 * room]
      look = [3, 0, 1]
    }
    void controls.current.setLookAt(...eye, ...look, !still)
  }, [aspect, machine, shed])

  return (
    <CameraControls
      ref={controls}
      makeDefault
      enabled={!parked}
      minDistance={3}
      maxDistance={260}
      maxPolarAngle={1.45}
      smoothTime={0.4}
    />
  )
}

/** Draws CCTV pictures from the same scene, one camera at a time, then the main view. */
function Director({ shells, sheds, camera, showRoofs, feeds }: {
  shells: RefObject<ShellRefs>
  sheds: RefObject<Record<ShedId, THREE.Group | null>>
  camera: Camera | null
  showRoofs: boolean
  feeds: Feeds
}) {
  const lens = useMemo(() => new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 260), [])
  const last = useRef(0)
  const turn = useRef(0)

  useFrame(({ gl, scene, camera: free, size, clock }) => {
    const now = clock.elapsedTime

    const film = (view: Camera, aspect: number) => {
      const sway = view.shed === 'yard' ? 1.2 : 0.8
      lens.aspect = aspect
      lens.position.set(...view.from)
      lens.lookAt(view.to[0] + Math.sin(now * 0.17 + view.from[0]) * sway, view.to[1], view.to[2])
      lens.updateProjectionMatrix()
      for (const shed of SHEDS) {
        const inside = view.shed === shed.id
        const group = sheds.current[shed.id]
        const shell = shells.current[shed.id]
        if (group) group.visible = inside || view.shed === 'yard'
        if (shell) shell.visible = true
      }
    }
    const restore = () => {
      for (const shed of SHEDS) {
        const group = sheds.current[shed.id]
        const shell = shells.current[shed.id]
        if (group) group.visible = true
        if (shell) shell.visible = showRoofs
      }
    }

    if (feeds.current.size > 0 && now - last.current > FEED.every) {
      last.current = now
      const waiting = CAMERAS.filter((row) => feeds.current.has(row.id))
      const view = waiting[turn.current % waiting.length]
      turn.current += 1
      const paper = view && feeds.current.get(view.id)?.getContext('2d')
      const source = gl.domElement
      if (paper && source.width >= FEED.width && source.height >= FEED.height) {
        const ratio = gl.getPixelRatio()
        film(view, FEED.width / FEED.height)
        gl.shadowMap.autoUpdate = false
        gl.setScissorTest(true)
        gl.setViewport(0, 0, FEED.width / ratio, FEED.height / ratio)
        gl.setScissor(0, 0, FEED.width / ratio, FEED.height / ratio)
        gl.render(scene, lens)
        paper.drawImage(source, 0, source.height - FEED.height, FEED.width, FEED.height, 0, 0, FEED.width, FEED.height)
        gl.setScissorTest(false)
        gl.setViewport(0, 0, size.width, size.height)
        gl.shadowMap.autoUpdate = true
        restore()
      }
    }

    if (camera) {
      film(camera, size.width / size.height)
      gl.render(scene, lens)
      restore()
    } else {
      restore()
      gl.render(scene, free)
    }
  }, 1)
  return null
}

function ShedLabels({ onShed }: { onShed: (shed: ShedId) => void }) {
  const plant = usePlant()
  return (
    <>
      {SHEDS.map((shed) => {
        const output = plant.output[shed.id]
        const status = worstStatus(plant, shed.id)
        return (
          <Html key={shed.id} position={[shed.at[0], 9.6, shed.at[1]]} center zIndexRange={[20, 0]}>
            <button
              type="button"
              onClick={() => onShed(shed.id)}
              className="flex items-center gap-2.5 whitespace-nowrap rounded-xl bg-[var(--uq-ink)] px-3 py-2 text-left text-white shadow-lg transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
            >
              <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', STATUS[status].dot)} aria-label={STATUS[status].label} />
              <span>
                <span className="block text-[13px] font-semibold leading-tight">{shed.name}</span>
                <span className="block text-[12px] leading-tight text-white/75 tabular-nums">
                  {output.made} of {output.plan} {shed.unit}
                </span>
              </span>
            </button>
          </Html>
        )
      })}
    </>
  )
}

function MachineLabels({ shed, onMachine }: { shed: ShedId; onMachine: (machine: string) => void }) {
  const plant = usePlant()
  const place = shedById(shed)!
  return (
    <>
      {machinesOf(shed).map((machine, i) => {
        const status = plant.machines[machine.id].status
        return (
          <Html
            key={machine.id}
            position={[place.at[0] + machine.at[0], i % 2 ? 4.7 : 3.3, place.at[1] + machine.at[1]]}
            center
            zIndexRange={[20, 0]}
          >
            <button
              type="button"
              onClick={() => onMachine(machine.id)}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-2 py-1 text-left text-[12px] font-semibold leading-tight text-[var(--uq-ink)] shadow-md hover:bg-[var(--uq-yellow-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
            >
              <span className={cn('h-2 w-2 shrink-0 rounded-full', STATUS[status].dot)} aria-label={STATUS[status].label} />
              {machine.name}
            </button>
          </Html>
        )
      })}
    </>
  )
}

function Scene(props: TwinProps) {
  const { shed, machine, camera, roofs, feeds, onShed, onMachine } = props
  const shells = useRef<ShellRefs>({ cnc: null, panels: null, precast: null, pods: null })
  const groups = useRef<Record<ShedId, THREE.Group | null>>({ cnc: null, panels: null, precast: null, pods: null })
  const overview = !shed && !machine

  return (
    <>
      <color attach="background" args={[SKY]} />
      <fog attach="fog" args={[SKY, 150, 340]} />
      <Lighting />
      <CameraRig shed={shed} machine={machine} parked={camera !== null} />
      {/* Materials and geometry are shared across mounts, so they are not disposed with the page. */}
      <group dispose={null}>
        <Yard />
        {SHEDS.map((row) => {
          const Interior = INTERIOR[row.id]
          return (
            <group
              key={row.id}
              position={[row.at[0], 0, row.at[1]]}
              ref={(node) => {
                groups.current[row.id] = node
              }}
            >
              <ShedShell id={row.id} name={row.name} shells={shells} onOpen={() => shed !== row.id && onShed(row.id)} />
              <Interior onSelect={(id) => (overview ? onShed(row.id) : onMachine(id))} />
            </group>
          )
        })}
      </group>
      {!camera && overview && <ShedLabels onShed={onShed} />}
      {!camera && shed && !machine && <MachineLabels shed={shed} onMachine={onMachine} />}
      <Director shells={shells} sheds={groups} camera={camera} showRoofs={roofs && overview} feeds={feeds} />
    </>
  )
}

class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <p className="max-w-sm text-sm text-[var(--uq-muted)]">
          The 3D view could not start in this browser. Turn on hardware acceleration and reload. Output and timings still work.
        </p>
      </div>
    )
  }
}

export function FactoryTwin(props: TwinProps) {
  return (
    <StageBoundary>
      <Canvas
        shadows
        dpr={[1, 1.75]}
        camera={{ fov: 38, near: 0.5, far: 600, position: [30, 62, 80] }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        aria-label="3D model of the factory"
      >
        <Scene {...props} />
      </Canvas>
    </StageBoundary>
  )
}
