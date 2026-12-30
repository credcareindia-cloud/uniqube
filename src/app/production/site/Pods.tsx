import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { clocks, span, world } from './clock'
import { box, Copies, cyl, limb, mergeParts, Parts, range, type Part, type Spot } from './kit'
import { M } from './materials'
import { Crew, type Stand } from './people'

/** Four pods across and 25 rows, five rows to a phase, as on the plan. */
const COLS = [99.17, 102.67, 106.62, 110.12]
const ROW = 3.5
const rowY = (row: number) => 29.47 + row * ROW
const POD = { w: 3, d: 2.5, h: 2.5 }

const floorBase = (): Part[] => [box(0, 0.12, 0, POD.w, 0.14, POD.d, M.concrete), ...[-1.1, 1.1].map((x) => box(x, 0, 0, 0.14, 0.12, POD.d, M.wood))]
const membrane = (): Part[] => [box(0, 0.26, 0, POD.w - 0.1, 0.01, POD.d - 0.1, M.membrane, { r: 0 })]
/** Tiles with grout gaps, in one shape. */
const floorTiles = (): Part[] => range(5).flatMap((i) => range(4).map((k) => box(-1.14 + i * 0.57, 0.262, -0.88 + k * 0.587, 0.55, 0.012, 0.567, M.tile, { r: 0 })))
/** Three sides, with the door side open to the aisle. */
const studs = (): Part[] => [
  ...range(8).map((i) => box(-1.45 + i * 0.414, 0.26, -1.2, 0.045, POD.h, 0.09, M.galv, { r: 0 })),
  ...[-1.45, 1.45].flatMap((x) => range(6).map((i) => box(x, 0.26, -1.2 + i * 0.48, 0.09, POD.h, 0.045, M.galv, { r: 0 }))),
  ...[0.26, 0.26 + POD.h - 0.04].flatMap((y) => [box(0, y, -1.2, 2.98, 0.04, 0.09, M.galv, { r: 0 }), ...[-1.45, 1.45].map((x) => box(x, y, 0, 0.09, 0.04, 2.45, M.galv, { r: 0 }))]),
]
const walls = (): Part[] => [
  box(0, 0.26, -1.2, 3, POD.h, 0.1, M.drywall, { r: 0 }),
  ...[-1.45, 1.45].map((x) => box(x, 0.26, 0, 0.1, POD.h, 2.5, M.drywall, { r: 0 })),
  box(-1, 0.26, 1.2, 0.9, POD.h, 0.1, M.drywall, { r: 0 }),
  box(0.95, 0.26, 1.2, 1, POD.h, 0.1, M.drywall, { r: 0 }),
  box(0, 2.36, 1.2, 1, 0.4, 0.1, M.drywall, { r: 0 }),
]
const wallTiles = (rows: number): Part[] =>
  range(rows).flatMap((r) => [
    ...range(5).map((i) => box(-1.12 + i * 0.56, 0.28 + r * 0.4, -1.142, 0.54, 0.385, 0.012, M.tile, { r: 0 })),
    ...[-1.392, 1.392].flatMap((x) => range(4).map((i) => box(x, 0.28 + r * 0.4, -0.84 + i * 0.56, 0.012, 0.385, 0.54, M.tile, { r: 0 }))),
  ])
const fixtures = (): Part[] => [
  // Toilet, vanity, mirror, shower glass and head
  box(-0.95, 0.27, -0.78, 0.36, 0.38, 0.52, M.porcelain, { r: 0.09 }), box(-0.95, 0.62, -1.04, 0.38, 0.4, 0.16, M.porcelain, { r: 0.04 }),
  box(0, 0.55, -0.9, 0.9, 0.42, 0.44, M.wood, { r: 0.01 }), box(0, 0.97, -0.9, 0.94, 0.07, 0.48, M.porcelain, { r: 0.02 }), box(0, 1.4, -1.125, 0.8, 0.8, 0.02, M.mirror, { r: 0 }),
  cyl(0, 1.12, -1.05, 0.02, 0.24, M.steel, 'y', 0.02, 8),
  box(0.62, 0.27, -0.55, 0.02, 1.9, 1.1, M.mirror, { r: 0 }), cyl(1.05, 2.2, -0.75, 0.13, 0.02, M.steel, 'y', 0.13, 20), limb([1.05, 1.1, -1.1], [1.05, 2.25, -1.1], 0.014, M.steel, 6),
]
const wrapped = (): Part[] => [box(0, 0.1, 0, POD.w + 0.12, POD.h + 0.4, POD.d + 0.12, M.wrap, { r: 0.05 }), ...[-0.8, 0.8].map((x) => box(x, 0.1, 0, 0.04, POD.h + 0.42, POD.d + 0.14, M.orange, { r: 0 })), box(-1.2, 1.4, 1.32, 0.4, 0.3, 0.01, M.white, { r: 0 })]
const cover = (): Part[] => [box(0, 0.26 + POD.h, 0, 3, 0.08, 2.5, M.white, { r: 0.01 })]

/** What each layer looks like, and which rows have it. */
const LAYERS: Array<{ make: () => Part[]; rows: [from: number, to: number] }> = [
  { make: floorBase, rows: [0, 21] },
  { make: membrane, rows: [2, 3] },
  { make: floorTiles, rows: [4, 21] },
  { make: studs, rows: [5, 7] },
  { make: walls, rows: [8, 21] },
  { make: () => wallTiles(3), rows: [11, 12] },
  { make: () => wallTiles(6), rows: [13, 21] },
  { make: fixtures, rows: [16, 20] },
  { make: cover, rows: [21, 21] },
  { make: wrapped, rows: [22, 24] },
]

const at = (from: number, to: number): Spot[] => range(to - from + 1).flatMap((i) => COLS.map((x): Spot => ({ p: world(x, rowY(from + i)) })))

/** Wrapped pods also stand in the finished pods yard. */
export function WrappedPods({ spots }: { spots: Spot[] }) {
  const parts = useMemo(() => mergeParts(wrapped()), [])
  return <>{parts.map(({ g, m }, i) => <Copies key={i} g={g} m={m} spots={spots} />)}</>
}

const CREW: Stand[] = range(25).flatMap((row): Stand[] => {
  if (row % 5 === 4 || row > 21) return []
  const x = COLS[(row * 3) % 4] + (row % 2 ? 0.7 : -0.6)
  const z = rowY(row) + (row < 5 ? 0.2 : 1.85)
  return [{ p: world(x, z, row < 5 ? 0.27 : 0), turn: row < 5 ? row : Math.PI, reach: row % 3 !== 0 }]
})

export function Pods() {
  const moving = useRef<THREE.Group>(null)
  const sets = useMemo(() => LAYERS.map(({ make, rows }) => ({ parts: mergeParts(make()), spots: at(...rows) })), [])
  useFrame(() => {
    // Every row moves up one place at the end of a cycle, which is what the next cycle starts from.
    if (moving.current) moving.current.position.z = span(clocks.pods.u, 0.84, 1) * ROW
  })
  return (
    <>
      <group ref={moving}>{sets.map(({ parts, spots }, i) => parts.map(({ g, m }, k) => <Copies key={`${i}-${k}`} g={g} m={m} spots={spots} />))}</group>
      {/* Skate rails and work benches down the middle */}
      <Parts
        make={() => [
          ...COLS.flatMap((x) => [-1.1, 1.1].map((s) => { const [a, , z] = world(x + s, 71.5); return box(a, 0, z, 0.07, 0.03, 88, M.steel, { r: 0 }) })),
          ...range(9).map((i) => { const [a, , z] = world(104.65, 32 + i * 9.4); return box(a, 0, z, 0.55, 0.85, 1.3, M.dark) }),
          ...range(9).map((i) => { const [a, , z] = world(104.65, 32 + i * 9.4); return box(a, 0.85, z, 0.45, 0.25, 0.9, [M.tile, M.board, M.boxes][i % 3]) }),
        ]}
      />
      <Crew at={CREW} />
    </>
  )
}
