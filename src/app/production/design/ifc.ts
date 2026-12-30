import { levelBase, marksOf, newId, onWall, roofPlacement, wallEnds, wallLength, wallsOn, wallThickness, wallType, type Design, type Item, type Pt } from './model'

/** Text as IFC wants it: quotes doubled, anything outside plain ASCII written as \X2\....\X0\. */
function text(value: string) {
  const safe = value.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]+/g, (run) => {
    const hex = Array.from({ length: run.length }, (_, i) => run.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')
    return `\\X2\\${hex}\\X0\\`
  })
  return `'${safe}'`
}

const real = (value: number) => {
  const fixed = String(Number(value.toFixed(4)))
  return fixed.includes('.') || fixed.includes('e') ? fixed : `${fixed}.`
}

const COLORS: Record<string, [number, number, number]> = {
  slab: [0.72, 0.73, 0.75], roof: [0.3, 0.33, 0.42], door: [0.55, 0.36, 0.2], window: [0.55, 0.75, 0.88], Steel: [0.33, 0.38, 0.5], Concrete: [0.7, 0.69, 0.66],
}

/** Writes the design as IFC4: walls with real openings, doors and windows that fill them, floors, roofs, columns and beams. */
export function designToIfc(design: Design): string {
  const lines: string[] = []
  const entity = (body: string) => {
    lines.push(`#${lines.length + 1}=${body};`)
    return `#${lines.length}`
  }
  const point = (...at: number[]) => entity(`IFCCARTESIANPOINT((${at.map(real).join(',')}))`)
  const direction = (...at: number[]) => entity(`IFCDIRECTION((${at.map(real).join(',')}))`)

  const organization = entity("IFCORGANIZATION($,'UNIQUBE',$,$,$)")
  const person = entity("IFCPERSON($,'UNIQUBE',$,$,$,$,$,$)")
  const author = entity(`IFCPERSONANDORGANIZATION(${person},${organization},$)`)
  const application = entity(`IFCAPPLICATION(${organization},'1','UNIQUBE Designing','UNIQUBE')`)
  const history = entity(`IFCOWNERHISTORY(${author},${application},$,.ADDED.,$,$,$,${Math.floor(Date.now() / 1000)})`)
  const root = (id: string, name: string) => `'${id}',${history},${text(name)}`

  const up = direction(0, 0, 1)
  const east = direction(1, 0, 0)
  const world = entity(`IFCAXIS2PLACEMENT3D(${point(0, 0, 0)},${up},${east})`)
  const context = entity(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`)
  const body = entity(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${context},$,.MODEL_VIEW.,$)`)
  const units = entity(
    `IFCUNITASSIGNMENT((${[
      'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)',
      'IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)',
      'IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)',
      'IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)',
    ].map(entity).join(',')}))`,
  )
  const project = entity(`IFCPROJECT(${root(design.id, design.name)},$,$,$,$,(${context}),${units})`)

  const place = (parent: string, at: [number, number, number], along?: Pt) => {
    const axis = entity(`IFCAXIS2PLACEMENT3D(${point(...at)},${up},${along ? direction(along[0], along[1], 0) : east})`)
    return entity(`IFCLOCALPLACEMENT(${parent},${axis})`)
  }
  const profile = (points: Pt[]) => {
    const corners = points.map((p) => point(...p))
    return entity(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${entity(`IFCPOLYLINE((${[...corners, corners[0]].join(',')}))`)})`)
  }
  const styles = new Map<string, string>()
  const style = (name: string, [r, g, b]: [number, number, number], transparency = 0) => {
    let known = styles.get(name)
    if (!known) {
      const colour = entity(`IFCCOLOURRGB($,${real(r)},${real(g)},${real(b)})`)
      const shading = entity(`IFCSURFACESTYLERENDERING(${colour},${real(transparency)},$,$,$,$,$,$,.NOTDEFINED.)`)
      known = entity(`IFCSURFACESTYLE(${text(name)},.BOTH.,(${shading}))`)
      styles.set(name, known)
    }
    return known
  }
  const shape = (solids: string[], look?: string) => {
    if (look) for (const solid of solids) entity(`IFCSTYLEDITEM(${solid},(${look}),$)`)
    return entity(`IFCPRODUCTDEFINITIONSHAPE($,$,(${entity(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solids.join(',')}))`)}))`)
  }
  const prism = (points: Pt[], height: number, position = world) => entity(`IFCEXTRUDEDAREASOLID(${profile(points)},${position},${up},${real(height)})`)
  const rectangle = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

  const materials = new Map<string, string[]>()
  const made = (material: string, element: string) => materials.set(material, [...(materials.get(material) ?? []), element])

  const sitePlace = place('$', [0, 0, 0])
  const site = entity(`IFCSITE(${root(newId(), 'Site')},$,$,${sitePlace},$,$,.ELEMENT.,$,$,$,$,$)`)
  const buildingPlace = place(sitePlace, [0, 0, 0])
  const building = entity(`IFCBUILDING(${root(newId(), design.name)},$,$,${buildingPlace},$,$,.ELEMENT.,$,$,$)`)
  const marks = marksOf(design)
  const storeys: string[] = []

  for (const level of design.levels) {
    const base = levelBase(design, level.id)
    const storeyPlace = place(buildingPlace, [0, 0, base])
    const storey = entity(`IFCBUILDINGSTOREY(${root(level.id, level.name)},$,$,${storeyPlace},$,$,.ELEMENT.,${real(base)})`)
    storeys.push(storey)
    const walls = wallsOn(design, level.id)
    const contained: string[] = []
    const add = (item: Item) => {
      const mark = marks.get(item.id) ?? ''
      if (item.kind === 'wall') {
        const length = wallLength(item)
        if (length < 20) return
        const type = wallType(item.type)
        const along: Pt = [(item.b[0] - item.a[0]) / length, (item.b[1] - item.a[1]) / length]
        const wallPlace = place(storeyPlace, [item.a[0], item.a[1], 0], along)
        const ends = wallEnds(item, walls)
        const footprint: Pt[] = [[ends.startR, -ends.half], [ends.endR, -ends.half], [ends.endL, ends.half], [ends.startL, ends.half]]
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(type.color.slice(at, at + 2), 16) / 255)
        const wall = entity(`IFCWALL(${root(item.id, `${type.name.replace(/, .*/, '')} ${mark}`)},$,${text(type.name.replace(/\d+ mm$/, `${wallThickness(item)} mm`))},${wallPlace},${shape([prism(footprint, item.height)], style(type.name, [r, g, b]))},'${mark}',.SOLIDWALL.)`)
        contained.push(wall)
        made(type.material, wall)
        for (const row of item.openings) {
          const x0 = row.at - row.width / 2
          const holePlace = place(wallPlace, [x0, 0, row.sill])
          const hole = entity(`IFCOPENINGELEMENT(${root(newId(), 'Opening')},$,$,${holePlace},${shape([prism(rectangle(0, -ends.half - 50, row.width, ends.half + 50), row.height)])},$,.OPENING.)`)
          entity(`IFCRELVOIDSELEMENT('${newId()}',${history},$,$,${wall},${hole})`)
          const fillPlace = place(holePlace, [0, 0, 0])
          const rowMark = marks.get(row.id) ?? ''
          const size = `${row.width} x ${row.height}`
          const solids = frameParts(row).map(([x, y, z, w, d, h]) => prism(rectangle(x, y, x + w, y + d), h, entity(`IFCAXIS2PLACEMENT3D(${point(0, 0, z)},${up},${east})`)))
          const fill =
            row.kind === 'door'
              ? entity(`IFCDOOR(${root(row.id, `Door ${size} ${rowMark}`)},$,${text(size)},${fillPlace},${shape(solids, style('Door', COLORS.door))},'${rowMark}',${real(row.height)},${real(row.width)},.DOOR.,${(row.hinge ?? 'a') === 'a' === ((row.side ?? 'left') === 'left') ? '.SINGLE_SWING_LEFT.' : '.SINGLE_SWING_RIGHT.'},$)`)
              : entity(`IFCWINDOW(${root(row.id, `Window ${size} ${rowMark}`)},$,${text(size)},${fillPlace},${shape(solids, style('Window', COLORS.window, 0.4))},'${rowMark}',${real(row.height)},${real(row.width)},.WINDOW.,.SINGLE_PANEL.,$)`)
          entity(`IFCRELFILLSELEMENT('${newId()}',${history},$,$,${hole},${fill})`)
          contained.push(fill)
        }
        return
      }
      if (item.kind === 'slab') {
        const slab = entity(`IFCSLAB(${root(item.id, `Floor ${mark}`)},$,${text(`${item.thickness} mm floor`)},${place(storeyPlace, [0, 0, -item.thickness])},${shape([prism(item.points, item.thickness)], style('Floor', COLORS.slab))},'${mark}',.FLOOR.)`)
        contained.push(slab)
        made('Concrete', slab)
        return
      }
      if (item.kind === 'roof') {
        const { section, run, origin, axis, across } = roofPlacement(item)
        // The section stands on its edge: its own z axis is the ridge direction.
        const stand = entity(`IFCAXIS2PLACEMENT3D(${point(0, 0, 0)},${direction(axis[0], axis[1], 0)},${direction(across[0], across[1], 0)})`)
        const roof = entity(`IFCSLAB(${root(item.id, `Roof ${mark}`)},$,${text(`${item.shape} roof`)},${place(storeyPlace, [origin[0], origin[1], item.base])},${shape([prism(section, run, stand)], style('Roof', COLORS.roof))},'${mark}',.ROOF.)`)
        contained.push(roof)
        made('Roof panel', roof)
        return
      }
      if (item.kind === 'column') {
        const w = item.width / 2
        const d = item.depth / 2
        const column = entity(`IFCCOLUMN(${root(item.id, `Column ${mark}`)},$,${text(`${item.width} x ${item.depth}`)},${place(storeyPlace, [item.at[0], item.at[1], 0])},${shape([prism(rectangle(-w, -d, w, d), item.height)], style(item.material, COLORS[item.material]))},'${mark}',.COLUMN.)`)
        contained.push(column)
        made(item.material, column)
        return
      }
      const length = wallLength(item)
      if (length < 20) return
      const along: Pt = [(item.b[0] - item.a[0]) / length, (item.b[1] - item.a[1]) / length]
      const at = onWall(item, 0)
      const beam = entity(`IFCBEAM(${root(item.id, `Beam ${mark}`)},$,${text(`${item.width} x ${item.depth}`)},${place(storeyPlace, [at[0], at[1], item.top - item.depth], along)},${shape([prism(rectangle(0, -item.width / 2, length, item.width / 2), item.depth)], style(item.material, COLORS[item.material]))},'${mark}',.BEAM.)`)
      contained.push(beam)
      made(item.material, beam)
    }
    for (const item of design.items) if (item.level === level.id) add(item)
    if (contained.length) entity(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${newId()}',${history},$,$,(${contained.join(',')}),${storey})`)
  }

  for (const [name, elements] of materials) entity(`IFCRELASSOCIATESMATERIAL('${newId()}',${history},$,$,(${elements.join(',')}),${entity(`IFCMATERIAL(${text(name)},$,$)`)})`)
  entity(`IFCRELAGGREGATES('${newId()}',${history},$,$,${project},(${site}))`)
  entity(`IFCRELAGGREGATES('${newId()}',${history},$,$,${site},(${building}))`)
  entity(`IFCRELAGGREGATES('${newId()}',${history},$,$,${building},(${storeys.join(',')}))`)

  const stamp = new Date().toISOString().slice(0, 19)
  return [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');",
    `FILE_NAME(${text(`${design.name}.ifc`)},'${stamp}',('UNIQUBE'),('UNIQUBE'),'','UNIQUBE Designing','');`,
    "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n')
}

/** Frame, leaf and glass as boxes inside the opening: x, y, z, width, depth, height. y is across the wall. */
export function frameParts(row: { kind: 'door' | 'window'; width: number; height: number }): Array<[number, number, number, number, number, number]> {
  const f = Math.min(50, row.width / 6)
  const { width: w, height: h } = row
  const jambs: Array<[number, number, number, number, number, number]> = [[0, -50, 0, f, 100, h], [w - f, -50, 0, f, 100, h], [f, -50, h - f, w - 2 * f, 100, f]]
  if (row.kind === 'door') return [...jambs, [f, -22, 5, w - 2 * f, 44, h - f - 5]]
  return [...jambs, [f, -50, 0, w - 2 * f, 100, f], [f, -10, f, w - 2 * f, 20, h - 2 * f]]
}
