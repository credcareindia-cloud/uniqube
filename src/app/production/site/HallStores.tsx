import { useMemo } from 'react'
import * as THREE from 'three'
import { world } from './clock'
import { box, Copies, cyl, mergeParts, Parts, range, type Part, type Spot } from './kit'
import { M } from './materials'
import { Crew, type Stand } from './people'
import { block, open, shelves } from './plan'

/** Racks, benches, the control room and guarding inside the panel hall. */
const stores = (): Part[] => [
  // Tool racks by the machines, screw rack beside the line
  ...shelves(30.2, 37, 31.5, 39.9, 3, [M.cold, M.grey, M.orange, M.dark]), ...shelves(44.35, 37, 45.7, 39.9, 3, [M.orange, M.dark, M.cold, M.grey]),
  ...shelves(30.2, 62.4, 31.5, 67.3, 3, [M.safety, M.grey, M.cold]),
  // MEP material rack: pipe and conduit on arms, fittings below
  ...shelves(30.2, 85.3, 31, 95.2, 1, [M.boxes, M.grey, M.cold]),
  ...range(6).map((i) => block(30.16, 85.4 + i * 1.93, 30.24, 85.5 + i * 1.93, 2.3, M.frame, 0, 0)),
  ...range(3).flatMap((l) => [...range(6).map((i) => block(30.2, 85.4 + i * 1.93, 30.95, 85.5 + i * 1.93, 0.06, M.frame, 0.95 + l * 0.45, 0)), ...range(5).map((i) => { const [x, , z] = world(30.35 + i * 0.13, 90.2); return cyl(x, 1.07 + l * 0.45, z, 0.05, 9, [M.waste, M.cold, M.conduit][l], 'z', 0.05, 8) })]),
  // MEP pre-cutting station
  ...range(3).flatMap((i) => {
    const y = 87.8 + i * 3.25
    const [x, , z] = world(45, y + 1.4)
    return [
      block(44.4, y, 45.6, y + 2.8, 0.06, M.steel, 0.84), ...[44.5, 45.45].flatMap((a) => [y + 0.1, y + 2.6].map((b) => block(a, b, a + 0.07, b + 0.07, 0.84, M.frame, 0, 0))),
      box(x - 0.1, 0.9, z, 0.46, 0.2, 0.4, M.orange), cyl(x - 0.05, 1.16, z, 0.17, 0.02, M.steel, 'z', 0.17, 20), box(x + 0.16, 1, z, 0.12, 0.34, 0.12, M.dark),
      ...range(4).map((k) => cyl(x - 0.35 + k * 0.1, 0.94, z - 0.2, 0.035, 2.2, [M.waste, M.cold, M.hot, M.conduit][k], 'z', 0.035, 8)),
    ]
  }),
  ...shelves(44.4, 97.6, 45.7, 102.4, 3, [M.grey, M.boxes, M.safety, M.dark]),
  // Control room: electrical cabinets on one side, operator desks on the other
  ...open(42.95, 61.15, 46.05, 69.15, 1.1),
  ...[61.7, 62.6, 63.5, 64.35, 65.45, 66.6, 67.8, 68.65].map((y) => block(43.1, y - 0.4, 43.8, y + 0.4, 2, M.grey)),
  ...[61.7, 62.6, 63.5, 64.35, 65.45, 66.6, 67.8, 68.65].flatMap((y) => [block(43.8, y - 0.02, 43.82, y + 0.02, 0.2, M.black, 1, 0), block(43.8, y + 0.18, 43.83, y + 0.24, 0.06, M.green, 1.65, 0)]),
  ...[61.8, 63.05, 64.3, 65.55].flatMap((y) => [block(45.3, y - 0.55, 45.9, y + 0.55, 0.05, M.white, 0.72), block(45.35, y - 0.5, 45.85, y - 0.45, 0.72, M.dark, 0, 0), block(45.72, y - 0.3, 45.76, y + 0.3, 0.38, M.black, 0.9, 0), block(44.75, y - 0.22, 45.15, y + 0.22, 0.48, M.dark)]),
  // Line leader's desk by the racking robot, and the ramp out to the yard
  ...open(30.65, 101.9, 33.8, 104.1, 1.1), block(30.85, 103.4, 32, 104, 0.74, M.white), block(32.1, 103.3, 32.8, 103.95, 1.1, M.grey), block(32.9, 103.4, 33.65, 103.95, 0.74, M.white),
  block(27.8, 104.95, 30.05, 108.15, 0.03, M.steel, 0, 0), ...[104.95, 108.05].map((y) => block(27.8, y, 30.05, y + 0.1, 0.04, M.hazard, 0, 0)),
]

/** Safety fence as drawn. The side you look over shows posts and a top rail only. */
const EAST_FENCE: Array<[number, number]> = [[35.2, 58.7], [42.75, 58.7], [42.75, 84.7], [41.6, 84.7], [41.6, 110.5], [38.1, 110.5], [38.1, 111.7], [33.4, 111.7]]
const WEST_FENCE: Array<[number, number]> = [[35.2, 58.7], [35.2, 71.45], [31.75, 71.45], [31.75, 76.5], [35.2, 76.5], [35.2, 84.7], [37.4, 84.7]]
const RACK_FENCE: Array<[number, number]> = [[37.4, 104.2], [30.6, 104.2], [30.6, 108.9], [31.75, 108.9], [33.4, 110.5], [33.4, 111.7]]
const HIGH = 2
const sides = (path: Array<[number, number]>) => path.slice(1).map((to, i) => [path[i], to])
const fence = (path: Array<[number, number]>): Part[] =>
  sides(path).flatMap(([a, b]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const turn = Math.atan2(b[0] - a[0], b[1] - a[1])
    const count = Math.max(1, Math.round(length / 1.9))
    const [mx, , mz] = world((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    return [
      ...range(count + 1).flatMap((i) => { const [x, , z] = world(a[0] + ((b[0] - a[0]) * i) / count, a[1] + ((b[1] - a[1]) * i) / count); return [box(x, 0, z, 0.06, HIGH, 0.06, M.safety, { r: 0 }), box(x, 0, z, 0.16, 0.015, 0.16, M.safety, { r: 0 })] }),
      box(mx, HIGH - 0.03, mz, 0.03, 0.03, length, M.black, { r: 0, ry: turn }), box(mx, 0.16, mz, 0.03, 0.03, length, M.black, { r: 0, ry: turn }),
    ]
  })
function meshLines(path: Array<[number, number]>) {
  const points: number[] = []
  for (const [a, b] of sides(path)) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const at = (d: number, up: number) => world(a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length, up)
    for (let d = 0; d <= length; d += 0.15) points.push(...at(d, 0.18), ...at(d, HIGH))
    for (let up = 0.18; up <= HIGH; up += 0.15) points.push(...at(0, up), ...at(length, up))
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
}

/** Operator screens at the places shown: plan x, y and the way they face. */
const TERMINALS: Array<[number, number, number]> = [[41, 58.2, 0], [32.4, 76.9, 0], [36.7, 88.4, -1], [36.7, 92.1, -1], [36.7, 95.9, -1], [36.7, 100, -1], [31.4, 109.3, -1], [32.8, 111.4, -1]]
const POST = mergeParts([box(0, 0, 0, 0.4, 0.03, 0.4, M.cast), box(0, 0.03, 0, 0.09, 1.02, 0.09, M.dark), box(0, 1.02, 0.02, 0.56, 0.4, 0.07, M.black, { rx: -0.35 }), cyl(0.34, 1.12, 0.03, 0.035, 0.05, M.red, 'z')])
const FACE = new THREE.PlaneGeometry(0.48, 0.32).rotateX(-0.35).translate(0, 1.232, 0.06)

const CREW: Stand[] = [
  { p: world(44, 89), turn: Math.PI / 2, reach: true }, { p: world(44, 95.6), turn: Math.PI / 2, reach: true },
  { p: world(44.9, 62.9), turn: Math.PI / 2 }, { p: world(32, 65), turn: -Math.PI / 2, reach: true }, { p: world(32.2, 102.9), turn: 0, reach: true },
]

export function HallStores() {
  const lines = useMemo(() => meshLines(EAST_FENCE), [])
  const spots = useMemo(() => TERMINALS.map(([x, y, q]): Spot => ({ p: world(x, y), r: [0, (q * Math.PI) / 2, 0] })), [])
  return (
    <>
      <Parts make={stores} />
      <Parts make={() => [...fence(EAST_FENCE), ...fence(WEST_FENCE), ...fence(RACK_FENCE)]} />
      <lineSegments geometry={lines} material={M.wire} />
      {POST.map(({ g, m }, i) => <Copies key={i} g={g} m={m} spots={spots} />)}
      <Copies g={FACE} m={M.screen} spots={spots} shadow={false} />
      <Crew at={CREW} />
    </>
  )
}
