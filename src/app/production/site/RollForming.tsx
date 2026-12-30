import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { clocks, sim, span, world } from './clock'
import { box, Copies, cyl, mergeParts, Parts, range, Terminal, type Part, type Spot } from './kit'
import { M } from './materials'
import { Crew, type Stand } from './people'

/** Coil lying on its side with the bore showing. */
const coil = (radius: number, width: number): Part[] => {
  const ring = new THREE.Shape().absarc(0, 0, radius, 0, Math.PI * 2, false)
  ring.holes.push(new THREE.Path().absarc(0, 0, radius * 0.42, 0, Math.PI * 2, true))
  const g = new THREE.ExtrudeGeometry(ring, { depth: width, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 40 })
  return [
    { g: g.translate(0, 0, -width / 2).rotateY(Math.PI / 2), m: M.steel },
    ...[0, 1, 2].map((i) => {
      const a = i * 2.1 + 0.5
      return box(Math.cos(0) * 0, Math.sin(a) * radius - 0.02, Math.cos(a) * radius, width + 0.03, 0.04, 0.05, M.cast, { r: 0 })
    }),
  ]
}

type Former = { at: [number, number]; stands: number; length: number; colour: THREE.Material; section: [number, number]; runout: number }
/** Both machines run north to south, as on the plan. */
const FORMERS: Former[] = [
  { at: [31.8, 17.55], stands: 9, length: 5.5, colour: M.teal, section: [0.1, 0.05], runout: 7 },
  { at: [35.3, 19], stands: 10, length: 6.4, colour: M.grey, section: [0.3, 0.09], runout: 6 },
]

function RollFormer({ at, stands, length, colour, section, runout, phase }: Former & { phase: number }) {
  const reel = useRef<THREE.Group>(null)
  const piece = useRef<THREE.Mesh>(null)
  const start = 3.1
  const end = start + length
  const cut = 3
  useFrame((_, delta) => {
    const { u, speed } = clocks.cnc
    const v = (u + phase) % 1
    if (reel.current && !sim.paused && v < 0.8) reel.current.rotation.x += Math.min(delta, 0.1) * Math.min(3, speed) * 0.5
    if (!piece.current) return
    // Grows out of the last stand, is sheared, then rolls to the stack.
    const out = Math.max(0.02, (Math.min(v, 0.8) / 0.8) * cut)
    const slide = span(v, 0.82, 0.96)
    piece.current.scale.z = out
    piece.current.position.z = end + 0.5 + out / 2 + slide * (runout - cut - 0.3)
    piece.current.position.x = slide * slide * 0.9
  })
  return (
    <group position={world(at[0], at[1])}>
      <Parts make={() => [box(-0.55, 0, 0, 0.3, 1.3, 0.6, colour), box(-0.1, 0, 0, 1.2, 0.14, 1.4, colour), cyl(-0.2, 1.12, 0, 0.09, 0.8, M.cast, 'x')]} />
      <group ref={reel} position={[0.05, 1.12, 0]}><Parts make={() => coil(0.78, 0.34)} /></group>
      <Parts
        make={() => [
          // Strip feeding in, leveller, bed, stands and shear
          box(0, 1, (0.7 + start) / 2, 0.32, 0.012, start - 0.4, M.steel, { r: 0 }),
          box(0, 0, 2.2, 0.9, 0.86, 1, colour, { r: 0.04 }),
          box(0, 1.16, 2.2, 0.9, 0.34, 1, colour, { r: 0.04 }),
          ...range(3).map((i) => cyl(0, 1.09, 1.9 + i * 0.3, 0.07, 0.7, M.steel, 'x', 0.07, 16)),
          box(0, 0, start + length / 2, 1.2, 0.66, length, colour, { r: 0.04 }),
          box(0, 0.66, start + length / 2, 1.24, 0.05, length + 0.04, M.dark),
          box(0.62, 0.2, start + length / 2, 0.03, 0.12, length - 0.4, M.orange),
          ...range(stands).flatMap((i) => {
            const z = start + 0.4 + (i * (length - 0.8)) / (stands - 1)
            return [
              box(-0.44, 0.7, z, 0.14, 0.82, 0.2, M.dark), box(0.44, 0.7, z, 0.14, 0.82, 0.2, M.dark), box(0, 1.46, z, 1.04, 0.1, 0.24, M.dark),
              cyl(0, 0.89, z, 0.11, 0.7, M.steel, 'x', 0.11, 18), cyl(0, 1.14, z, 0.11, 0.7, M.steel, 'x', 0.11, 18),
              cyl(-0.4, 1.6, z, 0.028, 0.2, M.steel, 'y', 0.028, 8), cyl(0.4, 1.6, z, 0.028, 0.2, M.steel, 'y', 0.028, 8),
            ]
          }),
          box(0, 0, end + 0.22, 1.1, 1.75, 0.4, M.orange, { r: 0.05 }),
          box(0, 0.95, end + 0.215, 0.5, 0.24, 0.42, M.black, { r: 0 }),
          cyl(0, 1.95, end + 0.22, 0.12, 0.4, M.cast),
          // Hydraulic unit and control desk
          box(1.5, 0, start + 1.5, 0.8, 0.8, 1.3, M.grey),
          cyl(1.5, 0.98, start + 1.3, 0.17, 0.5, M.cold, 'z'),
          // Run-out table and finished stack
          box(-0.32, 0.72, end + 0.5 + runout / 2, 0.08, 0.14, runout, M.frame), box(0.32, 0.72, end + 0.5 + runout / 2, 0.08, 0.14, runout, M.frame),
          ...range(Math.floor(runout / 0.4)).map((i) => cyl(0, 0.86, end + 0.7 + i * 0.4, 0.04, 0.58, M.steel, 'x', 0.04, 12)),
          ...range(4).flatMap((i) => [-0.32, 0.32].map((x) => box(x, 0, end + 0.8 + (i * (runout - 0.6)) / 3, 0.08, 0.72, 0.08, M.frame))),
          ...[1, 2.6].map((z) => box(1.25, 0, end + 1.6 + z, 1, 0.1, 0.12, M.wood)),
          ...range(5).flatMap((row) => range(section[0] > 0.2 ? 3 : 7).map((i) => box(0.85 + i * (section[0] + 0.02), 0.1 + row * (section[1] + 0.012), end + 3.4, section[0], section[1], cut, M.galv, { r: 0 }))),
        ]}
      />
      <mesh ref={piece} material={M.galv} position={[0, 0.94, end + 0.5]} castShadow><boxGeometry args={[section[0], section[1], 1]} /></mesh>
      <Terminal at={[1.35, start + length - 0.6]} turn={Math.PI / 2} />
    </group>
  )
}

/** 36 coil places in two rows on cradles, along the east side of the hall. */
const COILS: Spot[] = range(18).flatMap((i) => [44.1, 45.25].map((x): Spot => ({ p: world(x, 16.25 + i * 1.1, 0.62), r: [i * 0.7, 0, 0] })))
const CREW: Stand[] = [
  { p: world(33.9, 25), turn: -Math.PI / 2, reach: true },
  { p: world(37.4, 27.6), turn: -Math.PI / 2, reach: true },
  { p: world(33.4, 34.4), turn: 0.6 },
  { p: world(42.4, 22), turn: Math.PI / 2 },
]

export function RollForming() {
  const store = useMemo(() => mergeParts(coil(0.51, 0.95)), [])
  return (
    <>
      {FORMERS.map((row, i) => <RollFormer key={i} {...row} phase={i * 0.45} />)}
      {store.map(({ g, m }, i) => <Copies key={i} g={g} m={m} spots={COILS} />)}
      <Parts make={() => [43.72, 44.48, 44.87, 45.63].map((x) => { const [a, , c] = world(x, 25.6); return box(a, 0, c, 0.12, 0.22, 19.8, M.frame) })} />
      <Crew at={CREW} />
    </>
  )
}
