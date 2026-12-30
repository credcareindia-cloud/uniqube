import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { CameraControls, Environment, Html, Lightformer, PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { cn } from '@/lib/utils'
import { duration, SHEDS, usePlant, type ShedId } from '../plant'
import { advance, isSlow, line, LINE_X, sim, slotY, STEPS, world } from './clock'
import { PanelLine } from './PanelLine'
import { Pods } from './Pods'
import { Precast } from './Precast'
import { RollForming } from './RollForming'
import { wallAt } from './Wall'
import { EastSide } from './EastSide'
import { HallStores } from './HallStores'
import { AREAS } from './plan'
import { Buildings, Ground, Yard, type ColumnRow } from './Yard'

const AIR = '#dce2e7'

const NEAR_ROWS: Record<ShedId, ColumnRow[]> = { cnc: ['hallWest'], panels: ['hallWest'], precast: ['hallEast'], pods: ['podWest'] }

type View = { shed: ShedId | null; step: number | null; follow: boolean }

/** Whole-shed cameras on the plan: eye and aim as x, y, height. */
const SHED_VIEW: Record<ShedId, { eye: [number, number, number]; look: [number, number, number] }> = {
  cnc: { eye: [19, 39, 14], look: [38.4, 27, 0] },
  panels: { eye: [-0.5, 103, 28], look: [38, 83.5, 0] },
  precast: { eye: [89, 100, 27], look: [56.4, 66, 0] },
  pods: { eye: [80, 116, 31], look: [104.6, 77, 0] },
}

/**
 * Draws only as often as needed: 30 times a second on processors with built-in graphics and in the
 * wide view, 60 up close on stronger cards, and not at all while the page is scrolled out of sight.
 */
function Pace({ fps }: { fps: number }) {
  const { invalidate, gl } = useThree()
  useEffect(() => {
    let frame = 0
    let last = 0
    let seen = true
    const watch = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting
    })
    watch.observe(gl.domElement)
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      if (!seen || now - last < 1000 / fps - 3) return
      last = now
      invalidate()
    }
    frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
    }
  }, [fps, gl, invalidate])
  useFrame((_, delta) => advance(delta))
  return null
}

function Lighting({ view, rich }: { view: View; rich: boolean }) {
  const sun = useRef<THREE.DirectionalLight>(null)
  const { gl, scene } = useThree()
  const frame = useRef(0)
  useEffect(() => {
    const light = sun.current
    if (!light) return
    // The shadow map covers only what is being looked at, so it can stay small and still be sharp.
    const look = view.shed ? (view.step !== null ? STEPS[view.shed][view.step].look : SHED_VIEW[view.shed].look) : ([60, 66, 0] as const)
    const half = view.follow || !view.shed ? 78 : view.step !== null ? 24 : view.shed === 'cnc' ? 28 : 54
    const [x, , z] = view.follow ? world(LINE_X, 82) : world(look[0], look[1])
    light.target.position.set(x, 0, z)
    light.position.set(x - 22, 70, z + 38)
    scene.add(light.target)
    const { camera } = light.shadow
    camera.left = camera.bottom = -half
    camera.right = camera.top = half
    camera.near = 5
    camera.far = 160
    camera.updateProjectionMatrix()
    light.shadow.normalBias = half * 0.0011
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
  }, [gl, scene, view])
  useFrame(() => {
    frame.current += 1
    const every = view.step !== null || view.follow ? (rich ? 1 : 2) : view.shed ? 4 : 14
    if (frame.current % every === 0) gl.shadowMap.needsUpdate = true
  })
  return (
    <>
      <hemisphereLight args={['#ffffff', '#a4a9ad', 0.62]} />
      <directionalLight ref={sun} intensity={2.3} color="#fff4e6" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0003} />
      <Environment resolution={256} frames={1}>
        <color attach="background" args={['#949ca4']} />
        {[-9, -5.4, -1.8, 1.8, 5.4, 9].map((x) => <Lightformer key={x} form="rect" intensity={4.6} color="#ffffff" position={[x, 7, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.8, 15, 1]} />)}
        <Lightformer form="rect" intensity={1.6} color="#e6f1ff" position={[0, 3, -12]} scale={[26, 4, 1]} />
        <Lightformer form="rect" intensity={1.4} color="#fff3e2" position={[-12, 4, 6]} rotation={[0, Math.PI / 1.6, 0]} scale={[16, 5, 1]} />
        <Lightformer form="rect" intensity={0.5} color="#7d858d" position={[0, -5, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[40, 40, 1]} />
      </Environment>
    </>
  )
}

const probe = new THREE.Object3D()
/** Where the followed wall is in the scene. */
function followed(target: THREE.Vector3) {
  wallAt(sim.follow ?? 0, line.u, probe)
  const [x, , z] = world(LINE_X, slotY(0))
  return target.set(x - probe.position.z, Math.min(2, probe.position.y), z + probe.position.x)
}

/** Narrow screens stand further back, so the haze has to start further away too. */
const stepBack = (aspect: number) => Math.min(2.6, Math.max(1, 1.7 / aspect))
function Haze() {
  const back = useThree((state) => stepBack(state.size.width / state.size.height))
  return <fog attach="fog" args={[AIR, 170 * back, 420 * back]} />
}

function Rig({ view }: { view: View }) {
  const controls = useRef<CameraControls>(null)
  const aspect = useThree((state) => state.size.width / state.size.height)
  const first = useRef(true)
  const at = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => {
    if (!controls.current) return
    const still = first.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    first.current = false
    const back = stepBack(aspect)
    const go = (eye: readonly number[], look: readonly number[]) => {
      const [lx, , lz] = world(look[0], look[1])
      const [ex, , ez] = world(eye[0], eye[1])
      // Narrow screens step back along the same line of sight.
      void controls.current!.setLookAt(lx + (ex - lx) * back, look[2] + (eye[2] - look[2]) * back, lz + (ez - lz) * back, lx, look[2], lz, !still)
    }
    if (view.follow) {
      followed(at)
      void controls.current.setLookAt(at.x - 7.8 * back, 6.4 * back, at.z + 3.4 * back, at.x, 1.2, at.z, !still)
    } else if (view.shed && view.step !== null) go(STEPS[view.shed][view.step].eye, STEPS[view.shed][view.step].look)
    else if (view.shed) go(SHED_VIEW[view.shed].eye, SHED_VIEW[view.shed].look)
    else go([-38, 176, 88], [58, 77, 0])
  }, [aspect, at, view])
  // Seen from far away, thin road surfaces need the near limit moved out or they flicker, and the haze has to move back with you.
  useFrame(({ camera, scene }) => {
    const lens = camera as THREE.PerspectiveCamera
    const distance = controls.current?.distance ?? 0
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = Math.max(170 * stepBack(aspect), distance * 1.15)
      scene.fog.far = scene.fog.near * 2.5
    }
    const near = THREE.MathUtils.clamp(distance / 45, 0.3, 12)
    if (Math.abs(lens.near - near) < near * 0.1) return
    lens.near = near
    lens.updateProjectionMatrix()
  })
  useFrame(() => {
    if (!view.follow || !controls.current) return
    followed(at)
    void controls.current.moveTo(at.x, at.y, at.z, true)
  })
  return <CameraControls ref={controls} makeDefault minDistance={2.5} maxDistance={520} maxPolarAngle={1.48} smoothTime={0.55} />
}

/** Soft contact shading for dedicated graphics cards. Others draw the scene directly. */
function Finish({ rich }: { rich: boolean }) {
  const { gl, scene, camera, size } = useThree()
  const dpr = useThree((state) => state.viewport.dpr)
  const composer = useMemo(() => {
    if (!rich) return null
    const next = new EffectComposer(gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }))
    const ao = new GTAOPass(scene, camera, 4, 4)
    ao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 8, screenSpaceRadius: false })
    ao.blendIntensity = 0.85
    next.addPass(new RenderPass(scene, camera))
    next.addPass(ao)
    next.addPass(new OutputPass())
    return next
  }, [camera, gl, rich, scene])
  useEffect(() => {
    composer?.setPixelRatio(dpr)
    composer?.setSize(size.width, size.height)
  }, [composer, dpr, size])
  useEffect(() => () => composer?.dispose(), [composer])
  useFrame((_, delta) => {
    if (composer) composer.render(delta)
    else gl.render(scene, camera)
  }, 1)
  return null
}

/* ---------- labels ---------- */

const TAG = 'pointer-events-auto whitespace-nowrap rounded-[4px] shadow-[0_1px_3px_rgba(1,1,39,0.3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]'
function Pin({ at, children, tone = 'bg-[#010127]/60' }: { at: [number, number, number]; children: ReactNode; tone?: string }) {
  return (
    <Html position={at} zIndexRange={[20, 0]} pointerEvents="none">
      <div className="absolute bottom-0 left-0 flex w-0 flex-col items-center">
        {children}
        <span className={cn('h-5 w-px', tone)} aria-hidden />
      </div>
    </Html>
  )
}

const SHED_AT: Record<ShedId, [x: number, y: number]> = { cnc: [38, 27], panels: [39, 82], precast: [58.35, 62], pods: [104.4, 66] }
/** Names written on the layout drawing, shown on request. */
function AreaNames() {
  return (
    <>
      {AREAS.map(([name, x, y, up]) => (
        <Html key={name} position={world(x, y, up)} center zIndexRange={[10, 0]} pointerEvents="none">
          <span className="block w-max max-w-[150px] rounded-[3px] bg-[#010127]/75 px-1.5 py-0.5 text-center text-[11px] font-medium leading-[14px] text-white">{name}</span>
        </Html>
      ))}
    </>
  )
}
function ShedPins({ onShed }: { onShed: (shed: ShedId) => void }) {
  const plant = usePlant()
  return (
    <>
      {SHEDS.map((shed) => {
        const { made, plan } = plant.output[shed.id]
        return (
          <Pin key={shed.id} at={world(...SHED_AT[shed.id], 9.4)}>
            <button type="button" onClick={() => onShed(shed.id)} className={cn(TAG, 'max-sm:hidden bg-white px-2.5 py-1.5 text-left hover:bg-[var(--uq-yellow-soft)]')}>
              <span className="block text-[12.5px] font-semibold leading-4 text-[var(--uq-ink)]">{shed.name}</span>
              <span className="block text-[11.5px] leading-[15px] text-[var(--uq-muted)] tabular-nums">{made} of {plan} {shed.unit}</span>
            </button>
          </Pin>
        )
      })}
    </>
  )
}

/** Numbers only. The name shows on hover, and a slow step says so by itself. */
function StepPins({ shed, onStep }: { shed: ShedId; onStep: (step: number) => void }) {
  return (
    <>
      {STEPS[shed].map((step, i) => {
        const slow = isSlow(step)
        return (
          <Pin key={step.id} at={world(step.look[0], step.look[1], shed === 'cnc' ? 2.4 : 3.8)} tone={slow ? 'bg-amber-500' : undefined}>
            <button
              type="button"
              onClick={() => onStep(i)}
              aria-label={`Open ${step.name}${slow ? ', running slow' : ''}`}
              className={cn(TAG, 'group flex h-6 min-w-6 items-center justify-center text-[12px] font-semibold tabular-nums', slow ? 'bg-amber-400 text-[var(--uq-ink)]' : 'bg-[var(--uq-ink)] text-white')}
            >
              <span className="w-6 text-center">{i + 1}</span>
              <span className={cn('pr-2', !slow && 'hidden group-hover:inline group-focus-visible:inline')}>
                {step.name}
                {slow && `, ${duration(step.time![0] - step.time![1])} over`}
              </span>
            </button>
          </Pin>
        )
      })}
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
        <p className="max-w-sm text-sm text-[var(--uq-muted)]">The 3D view could not start in this browser. Turn on hardware acceleration and reload, or switch to the classic view.</p>
      </div>
    )
  }
}

export function SiteTwin({ shed, step, follow, names, onShed, onStep }: View & { names: boolean; onShed: (shed: ShedId) => void; onStep: (step: number) => void }) {
  // 2 is full quality, 1 drops resolution, 0 also drops contact shading.
  const [quality, setQuality] = useState(2)
  const rich = quality > 0
  const view = useMemo<View>(() => ({ shed, step, follow }), [follow, shed, step])
  // Graphics built into the processor cannot carry the full finish, so they start light.
  const start = (gl: THREE.WebGLRenderer) => {
    const context = gl.getContext()
    const info = context.getExtension('WEBGL_debug_renderer_info')
    const name = info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
    if (/intel|swiftshader|basic render|mali|adreno|apple gpu/i.test(name) && !/arc/i.test(name)) setQuality(0)
  }
  const hall = !shed || shed === 'cnc' || shed === 'panels'
  const fps = rich && (step !== null || follow) ? 60 : 30
  return (
    <StageBoundary>
      <Canvas
        shadows
        frameloop="demand"
        onCreated={({ gl }) => start(gl)}
        dpr={quality === 2 ? Math.min(1.5, window.devicePixelRatio) : 1}
        camera={{ fov: 32, near: 0.5, far: 1800, position: [-96, 82, 107] }}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 0.95 }}
        aria-label="3D model of the factory site"
      >
        <PerformanceMonitor flipflops={3} bounds={() => (fps === 60 ? [26, 56] : [18, 90])} onDecline={() => setQuality((q) => Math.max(0, q - 1))} />
        <color attach="background" args={[AIR]} />
        <Haze />
        <Pace fps={fps} />
        <Lighting view={view} rich={rich} />
        <Rig view={view} />
        <group dispose={null}>
          <Ground />
          <Buildings backdrop={!!shed && shed !== 'pods'} hide={shed ? NEAR_ROWS[shed] : []} />
          <group visible={shed !== 'panels' && shed !== 'cnc'}><Yard /><EastSide /></group>
          {/* A shed you cannot see from here is not drawn. */}
          <group visible={hall}><RollForming /><PanelLine /><HallStores /></group>
          <group visible={!shed || shed === 'precast'}><Precast /></group>
          <group visible={!shed || shed === 'pods'}><Pods /></group>
        </group>
        {!shed && names && <AreaNames />}
        {!shed && !names && <ShedPins onShed={onShed} />}
        {shed && step === null && !follow && <StepPins shed={shed} onStep={onStep} />}
        <Finish rich={rich} />
      </Canvas>
    </StageBoundary>
  )
}
