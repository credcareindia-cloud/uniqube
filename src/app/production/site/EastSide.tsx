import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { world } from './clock'
import { cyl, Parts, range, type Part } from './kit'
import { M } from './materials'
import { block, corners, eastEdge, room } from './plan'

/**
 * The rest of the plot: existing sheds, offices, parking and gardens. Plain shapes only, in a
 * handful of draw calls, because the work happens on the other side.
 */

/** Flat shape or solid from plan corners. */
const solid = (list: Array<[number, number]>, height: number, m: THREE.Material, up = 0): Part => {
  const shape = new THREE.Shape(corners(list))
  // The extrusion gives the sides only, so the top is laid on separately.
  const g = mergeGeometries([new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }), new THREE.ShapeGeometry(shape).toNonIndexed().translate(0, 0, height)])!
  return { g: g.rotateX(-Math.PI / 2).translate(0, up, 0), m }
}
/** Shallow gable running north to south. */
const gable = (x0: number, x1: number, y0: number, y1: number, eave: number, rise: number, m: THREE.Material): Part => {
  const [a] = world(x0, 0)
  const [b] = world(x1, 0)
  const shape = new THREE.Shape([[a, eave], [b, eave], [(a + b) / 2, eave + rise]].map(([x, y]) => new THREE.Vector2(x, y)))
  return { g: new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false }).translate(0, 0, world(0, y0)[2]), m }
}
const disc = (x: number, y: number, r: number, m: THREE.Material, up: number): Part => { const [a, , b] = world(x, y); return cyl(a, up, b, r, 0.03, m, 'y', r, 28) }
const strip = (y0: number, y1: number, x0: (y: number) => number, x1: (y: number) => number, h: number, m: THREE.Material, up = 0) => solid([[x0(y0), y0], [x1(y0), y0], [x1(y1), y1], [x0(y1), y1]], h, m, up)

const BAYS = [[124.9, 149.3], [149.3, 173.3], [173.3, 197.7]]
const doors = [137.7, 161.1, 185.8, 209.4]

const sheds = (): Part[] => [
  // Existing covered shed, 72.8 by 100 metres in three bays
  block(124.9, 15.2, 197.7, 115.2, 8.6, M.wall, 0, 0),
  ...BAYS.map(([a, b]) => gable(a, b, 15, 115.4, 8.6, 1.9, M.grey)),
  ...BAYS.flatMap(([a, b]) => range(7).flatMap((i) => [0.28, 0.72].map((f) => { const x = a + (b - a) * f; return block(x - 1.1, 20 + i * 14, x + 1.1, 27 + i * 14, 0.06, M.glass, 9.72, 0) }))),
  ...doors.slice(0, 3).flatMap((x) => [15.14, 115.16].map((y) => block(x - 2.6, y, x + 2.6, y + 0.1, 5, M.dark, 0, 0))),
  // Covered shed under construction: frame only
  ...[197.9, 209.8, 221.7].flatMap((x) => range(11).map((i) => block(x - 0.18, 15.2 + i * 9.96, x + 0.18, 15.56 + i * 9.96, 8.6, M.column, 0, 0))),
  ...range(11).map((i) => block(197.9, 15.28 + i * 9.96, 221.7, 15.5 + i * 9.96, 0.4, M.column, 8.6, 0)), ...[197.9, 203.8, 209.8, 215.7, 221.7].map((x) => block(x - 0.1, 15.2, x + 0.1, 115.2, 0.26, M.column, 9, 0)),
  // Lean-to, canopy and gate houses along the north side
  ...room(124.9, 11.2, 153.4, 15.1, 4, M.wall), ...room(174.9, 12, 181.9, 15.1, 3.4), ...room(242, 6, 261, 9.8, 3.2), ...room(252.2, 14.3, 268.2, 19.6, 3.4), block(251, 13, 268.6, 20.9, 0.2, M.white, 4.1),
  ...room(131.6, 126.4, 137.6, 129.4, 3), ...room(149.5, 125.6, 163.2, 129.3, 3),
]

const lanes = (): Part[] => [
  // North driveway and service road, then the south road to the boundary
  block(113.5, 0.4, 124.6, 130, 0.008, M.asphalt, 0, 0), block(124.6, 0.4, 266, 13.4, 0.008, M.asphalt, 0, 0), block(222, 13.4, 236.4, 117.8, 0.008, M.asphalt, 0, 0), block(236.4, 13.4, 267.6, 28, 0.008, M.asphalt, 0, 0),
  strip(117.8, 130, () => 124.6, eastEdge, 0.008, M.asphalt), solid([[214.2, 6.8], [231.8, 0.5], [231.8, 13.4]], 0.02, M.dark),
  // Parking bays
  ...range(7).map((i) => block(233.4, 71.2 + i * 5, 236.4, 71.3 + i * 5, 0.02, M.white, 0, 0)), ...range(12).map((i) => block(222.1, 60 + i * 5, 225.9, 60.1 + i * 5, 0.02, M.white, 0, 0)), block(225.9, 60, 226, 115.2, 0.02, M.white, 0, 0),
  // Road outside the east gates
  strip(-60, 190, (y) => eastEdge(y) + 14.6, (y) => eastEdge(y) + 26, 0.01, M.asphalt),
]

const OFFICE: Array<[number, number]> = [[236.5, 115.7], [243.5, 115.7], [243.5, 112.7], [244.1, 112.7], [244.1, 107.3], [263.6, 107.3], [263.6, 115.7], [268.5, 115.7], [268.5, 124.2], [236.5, 124.2]]
const grounds = (): Part[] => [
  // Boundary, with two main entrances on the east road
  block(0, -0.12, 266, 0.12, 2, M.kerb, 0, 0), block(0, 130.14, 284.5, 130.38, 2, M.kerb, 0, 0),
  ...[[0, 2.6], [12.2, 15], [22, 26.2], [28.4, 130.26]].map(([a, b]) => strip(a, b, (y) => eastEdge(y) - 0.12, (y) => eastEdge(y) + 0.12, 2, M.kerb)),
  // Interlocking paving, water channel with three bridges, and lawns
  strip(28.2, 101.2, () => 236.5, (y) => eastEdge(y) - 0.2, 0.05, M.kerb), block(251.8, 28.5, 253.8, 101, 0.02, M.cold, 0.05, 0), ...[48, 66.7, 87.9].map((y) => block(250.8, y - 0.65, 255, y + 0.65, 0.2, M.white, 0.05)),
  ...([[245.4, 37.6, 2.9], [243.8, 41.2, 3.2], [246, 40, 2.2], [242.6, 90.3, 2.8], [245.2, 91.8, 2.3], [241.6, 94, 3.1], [271, 93, 5.2], [273.6, 88, 3.4], [270.4, 96.4, 3.2]] as Array<[number, number, number]>).map(([x, y, r]) => disc(x, y, r, M.lawn, 0.07)),
  solid([[260.4, 28.4], [269.4, 28.4], [272.4, 50.4], [270, 50.4], [267.4, 48], [265.8, 42], [262, 35.4]], 0.04, M.lawn, 0.05),
  ...[51.2, 54.6, 58.1].map((y) => disc(245.8, y, 1.2, M.white, 0.08)), disc(267, 72.3, 1.2, M.white, 0.08), disc(245.6, 72.6, 1.2, M.white, 0.08),
  // Offices, two floors, with parking, garage and mosque
  solid(OFFICE, 7.4, M.white), solid(OFFICE.map(([x, y]) => [x, y]), 0.3, M.dark, 7.4),
  ...[1.1, 4.7].flatMap((up) => [block(244.6, 107.22, 263.2, 107.32, 1.6, M.glass, up, 0), block(237.2, 124.16, 268, 124.28, 1.6, M.glass, up, 0), block(236.4, 116.4, 236.52, 123.6, 1.6, M.glass, up, 0)]),
  ...room(272.6, 114.4, 279.6, 123.5, 4.6), ...range(6).map((i) => { const x = 272.6 + (i % 3) * 3; const y = 101.6 + Math.floor(i / 3) * 9.4; return block(x, y, x + 0.2, y + 0.2, 2.8, M.column, 0, 0) }), block(272.3, 101.3, 278.9, 111.3, 0.14, M.grey, 2.8, 0),
]

export function EastSide() {
  return (
    <>
      <Parts make={sheds} />
      <Parts make={grounds} />
      <Parts make={lanes} shadow={false} />
    </>
  )
}
