import { useMemo } from 'react'
import * as THREE from 'three'
import { BRAND_ASPECT, useBrandSign } from '../brandSign'
import { LINE_X, SLOT, slotY, world } from './clock'
import { box, Copies, cyl, mergeParts, Parts, range, type Part, type Spot } from './kit'
import { FLOOR_MAP, FLOOR_ROUGH, M } from './materials'
import { Forklift, Truck } from './people'
import { PIT } from './PanelLine'
import { block, corners, grid, HALL, open, outline, PLOT, PODS, room, shelves } from './plan'
import { WrappedPods } from './Pods'

/* Everything here is placed from the layout drawing, by its corners in metres. */

/* ---------- ground and floors ---------- */

const flat = (outer: THREE.Vector2[], holes: THREE.Vector2[][] = []) => {
  const shape = new THREE.Shape(outer)
  for (const hole of holes) shape.holes.push(new THREE.Path(hole))
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)
}

export function Ground() {
  const [site, hall, pods] = useMemo(() => {
    const pits = [SLOT.flipA, SLOT.flipB].map((slot) => outline(LINE_X - PIT.width / 2, slotY(slot) - PIT.length / 2, LINE_X + PIT.width / 2, slotY(slot) + PIT.length / 2))
    return [
      flat(outline(-140, -140, 430, 270), [outline(HALL.west, HALL.north, HALL.east, HALL.south)]),
      flat(outline(HALL.west, HALL.north, HALL.east, HALL.south), pits),
      flat(outline(PODS.west, PODS.north, PODS.east, PODS.south)),
    ]
  }, [])
  const floor = useMemo(() => new THREE.MeshStandardMaterial({ map: FLOOR_MAP, roughnessMap: FLOOR_ROUGH, roughness: 0.62, color: '#eef1f3' }), [])
  return (
    <>
      <mesh geometry={site} material={M.ground} receiveShadow />
      <mesh geometry={hall} material={floor} receiveShadow />
      <mesh geometry={pods} material={floor} position={[0, 0.012, 0]} receiveShadow />
      <Parts
        shadow={false}
        make={() => [
          block(-19, -60, -5, 190, 0.01, M.asphalt, 0, 0),
          ...range(24).map((i) => block(-12.1, -56 + i * 10, -11.9, -51 + i * 10, 0.014, M.white, 0, 0)),
          // Traffic lanes round the sheds
          block(0, 117.8, 113.5, 129.9, 0.008, M.asphalt, 0, 0), block(67.4, 26.4, 74.4, 117.8, 0.008, M.asphalt, 0, 0),
          block(74.4, 27.2, 96.6, 32, 0.008, M.asphalt, 0, 0), block(74.4, 98.2, 96.6, 103.4, 0.008, M.asphalt, 0, 0), block(74.4, 55.2, 96.6, 60.6, 0.008, M.asphalt, 0, 0), block(94.2, 60.6, 96.6, 98.2, 0.008, M.asphalt, 0, 0),
          block(16.4, 31, 25.2, 117.8, 0.008, M.asphalt, 0, 0), block(17, 4, 30, 31, 0.008, M.asphalt, 0, 0), block(30, 4, 113.5, 11.6, 0.008, M.asphalt, 0, 0),
          // Crane and walkway lines in the precast shed
          ...[53.25, 55.3].map((x) => block(x, 22, x + 0.1, 114, 0.006, M.line, 0, 0)),
          // Covered trenches: cables along the south side, services across the yard
          block(6.6, 116.7, 222, 117.7, 0.03, M.dark, 0, 0), block(6.6, 115.2, 7.6, 116.7, 0.03, M.dark, 0, 0), block(62.4, 35.5, 96.9, 36.5, 0.03, M.kerb, 0, 0),
        ]}
      />
      <Arrows />
    </>
  )
}

/** Every direction arrow on the drawing: x, y, heading in quarter turns from north, and size. */
const ROUTE: Array<[number, number, number, number]> = [
  ...[114.2, 99.4, 88.2, 77.1, 62.4].map((y): [number, number, number, number] => [68.9, y, 0, 1.45]),
  ...[58.1, 44.9, 36].map((y): [number, number, number, number] => [72.6, y, 0, 1.45]),
  ...([[71.6, 63], [78.9, 57.8], [86.2, 57.8], [94, 57.8], [85.4, 29.4], [95.1, 29.4], [65.6, 118.9]] as const).map(([x, y]): [number, number, number, number] => [x, y, 1, 1.45]),
  [77.1, 30.8, 0.77, 1.45], [60.2, 117.8, 2, 1.45],
  ...[88.6, 80.9, 72.9].map((x): [number, number, number, number] => [x, 100.7, 3, 1.45]),
  [28.9, 106.55, 3, 0.55], [25.6, 106.55, 3, 0.55], [23.7, 105.1, 3.5, 0.55], [23.7, 108, 2.5, 0.55], [23.3, 110.8, 2, 0.55], [23.3, 102.6, 0, 0.55],
]
function Arrows() {
  const shape = useMemo(() => {
    const s = new THREE.Shape([[-0.16, -1.2], [0.16, -1.2], [0.16, 0.3], [0.5, 0.3], [0, 1.2], [-0.5, 0.3], [-0.16, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)))
    return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2)
  }, [])
  const spots = useMemo(() => ROUTE.map(([x, y, q, s]): Spot => ({ p: world(x, y, 0.05), r: [0, (-q * Math.PI) / 2, 0], s: [s, 1, s] })), [])
  return <Copies g={shape} m={M.arrow} spots={spots} shadow={false} />
}

/* ---------- buildings ---------- */

const bays = range(17).map((i) => HALL.north + (i * (HALL.south - HALL.north)) / 16)

/** Steel frame and low walls. The roof and upper cladding are left off so the lines can be seen. */
const column = (x: number, y: number, h: number) => [block(x - 0.16, y - 0.16, x + 0.16, y + 0.16, h, M.column), block(x - 0.3, y - 0.3, x + 0.3, y + 0.3, 0.03, M.cast, 0, 0)]
const hallRow = (x: number) => () => [...bays.flatMap((y) => column(x, y, HALL.eave)), block(x - 0.1, HALL.north, x + 0.1, HALL.south, 0.36, M.column, HALL.eave)]
const podRow = (x: number) => () => [...range(13).flatMap((i) => column(x, PODS.north + (i * (PODS.south - PODS.north)) / 12, 5.4)), block(x - 0.09, PODS.north, x + 0.09, PODS.south, 0.28, M.column, 5.4)]
/** Column rows west to east. The one between you and the work is hidden. */
const COLUMN_ROWS = { hallWest: hallRow(HALL.west), hallMiddle: hallRow(HALL.middle), hallEast: hallRow(HALL.east), podWest: podRow(PODS.west), podMiddle: podRow(104.65), podEast: podRow(PODS.east) }
export type ColumnRow = keyof typeof COLUMN_ROWS

export function Buildings({ backdrop, hide }: { backdrop: boolean; hide: ColumnRow[] }) {
  const sign = useBrandSign()
  const signWidth = 4.4
  const signHeight = signWidth / BRAND_ASPECT
  return (
    <>
      {(Object.keys(COLUMN_ROWS) as ColumnRow[]).map((row) => <group key={row} visible={!hide.includes(row)}><Parts make={COLUMN_ROWS[row]} /></group>)}
      <Parts
        make={() => {
          const { west, middle, east, north, south, eave } = HALL
          return [
            ...[north, south].map((y) => block(west, y - 0.1, east, y + 0.1, 0.36, M.column, eave)),
            // Low walls with the sliding doors north and south, and the ramp opening by the racks
            ...[[north, 104.8], [108.3, south]].map(([a, b]) => block(west - 0.1, a, west + 0.1, b, 0.95, M.wall, 0, 0)),
            ...[north, south].flatMap((y) => [block(west, y - 0.1, 32.9, y + 0.1, 0.95, M.wall, 0, 0), block(43, y - 0.1, middle, y + 0.1, 0.95, M.wall, 0, 0)]),
            block(middle - 0.1, north, middle + 0.1, south, 0.95, M.wall, 0, 0),
            ...[PODS.north, PODS.south].map((y) => block(PODS.west, y - 0.09, PODS.east, y + 0.09, 0.28, M.column, 5.4)),
          ]
        }}
      />
      {/* Full wall between the two lines, shown when you are inside */}
      <group visible={backdrop}>
        <Parts
          make={() => [
            block(HALL.middle - 0.08, HALL.north, HALL.middle + 0.08, HALL.south, 7, M.wall, 0.95, 0),
            ...bays.slice(0, 16).map((y) => block(HALL.middle - 0.2, y + 2, HALL.middle + 0.2, y + 2.9, 1.9, M.grey)),
            block(HALL.middle - 0.42, 41, HALL.middle - 0.1, 114, 0.08, M.steel, 4.4, 0),
          ]}
        />
        {[49.55, 93.5].map((y) => <mesh key={y} material={sign} position={world(HALL.middle - 0.1, y, 5.15)} rotation={[0, -Math.PI / 2, 0]}><planeGeometry args={[signWidth, signHeight]} /></mesh>)}
      </group>
    </>
  )
}

/* ---------- storage and services ---------- */

const heap = (x: number, y: number, radius: number, height: number, m: THREE.Material): Part => {
  const [a, , b] = world(x, y)
  const g = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed()
  const p = g.attributes.position
  // Settle the dome into a loose cone.
  for (let i = 0; i < p.count; i += 1) {
    const h = p.getY(i)
    p.setY(i, h * h * 0.75 + h * 0.25 + (h > 0.05 ? Math.sin(p.getX(i) * 19 + p.getZ(i) * 23) * 0.025 : 0))
  }
  g.computeVertexNormals()
  return { g: g.scale(radius, height, radius * 0.82).translate(a, 0, b), m }
}
const bay = (x0: number, y0: number, x1: number, y1: number): Part[] => [
  block(x0, y0, x1, y0 + 0.3, 2, M.concrete), block(x0, y0, x0 + 0.3, y1, 2, M.concrete), block(x1 - 0.3, y0, x1, y1, 2, M.concrete),
]
const services = (): Part[] => {
  const tank = world(12.8, 94.4)
  const gate = (from: number, to: number) => [block(-0.3, from - 0.5, 0.3, from, 2.6, M.white), block(-0.3, to, 0.3, to + 0.5, 2.6, M.white)]
  return [
    // Boundary wall with the gates on the west road
    ...[[0, 3], [12.2, 119.9], [126.7, PLOT.south]].map(([a, b]) => block(-0.12, a, 0.12, b, 2, M.kerb, 0, 0)),
    ...gate(3, 12.2), ...gate(119.9, 126.7),
    // Expansion building with its platform, and the covers over the underground gas tanks
    ...room(0.1, 15.1, 15, 30, 5, M.wall), block(6.9, 12, 11.9, 15, 0.45, M.concrete), block(8, 15, 11, 15.12, 3, M.dark, 0, 0),
    ...[[26.4, 40.3], [40.7, 54.6]].flatMap(([a, b]) => [block(a, 0.7, b, 2.8, 0.05, M.cast, 0, 0), ...range(9).map((i) => block(a + 0.3 + i * 1.53, 0.85, a + 1.6 + i * 1.53, 2.65, 0.07, M.kerb, 0, 0)), ...[a + 3, b - 3].map((x) => { const [p, , q] = world(x, 1.75); return cyl(p, 0.6, q, 0.05, 1.2, M.safety, 'y', 0.05, 8) })]),
    // Pump room with its three pumps, water tank, electrical room and transformer
    ...open(0.1, 89.4, 8.6, 99.7, 1.2),
    ...[2.4, 3.9, 5.4].flatMap((x) => { const [a, , b] = world(x, 94.3); return [box(a, 0, b, 0.7, 0.18, 1.8, M.dark), cyl(a, 0.55, b - 0.2, 0.28, 0.9, M.cold, 'z', 0.28, 20), cyl(a, 0.55, b + 0.6, 0.34, 0.34, M.cast, 'z', 0.34, 20), cyl(a, 0.55, b, 0.09, 5.2, M.cold, 'z', 0.09, 10)] }),
    ...[91.4, 97].map((y) => { const [a, , b] = world(3.9, y); return cyl(a, 0.55, b, 0.11, 3.6, M.cold, 'x', 0.11, 10) }),
    cyl(tank[0], 2.6, tank[2], 3.4, 5.2, M.white, 'y', 3.4, 44), cyl(tank[0], 5.4, tank[2], 3.45, 0.6, M.white, 'y', 0.4, 44), ...range(4).map((i) => cyl(tank[0], 0.7 + i * 1.3, tank[2], 3.43, 0.06, M.grey, 'y', 3.43, 44)),
    ...room(2, 102.4, 6.2, 106.2, 2.8), ...room(0.2, 106.4, 8.6, 115.1, 3.8, M.kerb), ...range(3).map((i) => block(8.55, 107.6 + i * 2.5, 8.7, 109.2 + i * 2.5, 2.3, M.dark)),
    // Concrete supply
    ...room(66.43, 15.16, 74.43, 23.16, 4.2), block(69, 23.1, 71.8, 23.26, 3.2, M.dark),
    ...bay(76, 15.16, 88, 23.16), heap(82, 19.7, 5, 2.6, M.sand), ...bay(90.16, 15.16, 105.16, 24.16), heap(94.7, 20.1, 4.2, 2.4, M.gravel), heap(101, 19.9, 3.9, 2.7, M.gravel),
    block(62.54, 23.79, 67.54, 28.79, 2.4, M.cold, 0, 0.1), block(62.44, 23.69, 67.64, 28.89, 0.1, M.grey, 2.4),
    // Heating room beside the precast shed
    ...open(62.75, 58.4, 66.7, 66.4, 1.1),
    // Mock-up building, with its display strip beside the pod shed
    block(85.85, 36.5, 93.1, 45.8, 0.3, M.concrete), ...range(2).flatMap((i) => [block(86.1, 36.7, 92.9, 45.6, 2.9, M.white, 0.3 + i * 3.1), block(85.85, 36.5, 93.1, 45.8, 0.2, M.dark, 3.2 + i * 3.1), ...range(3).map((k) => block(86.02, 38 + k * 2.6, 86.12, 39.6 + k * 2.6, 1.5, M.glass, 1.2 + i * 3.1, 0))]),
    block(94.5, 39.8, 96.8, 52.8, 0.12, M.concrete, 0, 0),
    // General storage for pod materials
    block(85, 104.2, 95.75, 115.2, 0.06, M.kerb, 0, 0), ...range(3).flatMap((r) => [...range(4).map((c) => block(86 + c * 2.4, 105.4 + r * 3.3, 87.8 + c * 2.4, 107.2 + r * 3.3, 0.7 + ((r * 5 + c * 3) % 4) * 0.3, [M.board, M.tile, M.white, M.wood][(r + c) % 4], 0.18)), block(85.7, 105.2 + r * 3.3, 95.4, 107.4 + r * 3.3, 0.12, M.wood, 0.06, 0)]),
    // Running material: screws, cutting discs and MEP parts in shelving along the west wall
    block(27.05, 40.15, 29.9, 60.15, 0.05, M.concrete, 0, 0), ...shelves(27.2, 40.5, 28.1, 59.8, 3, [M.boxes, M.grey, M.cold, M.wood], M.orange), ...shelves(28.9, 40.5, 29.8, 59.8, 3, [M.grey, M.wood, M.safety, M.boxes], M.orange),
    // Reinforcement being tied beside the precast shed
    ...range(5).flatMap((i) => { const y = 37.57 + i * 3.2; return [block(62.91, y, 66.91, y + 2.7, 0.03, M.kerb, 0, 0), ...[0.5, 2.1].map((d) => block(63.1, y + d, 66.7, y + d + 0.1, 0.5, M.orange, 0, 0)), ...range(15).map((k) => block(63.3 + k * 0.23, y + 0.15, 63.33 + k * 0.23, y + 2.55, 0.03, M.rebar, 0.5, 0)), ...range(i === 2 ? 4 : 10).map((k) => block(63.2, y + 0.2 + k * 0.25, 66.6, y + 0.23 + k * 0.25, 0.03, M.rebar, 0.53, 0))] }),
  ]
}

/** The marked one-way loop: north, east past the slabs, down beside the pods and back west. */
const FORK_B: Array<[number, number]> = [[68.9, 112], [68.9, 70], [70, 62.6], [72.6, 58.6], [76, 57.8], [92, 57.8], [95.2, 60], [95.2, 97.6], [92, 100.7], [73, 100.7], [70, 103]]
const FORK_C: Array<[number, number]> = [[20.4, 112], [20.4, 60], [20.4, 36], [22.2, 33.6], [23.9, 37], [23.9, 62], [23.9, 110], [22.2, 113.6]]

const POD_X = [77.95, 81.45, 85.4, 88.9, 92.4]
const POD_Y = [68.64, 72.14, 75.64, 79.14, 82, 84.89, 88.39, 91.89, 95.37]
const FINISHED: Spot[] = [...POD_Y.flatMap((y) => POD_X.map((x): Spot => ({ p: world(x, y) }))), ...[42, 46.3, 50.6].map((y): Spot => ({ p: world(95.65, y, 0.12), r: [0, Math.PI / 2, 0], s: [0.8, 0.9, 0.8] }))]

/** A-frame for carrying walls upright, 3 metres long. */
const aFrame = (): Part[] => [
  ...[-0.42, 0.42].map((x) => box(x, 0, 0, 0.1, 0.12, 3, M.orange)),
  ...[-1.3, 0, 1.3].flatMap((z) => [box(0, 0, z, 0.94, 0.1, 0.1, M.orange), ...[-1, 1].map((s) => box(s * 0.15, 0.1, z, 0.07, 2.2, 0.08, M.orange, { rz: s * 0.09 }))]),
  box(0, 2.24, 0, 0.16, 0.08, 2.8, M.orange),
]

/** Outdoor storage. Repeated stock is drawn as copies of one pallet. */
export function Yard() {
  const sets = useMemo(() => {
    const stock = (m: THREE.Material, w: number, d: number, h: number, bands?: THREE.Material): Part[] =>
      mergeParts([box(0, 0, 0, w, 0.12, d, M.wood, { r: 0 }), box(0, 0.12, 0, w * 0.97, h, d * 0.97, m), ...(bands ? [-0.3, 0.3].map((s) => box(w * s, 0.12, 0, 0.05, h + 0.01, d * 0.98, bands, { r: 0 })) : [])])
    const slab = (up: number) => box(0, up, 0, 3, 0.2, 2.5, M.concrete)
    const bearers = (up: number) => [-1, 1].map((x) => box(x, up, 0, 0.12, 0.1, 2.5, M.wood, { r: 0 }))
    const cured = [79.92, 83.42, 86.92, 90.42, 93.92]
    return [
      // 80 pallets, each with six finished panels on edge
      { parts: mergeParts([box(0, 0, 0, 1, 0.12, 3, M.wood, { r: 0 }), ...range(6).map((i) => box(-0.4 + i * 0.16, 0.12, 0, 0.11, 2.3, 2.9, i % 2 ? M.drywall : M.board, { r: 0 })), ...[-1, 1].map((z) => box(0, 0.12, z, 1, 2.34, 0.05, M.dark, { r: 0 }))]), spots: grid(0.7, 60.95, 10, 8, 1.5, 3.5) },
      { parts: stock(M.wood, 1.7, 1.4, 1.2, M.white), spots: grid(1.9, 32, 7, 11, 2.05, 2.1) },
      // Boards: 27 bundles each, three high
      { parts: stock(M.board, 1.24, 2.5, 0.72, M.dark), spots: range(3).flatMap((l) => grid(26.25, 62.01, 3, 3, 1.5, 2.7, l * 0.86)) },
      { parts: stock(M.drywall, 1.24, 2.5, 0.72, M.cold), spots: range(3).flatMap((l) => grid(26.25, 78.55, 3, 3, 1.5, 2.7, l * 0.86)) },
      { parts: mergeParts(aFrame()), spots: grid(26.94, 92.21, 3, 4, 1.3, 3.5) },
      { parts: mergeParts([-1, 1].map((s) => box(s * 0.33, 0.14, 0, 0.12, 2, 2.7, M.board, { r: 0, rz: s * 0.09 }))), spots: grid(26.94, 92.21, 3, 2, 1.3, 3.5) },
      // Slabs: 18 curing, and 8 cured in the row to the north
      { parts: mergeParts([...bearers(0), slab(0.1)]), spots: [...grid(76.43, 37.65, 3, 6, 3.5, 3.1), ...cured.map((x): Spot => ({ p: world(x, 33.9) })), ...cured.slice(0, 3).map((x): Spot => ({ p: world(x, 33.9, 0.3) }))] },
      { parts: mergeParts([box(0, 0, 0, 1.2, 0.1, 2.4, M.wood, { r: 0 }), ...range(6).map((i) => box(-0.45 + i * 0.18, 0.1, 0, 0.1, 2.3, 2.4, i % 2 ? M.board : M.galv, { r: 0 }))]), spots: grid(77.1, 62.72, 12, 2, 1.45, 2.83) },
    ]
  }, [])
  return (
    <>
      <Parts make={services} />
      {sets.map(({ parts, spots }, i) => parts.map(({ g, m }, k) => <Copies key={`${i}-${k}`} g={g} m={m} spots={spots} />))}
      <WrappedPods spots={FINISHED} />
      <Forklift route={FORK_B} load="boards" />
      <Forklift route={FORK_B} start={0.5} />
      <Forklift route={FORK_C} start={0.2} load="boards" />
      <Truck at={[82, 124.2]} turn={Math.PI / 2} panels />
      <Truck at={[-8.5, 100]} />
    </>
  )
}
