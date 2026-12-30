import * as THREE from 'three'
import * as WEBIFC from 'web-ifc'
import { GeometryEngine } from '@thatopen/fragments'
import { levelBase, polygonArea, roofPlacement, sub, unit, wallEnds, wallLength, wallsOn, type Beam, type Column, type Design, type Item, type Pt, type Roof, type Slab, type Wall } from './model'
import { STUD } from './framing'

/**
 * Solids come from That Open's geometry engine (web-ifc underneath), the same one that later reads the
 * exported IFC. three.js is y-up, so plan (x, y) becomes world (x, height, -y), in metres.
 */
export const WASM_PATH = `${import.meta.env.BASE_URL}web-ifc-0.0.72/`

let loading: Promise<GeometryEngine> | null = null
export function loadEngine(): Promise<GeometryEngine> {
  loading ??= (async () => {
    const api = new WEBIFC.IfcAPI()
    api.SetWasmPath(WASM_PATH, true)
    await api.Init(undefined, true)
    return new GeometryEngine(api)
  })().catch((error) => {
    loading = null
    throw error
  })
  return loading
}

const M = 0.001

function signedArea(points: Pt[]) {
  return points.reduce((sum, p, i) => sum + p[0] * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * p[1], 0) / 2
}

/**
 * The engine needs every loop closed, the outline anticlockwise and holes clockwise.
 * Any other order gives solids with the wrong volume and inside-out faces.
 */
function loop(points: Pt[], clockwise = false): number[] {
  const ordered = signedArea(points) > 0 === !clockwise ? points : [...points].reverse()
  return [...ordered, ordered[0]].flatMap(([x, y]) => [x * M, y * M, 0])
}

function extrude(engine: GeometryEngine, outline: Pt[], length: number, holes: Pt[][] = []) {
  const geometry = new THREE.BufferGeometry()
  engine.getExtrusion(geometry, { profilePoints: loop(outline), profileHoles: holes.map((hole) => loop(hole, true)), direction: [0, 0, 1], length: length * M, cap: true })
  return geometry
}

function wallGeometry(engine: GeometryEngine, wall: Wall, walls: Wall[]) {
  const ends = wallEnds(wall, walls)
  const { length, half } = ends
  const height = wall.height
  // Elevation outline: doors are notches, windows are holes.
  const outline: Pt[] = [[0, 0]]
  const holes: Pt[][] = []
  for (const row of [...wall.openings].sort((x, y) => x.at - y.at)) {
    const x0 = row.at - row.width / 2
    const x1 = row.at + row.width / 2
    if (row.sill <= 0) outline.push([x0, 0], [x0, row.height], [x1, row.height], [x1, 0])
    else holes.push([[x0, row.sill], [x1, row.sill], [x1, row.sill + row.height], [x0, row.sill + row.height]])
  }
  outline.push([length, 0], [length, height], [0, height])
  const geometry = extrude(engine, outline, half * 2, holes)
  geometry.translate(0, 0, -half * M)
  // Slide the two end faces so corners meet. z is the wall's right-hand side in world space.
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const right = position.getZ(i) > 0
    const x = position.getX(i)
    if (Math.abs(x) < 1e-5) position.setX(i, (right ? ends.startR : ends.startL) * M)
    else if (Math.abs(x - length * M) < 1e-5) position.setX(i, (right ? ends.endR : ends.endL) * M)
  }
  geometry.computeVertexNormals()
  geometry.applyMatrix4(alongPlan(wall.a, wall.b))
  return geometry
}

/** Local x along a to b, y up, z to the right-hand side. */
export function alongPlan(a: Pt, b: Pt, base = 0) {
  const d = unit(sub(b, a))
  return new THREE.Matrix4().makeRotationY(Math.atan2(d[1], d[0])).setPosition(a[0] * M, base * M, -a[1] * M)
}

/** Extrusions grow along +z; this stands them up so they grow along +y with plan y pointing to -z. */
const STAND = new THREE.Matrix4().makeRotationX(-Math.PI / 2)

function slabGeometry(engine: GeometryEngine, slab: Slab) {
  return extrude(engine, slab.points, slab.thickness).applyMatrix4(STAND).translate(0, -slab.thickness * M, 0)
}

function columnGeometry(engine: GeometryEngine, column: Column) {
  const [x, y] = column.at
  const w = column.width / 2
  const d = column.depth / 2
  return extrude(engine, [[x - w, y - d], [x + w, y - d], [x + w, y + d], [x - w, y + d]], column.height).applyMatrix4(STAND)
}

function beamGeometry(engine: GeometryEngine, beam: Beam) {
  const w = beam.width / 2
  const length = wallLength(beam)
  // Plan outline of a straight beam, then lifted to its soffit.
  return extrude(engine, [[0, -w], [length, -w], [length, w], [0, w]], beam.depth)
    .applyMatrix4(STAND)
    .applyMatrix4(alongPlan(beam.a, beam.b, beam.top - beam.depth))
}

function roofGeometry(engine: GeometryEngine, roof: Roof) {
  const { section, run, origin, axis, across } = roofPlacement(roof)
  const place = new THREE.Matrix4()
    .makeBasis(new THREE.Vector3(across[0], 0, -across[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(axis[0], 0, -axis[1]))
    .setPosition(origin[0] * M, roof.base * M, -origin[1] * M)
  return extrude(engine, section, run).applyMatrix4(place)
}

function build(engine: GeometryEngine, item: Item, walls: Wall[]) {
  if (item.kind === 'wall') return wallLength(item) < 20 ? null : wallGeometry(engine, item, walls)
  if (item.kind === 'slab') return polygonArea(item.points) < 100 ? null : slabGeometry(engine, item)
  if (item.kind === 'column') return columnGeometry(engine, item)
  if (item.kind === 'beam') return wallLength(item) < 20 ? null : beamGeometry(engine, item)
  return Math.abs((item.b[0] - item.a[0]) * (item.b[1] - item.a[1])) < 100 ? null : roofGeometry(engine, item)
}

export type Solid = { item: Item; base: number; geometry: THREE.BufferGeometry; edges: THREE.BufferGeometry }

/** Keeps one solid per element and rebuilds only the elements that changed. */
export class SolidCache {
  private known = new Map<string, { key: string; geometry: THREE.BufferGeometry; edges: THREE.BufferGeometry }>()

  update(engine: GeometryEngine, design: Design): Solid[] {
    const solids: Solid[] = []
    const seen = new Set<string>()
    const byLevel = new Map(design.levels.map((level) => [level.id, { base: levelBase(design, level.id), walls: wallsOn(design, level.id) }]))
    for (const item of design.items) {
      const level = byLevel.get(item.level)
      if (!level) continue
      const key = JSON.stringify(item.kind === 'wall' ? [item, wallEnds(item, level.walls)] : item)
      let entry = this.known.get(item.id)
      if (entry?.key !== key) {
        this.drop(item.id)
        entry = undefined
        try {
          const geometry = build(engine, item, level.walls)
          if (geometry) {
            entry = { key, geometry, edges: new THREE.EdgesGeometry(geometry, 25) }
            this.known.set(item.id, entry)
          }
        } catch (error) {
          console.error(`Could not build ${item.kind} ${item.id}`, error)
        }
      }
      if (!entry) continue
      seen.add(item.id)
      solids.push({ item, base: level.base * M, geometry: entry.geometry, edges: entry.edges })
    }
    for (const id of [...this.known.keys()]) if (!seen.has(id)) this.drop(id)
    return solids
  }

  private drop(id: string) {
    const entry = this.known.get(id)
    entry?.geometry.dispose()
    entry?.edges.dispose()
    this.known.delete(id)
  }

  clear() {
    for (const id of [...this.known.keys()]) this.drop(id)
  }
}

/** One metre of lipped C-section along +x, web across the wall. Instanced for every framing piece. */
export function studGeometry(engine: GeometryEngine, web: number) {
  const w = web / 2
  const f = STUD.flange
  const t = STUD.steel
  const l = STUD.lip
  const section: Pt[] = [[-w, 0], [w, 0], [w, f], [w - l, f], [w - l, f - t], [w - t, f - t], [w - t, t], [-w + t, t], [-w + t, f - t], [-w + l, f - t], [-w + l, f], [-w, f]]
  const geometry = extrude(engine, section.map(([x, y]): Pt => [x, y - f / 2]), 1000)
  // Extrusion axis z becomes x; section width goes across the wall.
  return geometry.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)))
}
