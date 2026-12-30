import * as THREE from 'three'
import { ORIGIN, world } from './clock'
import { box, range, type Part, type Spot } from './kit'
import { M } from './materials'

/* Shared by everything placed straight from the layout drawing, by its corners in metres. */

export const HALL = { west: 30.05, middle: 46.17, east: 62.2, north: 15.2, south: 115.2, eave: 8 }
export const PODS = { west: 96.9, east: 111.9, north: 27, south: 115.2 }
/** The east boundary leans: this is its x at the north and south ends. */
export const PLOT = { south: 130.26, eastNorth: 266, eastSouth: 284.5 }
export const eastEdge = (y: number) => PLOT.eastNorth + ((PLOT.eastSouth - PLOT.eastNorth) * y) / PLOT.south

/** Box between two plan corners. */
export const block = (x0: number, y0: number, x1: number, y1: number, height: number, m: THREE.Material, up = 0, r = 0.02): Part => {
  const [x, , z] = world((x0 + x1) / 2, (y0 + y1) / 2)
  return box(x, up, z, x1 - x0, height, y1 - y0, m, { r })
}
export const outline = (x0: number, y0: number, x1: number, y1: number) => corners([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
export const corners = (list: Array<[number, number]>) => list.map(([x, y]) => new THREE.Vector2(x - ORIGIN.x, ORIGIN.y - y))

/** Building with a flat roof. */
export const room = (x0: number, y0: number, x1: number, y1: number, h: number, m: THREE.Material = M.white): Part[] => [
  block(x0, y0, x1, y1, h, m), block(x0 - 0.15, y0 - 0.15, x1 + 0.15, y1 + 0.15, 0.18, M.dark, h),
]
/** Walls cut low, so what stands inside can be seen. */
export const open = (x0: number, y0: number, x1: number, y1: number, h = 1, m: THREE.Material = M.white): Part[] => [
  block(x0, y0, x1, y0 + 0.12, h, m, 0, 0), block(x0, y1 - 0.12, x1, y1, h, m, 0, 0), block(x0, y0, x0 + 0.12, y1, h, m, 0, 0), block(x1 - 0.12, y0, x1, y1, h, m, 0, 0),
]
/** Shelving along y, with filled bins on each level. */
export const shelves = (x0: number, y0: number, x1: number, y1: number, levels: number, colours: THREE.Material[], frame: THREE.Material = M.frame): Part[] => {
  const bays = Math.max(1, Math.round((y1 - y0) / 2.2))
  const top = 0.25 + levels * 0.62
  const bins = Math.max(2, Math.round((y1 - y0) / 0.55))
  const step = (y1 - y0 - 0.2) / bins
  return [
    ...range(bays + 1).flatMap((i) => [x0, x1 - 0.07].map((x) => { const y = y0 + ((y1 - y0 - 0.07) * i) / bays; return block(x, y, x + 0.07, y + 0.07, top, frame, 0, 0) })),
    ...range(levels).flatMap((l) => [
      block(x0, y0, x1, y1, 0.04, frame, 0.2 + l * 0.62, 0),
      ...range(bins).filter((i) => (i * 7 + l * 5) % 6 !== 0).map((i) => { const y = y0 + 0.1 + i * step; return block(x0 + 0.08, y + 0.04, x1 - 0.08, y + step - 0.04, 0.24 + ((i * 3 + l) % 3) * 0.08, colours[(i + l * 2) % colours.length], 0.24 + l * 0.62, 0) }),
    ]),
  ]
}

/** One spot per place in a grid, counted from the middle of the first. */
export const grid = (x0: number, y0: number, cols: number, rows: number, dx: number, dy: number, up = 0): Spot[] =>
  range(rows).flatMap((r) => range(cols).map((c): Spot => ({ p: world(x0 + c * dx, y0 + r * dy, up) })))

/** Names as written on the drawing, with their place and label height. */
export const AREAS: Array<[name: string, x: number, y: number, up: number]> = [
  ['Underground gas tank', 40.5, 1.8, 1],
  ['Expansion 03', 7.5, 22, 6],
  ['Packing and material storage', 8, 42.5, 2.4],
  ['Finished panel pallets, 80', 7.4, 73, 3.4],
  ['Pump room', 4.3, 94.5, 3],
  ['Transformer', 4.3, 110.8, 5],
  ['Running material storage', 28.5, 50, 4],
  ['Cement board, 27 bundles', 27.7, 64.7, 4],
  ['Gypsum board, 27 bundles', 27.7, 81.2, 4],
  ['A-frame storage', 28.2, 97.5, 4],
  ['Cement store, 100 t', 70.4, 19, 6],
  ['Sand bay, 300 m³', 82, 19, 4.2],
  ['Aggregate bay, 400 m³', 97.6, 19.6, 4.2],
  ['Water tank, 50 m³', 65, 26.3, 4],
  ['Rebar assembly', 64.9, 45.3, 2],
  ['Curing area, 18 slabs', 79.9, 45.4, 2],
  ['Cured slabs, 8', 86.9, 33.9, 2.4],
  ['Mock-up', 89.5, 41, 8],
  ['Finished pods', 85.2, 82, 4.6],
  ['General storage, pods', 90.4, 109.7, 3],
  ['Existing covered shed', 161, 65, 13],
  ['Covered shed, under construction', 209.8, 65, 11],
  ['Offices', 252.5, 118, 10],
]
