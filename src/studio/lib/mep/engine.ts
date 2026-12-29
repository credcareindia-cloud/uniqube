import { CATALOG } from './fromPlan'
import { ductGirthM } from './network'
import type { FixtureRow, MepBoqLine, MepFlag, MepInputs, MepResult, MepRoute, MepRouteKind, MepSection, MepSettings, QtyBasis } from './types'

/** Raise this when a rule changes, so saved projects are worked out again. */
export const MEP_VERSION = 5

export const DEFAULT_SETTINGS: MepSettings = {
  conduitMaterial: 'PVC',
  boxMaterial: 'plastic',
  wallConduitMm: 20,
  ceilingConduitMm: 20,
  wallDropM: 3,
  ceilingRunM: 4,
  allowancePct: 10,
  undergroundInScope: false,
  undergroundLengthM: null,
  undergroundConduitMm: 50,
  mechanicalInScope: true,
  coolingWm2: 180,
  occupancy: null,
  freshAirLsPerPerson: 10,
  wetAirChanges: 15,
  plumbingInScope: true,
  sanitary: { wc: null, basin: null, shower: null, sink: null },
  wasteRunM: null,
  fireInScope: true,
  dataInScope: true,
}

export function isPlaceholder(description: string) {
  return description.trim().toLowerCase().startsWith('confirm this symbol')
}

const round2 = (value: number) => Math.round(value * 100) / 100

/** Four-core copper XLPE armoured cable: amps it carries in a duct in the ground. */
const FEEDERS: Array<[size: string, amps: number]> = [
  ['16', 75],
  ['25', 97],
  ['35', 116],
  ['50', 138],
  ['70', 171],
  ['95', 204],
  ['120', 233],
]
const BOARDS = [12, 24, 36, 54]
const TYPED: Record<string, keyof MepSettings['sanitary']> = { WC: 'wc', BAS: 'basin', SHW: 'shower', SNK: 'sink' }

export function runMep(inputs: MepInputs): MepResult {
  const settings = { ...DEFAULT_SETTINGS, ...inputs.settings }
  const pct = Number.isFinite(settings.allowancePct) ? Math.max(0, settings.allowancePct) : DEFAULT_SETTINGS.allowancePct
  const storeys = Math.max(1, Math.round(inputs.building?.storeys ?? 1) || 1)
  const heightM = inputs.building?.meanWallHeightM ?? 3.6
  const boq: MepBoqLine[] = []
  const flags: MepFlag[] = []
  const add = (
    module: MepSection,
    code: string,
    description: string,
    unit: MepBoqLine['unit'],
    base: number,
    rateKey: string,
    basis: QtyBasis,
    note: string,
    options: { allowance?: boolean; kind?: MepBoqLine['kind'] } = {},
  ) => {
    if (!Number.isFinite(base) || base <= 0) return
    const extra = options.allowance ? round2((base * pct) / 100) : 0
    const total = base + extra
    const final = unit === 'nr' ? Math.ceil(total - 1e-9) : round2(total)
    boq.push({ code, module, description, base: round2(base), extra: round2(final - base), final, unit, kind: options.kind ?? 'material', basis, rateKey, note })
  }

  const scoped = (row: FixtureRow) =>
    row.module === 'mechanical' ? settings.mechanicalInScope
    : row.module === 'plumbing' ? settings.plumbingInScope
    : row.module === 'fire' ? settings.fireInScope
    : row.drawingId === 'plan:data' ? settings.dataInScope
    : true
  const rows = inputs.fixtures.filter(scoped).map((row) => {
    const typed = row.module === 'plumbing' && TYPED[row.code] ? settings.sanitary?.[TYPED[row.code]] : null
    return typed != null && typed >= 0 ? { ...row, count: typed, source: 'manual' as const } : row
  })
  const isPlan = (row: FixtureRow) => row.drawingId.startsWith('plan:')
  const planRows = rows.filter((row) => isPlan(row))
  const sheetRows = rows.filter((row) => !isPlan(row) && row.count > 0)
  const count = (...codes: string[]) => planRows.filter((row) => codes.includes(row.code)).reduce((sum, row) => sum + Math.max(0, row.count), 0) * storeys
  const each = storeys > 1 ? ` × ${storeys} floors` : ''

  /** A typed count scales the runs that serve that fitting. */
  const ratio = new Map(planRows.map((row) => [`${row.drawingId}:${row.code}`, row.planCount ? Math.max(0, row.count) / row.planCount : 1]))
  const scaleOf = (route: MepRoute) => ratio.get(`${route.drawingId}:${route.deviceCode}`) ?? 1
  const inScope = (route: MepRoute) =>
    route.drawingId === 'plan:mechanical' || route.kind === 'ac-supply' ? settings.mechanicalInScope
    : route.drawingId === 'plan:plumbing' ? settings.plumbingInScope
    : route.drawingId === 'plan:fire' ? settings.fireInScope
    : route.drawingId === 'plan:data' ? settings.dataInScope
    : true
  const routes = (inputs.routes ?? []).filter(inScope)
  const of = (...kinds: MepRouteKind[]) => routes.filter((route) => kinds.includes(route.kind))
  const metres = (list: MepRoute[], floors = storeys) => list.reduce((sum, route) => sum + (route.lengthM + route.dropM) * scaleOf(route), 0) * floors

  const fixtureLine = (section: MepSection, code: string) => {
    const row = planRows.find((item) => item.code === code)
    const spec = CATALOG[code]
    if (!row || !spec?.rateKey) return
    const basis: QtyBasis = row.source === 'manual' ? 'manual' : 'counted'
    add(section, `FX-${code}`, row.description || spec.description, 'nr', row.count * storeys, spec.rateKey, basis, row.source === 'manual' ? `Typed count${each}.` : `${row.count} on the plan${each}.`, { kind: 'fixture' })
  }

  const metal = settings.conduitMaterial !== 'PVC'
  const conduit = (section: MepSection, prefix: string, list: MepRoute[], what: string) => {
    if (!list.length) return
    const bySize = new Map<string, MepRoute[]>()
    for (const route of list) bySize.set(route.size || '20', [...(bySize.get(route.size || '20') ?? []), route])
    let total = 0
    for (const [size, group] of [...bySize].sort((a, b) => Number(a[0]) - Number(b[0]))) {
      const mm = size === '25' || size === '32' ? size : '20'
      const flat = group.reduce((sum, route) => sum + route.lengthM * scaleOf(route), 0) * storeys
      const down = group.reduce((sum, route) => sum + route.dropM * scaleOf(route), 0) * storeys
      total += flat + down
      add(section, `${prefix}-COND-${mm}`, `${mm} mm ${metal ? 'steel' : 'PVC'} conduit, ${what}`, 'm', flat + down, `conduit-${mm}-${metal ? 'gi' : 'pvc'}`, 'measured', `Routed on the plan: ${round2(flat)} m across, ${round2(down)} m up and down${each}.`, { allowance: true })
    }
    add(section, `${prefix}-CPL`, 'Conduit couplings', 'nr', Math.ceil(total / 3), 'conduit-coupling', 'calculated', 'One for each 3 m conduit length.', { allowance: true })
    add(section, `${prefix}-BND`, 'Conduit bends', 'nr', Math.round(list.reduce((sum, route) => sum + route.bends * scaleOf(route), 0) * storeys), 'conduit-bend', 'counted', 'Every change of direction on the routes.')
    add(section, `${prefix}-SAD`, 'Conduit saddles', 'nr', Math.ceil(total / 1.2), 'conduit-saddle', 'calculated', 'One every 1.2 m.', { allowance: true })
    if (section !== 'Fire alarm') add(section, `${prefix}-PB`, 'Pull boxes', 'nr', Math.ceil(total / 25), 'pull-box', 'calculated', 'One for every 25 m of conduit.')
  }
  const wire = (section: MepSection, prefix: string, list: MepRoute[]) => {
    for (const size of ['2.5', '4', '6']) {
      const group = list.filter((route) => route.wire === size)
      add(section, `${prefix}-WIRE-${size}`, `${size} mm² copper wire`, 'm', metres(group) * 3, `wire-${size}`, 'measured', 'Live, neutral and earth along every run.', { allowance: true })
    }
  }
  const box = settings.boxMaterial === 'metal' ? 'back-box-metal' : 'back-box-plastic'

  // ——— Lighting ———
  const lighting = of('lighting', 'switch')
  for (const code of ['LP', 'DL', 'BL', 'EL', 'EX', 'SW']) fixtureLine('Lighting', code)
  conduit('Lighting', 'L', lighting, 'lighting')
  wire('Lighting', 'L', lighting)
  add('Lighting', 'L-JB', 'Junction boxes at light points', 'nr', count('LP', 'DL', 'BL', 'EL', 'EX'), 'junction-box', 'calculated', 'One at each light point.')
  add('Lighting', 'L-BOX', 'Back boxes for switches', 'nr', count('SW'), box, 'calculated', 'One behind each switch.')

  // ——— Power ———
  const power = of('power', 'ac-supply')
  for (const code of ['SO', 'SP', 'IS']) fixtureLine('Power', code)
  conduit('Power', 'P', power, 'power')
  wire('Power', 'P', power)
  add('Power', 'P-BOX', 'Back boxes for sockets', 'nr', count('SO', 'SP'), box, 'calculated', 'One behind each outlet.')

  // Lighting and power read from the client's own sheets: the marks are counted, the runs are not drawn.
  const sheetSection = (row: FixtureRow): MepSection => (row.module === 'ceiling' ? 'Lighting' : 'Power')
  for (const row of sheetRows) {
    if (row.module !== 'ceiling' && row.module !== 'wall') continue
    if (isPlaceholder(row.description)) flags.push({ id: `EL-SYM-${row.id}`, level: 'amber', text: `${row.code} × ${row.count} on ${row.floor || 'the sheet'} has no name yet. It is priced as a standard ${row.module === 'ceiling' ? 'light fitting' : 'wiring device'}.` })
    add(sheetSection(row), `FX-${row.id}`, isPlaceholder(row.description) ? `Symbol ${row.code} from the drawing` : row.description, 'nr', row.count, row.module === 'ceiling' ? 'light-fitting' : 'wiring-device', row.source === 'manual' ? 'manual' : 'counted', `Counted on ${row.floor || 'the sheet'}.`, { kind: 'fixture' })
  }
  const sheetCount = (module: 'ceiling' | 'wall') => sheetRows.filter((row) => row.module === module).reduce((sum, row) => sum + row.count, 0)
  for (const [module, section, prefix, run, size] of [
    ['ceiling', 'Lighting', 'LS', settings.ceilingRunM || 4, settings.ceilingConduitMm],
    ['wall', 'Power', 'PS', (settings.wallDropM || 3) + (settings.ceilingRunM || 4), settings.wallConduitMm],
  ] as const) {
    const points = sheetCount(module)
    if (!points) continue
    const mm = size >= 32 ? '32' : size >= 25 ? '25' : '20'
    const length = points * run
    const how = `${points} points at ${run} m each. The sheet shows symbols, not routes.`
    add(section, `${prefix}-COND`, `${mm} mm ${metal ? 'steel' : 'PVC'} conduit`, 'm', length, `conduit-${mm}-${metal ? 'gi' : 'pvc'}`, 'estimated', how, { allowance: true })
    add(section, `${prefix}-WIRE`, `${module === 'ceiling' ? '2.5' : '4'} mm² copper wire`, 'm', length * 3, module === 'ceiling' ? 'wire-2.5' : 'wire-4', 'estimated', 'Live, neutral and earth along the conduit.', { allowance: true })
    add(section, `${prefix}-BOX`, module === 'ceiling' ? 'Junction boxes at light points' : 'Back boxes', 'nr', module === 'ceiling' ? points : sheetRows.filter((row) => row.module === 'wall').reduce((sum, row) => sum + Math.ceil(row.count / Math.max(1, row.gang || 1)), 0), module === 'ceiling' ? 'junction-box' : box, 'calculated', 'From the counted points.')
    add(section, `${prefix}-SAD`, 'Conduit saddles', 'nr', Math.ceil(length / 1.2), 'conduit-saddle', 'calculated', 'One every 1.2 m.', { allowance: true })
    add(section, `${prefix}-CPL`, 'Conduit couplings', 'nr', Math.ceil(length / 3), 'conduit-coupling', 'calculated', 'One for each 3 m conduit length.', { allowance: true })
    add(section, `${prefix}-BND`, 'Conduit bends', 'nr', points * 2, 'conduit-bend', 'estimated', 'Two for each point.')
  }

  // ——— Boards, load and main cable ———
  const circuits = (inputs.circuits ?? []).filter((circuit) => (circuit.id.startsWith('A') ? settings.mechanicalInScope : circuit.id.startsWith('W') ? settings.plumbingInScope : true))
  const watts = (prefix: string) => circuits.filter((circuit) => circuit.id.startsWith(prefix)).reduce((sum, circuit) => sum + circuit.watts, 0) * storeys
  const extraLighting = Math.ceil(sheetCount('ceiling') / 12)
  const extraPower = Math.ceil(sheetCount('wall') / 8)
  const perFloor = circuits.length + Math.ceil((extraLighting + extraPower) / storeys)
  const ways = Math.ceil(perFloor * 1.2)
  // Not everything is on at once, so each kind of load is taken at its usual share.
  const loadKw = round2((watts('L') * 0.9 + sheetCount('ceiling') * 30 * 0.9 + (watts('S') + sheetCount('wall') * 200) * 0.4 + watts('W') * 0.5 + watts('A') * 0.9) / 1000)
  const mainA = Math.ceil((loadKw * 1000) / (Math.sqrt(3) * 400 * 0.9))
  if (perFloor > 0) {
    const biggest = BOARDS[BOARDS.length - 1]
    const boards = Math.ceil(ways / biggest)
    const size = BOARDS.find((board) => board >= ways / boards) ?? biggest
    add('Boards and main cables', 'DB', `Distribution board, ${size} way`, 'nr', boards * storeys, `db-${size}`, 'calculated', `${perFloor} circuits a floor and 20% spare ways${each}.`)
    add('Boards and main cables', 'MCB', 'Circuit breakers', 'nr', perFloor * storeys, 'mcb', 'counted', 'One for each circuit.')
    const wetOrSocket = (circuits.filter((circuit) => circuit.id.startsWith('S') || circuit.id.startsWith('W')).length * storeys) + extraPower
    add('Boards and main cables', 'RCCB', 'Earth leakage breakers', 'nr', Math.max(storeys, Math.ceil(wetOrSocket / 6)), 'rccb', 'calculated', 'One for every six socket and heater circuits.')
    const design = mainA * 1.25
    const cables = Math.max(1, Math.ceil(design / FEEDERS[FEEDERS.length - 1][1]))
    const feeder = FEEDERS.find(([, amps]) => amps >= design / cables) ?? FEEDERS[FEEDERS.length - 1]
    const run = metres(of('feeder'), 1) || 10
    const length = (run + 10 + heightM * (storeys - 1)) * cables
    add('Boards and main cables', 'FEED', `Main cable 4 core ${feeder[0]} mm²${cables > 1 ? ` × ${cables}` : ''}`, 'm', length, `feeder-${feeder[0]}`, 'calculated', `${loadKw} kW is about ${mainA} A. Includes 10 m to the supply point outside.`, { allowance: true })
    add('Boards and main cables', 'EARTH', 'Earth pits', 'nr', 2, 'earth-pit', 'calculated', 'Two pits for the building.')
    add('Boards and main cables', 'EARTH-C', 'Earth and bonding conductor', 'm', length / cables + 12, 'earth-conductor', 'calculated', 'Along the main cable and between the pits.', { allowance: true })
  }
  if (settings.undergroundInScope) {
    const length = settings.undergroundLengthM
    if (length == null || length <= 0) flags.push({ id: 'EL-UG-LEN', level: 'amber', text: 'Underground duct is on but has no length, so it is not in the bill. Type the length below.' })
    else add('Boards and main cables', 'U-COND', 'Underground duct 50 mm incl. trench', 'm', length, 'conduit-buried', 'manual', 'Typed length.', { allowance: true })
  }

  // ——— Data ———
  if (settings.dataInScope) {
    const data = of('data')
    for (const code of ['DO', 'AP']) fixtureLine('Data', code)
    if (data.length) {
      conduit('Data', 'D', data, 'data')
      add('Data', 'D-CAT6', 'Cat 6 cable', 'm', data.reduce((sum, route) => sum + (route.cableM ?? 0) * scaleOf(route), 0) * storeys, 'cat6', 'measured', 'One cable from each outlet back to the cabinet.', { allowance: true })
      add('Data', 'D-BOX', 'Back boxes for data outlets', 'nr', count('DO'), box, 'calculated', 'One behind each outlet.')
      add('Data', 'D-RACK', 'Data cabinet with patch panel and switch', 'nr', Math.max(1, Math.ceil(count('DO', 'AP') / 48)), 'data-rack', 'calculated', 'One for up to 48 outlets.')
    }
  }

  // ——— Air conditioning and ventilation ———
  const units = settings.mechanicalInScope ? inputs.units ?? [] : []
  const coolingKw = round2(units.reduce((sum, unit) => sum + unit.loadKw, 0) * storeys)
  const people = Math.max(0, settings.occupancy ?? (inputs.building?.people ?? 0) * storeys)
  const freshAirLs = settings.mechanicalInScope && units.length ? round2(people * (settings.freshAirLsPerPerson ?? 0)) : 0
  if (settings.mechanicalInScope) {
    const bySize = new Map<string, { ducted: boolean; size: number; count: number }>()
    for (const unit of units) {
      const key = `${unit.ducted ? 'ducted' : 'split'}-${unit.sizeKw}`
      const own = bySize.get(key) ?? { ducted: unit.ducted, size: unit.sizeKw, count: 0 }
      own.count += ratio.get(`plan:mechanical:${unit.ducted ? 'DU' : 'AC'}`) ?? 1
      bySize.set(key, own)
    }
    for (const [key, unit] of [...bySize].sort((a, b) => a[1].size - b[1].size)) {
      add('Air conditioning', `AC-${key}`, `${unit.ducted ? 'Ducted split' : 'Wall split'} AC ${unit.size} kW, indoor and outdoor`, 'nr', Math.round(unit.count) * storeys, key, 'calculated', `Room area × ${settings.coolingWm2 ?? 180} W/m², next size up${each}.`, { kind: 'fixture' })
    }
    add('Air conditioning', 'AC-REF', 'Insulated refrigerant pipe pair', 'm', metres(of('refrigerant')), 'refrigerant-pipe', 'measured', `Each indoor unit to its outdoor unit${each}.`, { allowance: true })
    add('Air conditioning', 'AC-CON', 'Insulated condensate drain 25 mm', 'm', metres(of('condensate')), 'condensate-pipe', 'measured', `Each indoor unit to the outside wall${each}.`, { allowance: true })
    const ducts = of('duct')
    const sheet = ducts.reduce((sum, route) => sum + (route.lengthM + 1) * ductGirthM(route.size) * scaleOf(route), 0) * storeys
    add('Air conditioning', 'AC-DUCT', 'GI duct', 'm²', sheet, 'gi-duct', 'measured', `Duct length × its girth, sized for 5 m/s${each}.`, { allowance: true })
    add('Air conditioning', 'AC-DINS', 'Duct insulation', 'm²', sheet, 'duct-insulation', 'measured', 'Same area as the duct.', { allowance: true })
    add('Air conditioning', 'AC-FLEX', 'Insulated flexible duct', 'm', of('flexible').reduce((sum, route) => sum + Math.max(1, route.lengthM) * scaleOf(route), 0) * storeys, 'flexible-duct', 'measured', 'From the duct to each diffuser, at least 1 m.', { allowance: true })
    for (const code of ['SD', 'RG']) fixtureLine('Air conditioning', code)
    add('Air conditioning', 'AC-STAT', 'Wall thermostats', 'nr', count('DU'), 'thermostat', 'calculated', 'One for each ducted unit.')
    fixtureLine('Ventilation', 'EF')
    add('Ventilation', 'V-DUCT', 'Extract duct 150 mm', 'm', metres(of('extract')), 'extract-duct', 'measured', `Each fan to the nearest outside wall${each}.`, { allowance: true })
    const freshFans = freshAirLs > 0 ? Math.max(storeys, Math.ceil(freshAirLs / 400)) : 0
    add('Ventilation', 'V-FRESH', 'Fresh air fan with filter', 'nr', freshFans, 'fresh-air-fan', 'calculated', `${people} people at ${settings.freshAirLsPerPerson} L/s, up to 400 L/s a fan.`)
    add('Ventilation', 'V-FDUCT', 'Insulated flexible duct for fresh air', 'm', freshFans * 8, 'flexible-duct', 'estimated', '8 m for each fresh air fan.', { allowance: true })
    add('Ventilation', 'V-LOUV', 'External louvres', 'nr', count('EF') + freshFans, 'louvre', 'calculated', 'One for each extract and fresh air fan.')
    if (!units.length) flags.push({ id: 'ME-EMPTY', level: 'amber', text: 'No rooms were found to cool, so air conditioning is not in the bill.' })
  }

  // ——— Plumbing ———
  if (settings.plumbingInScope) {
    for (const code of ['WC', 'UR', 'BAS', 'SHW', 'SNK', 'WH', 'SV']) fixtureLine('Water supply', code)
    const cold = of('cold')
    for (const [size, key] of [['32 mm', 'ppr-32'], ['25 mm', 'ppr-25'], ['20 mm', 'ppr-20']] as const) {
      add('Water supply', `PL-COLD-${size.slice(0, 2)}`, `Cold water pipe ${size}`, 'm', metres(cold.filter((route) => route.size === size)), key, 'measured', `Riser to each wet room, then to each fitting${each}.`, { allowance: true })
    }
    const hot = metres(of('hot'))
    add('Water supply', 'PL-HOT', 'Hot water pipe 20 mm', 'm', hot, 'ppr-20', 'measured', `Heater to basins, showers and sinks${each}.`, { allowance: true })
    add('Water supply', 'PL-HINS', 'Hot water pipe insulation', 'm', hot, 'pipe-insulation', 'measured', 'Along the hot water pipe.', { allowance: true })
    fixtureLine('Drainage', 'FD')
    const stacks = (inputs.marks ?? []).filter((mark) => mark.code === 'ST').length
    if (cold.length) {
      add('Water supply', 'PL-RISER', 'Water riser 32 mm', 'm', heightM * storeys + 2, 'ppr-32', 'calculated', 'Tank down through every floor.', { allowance: true })
      const store = Math.max(1, Math.ceil((Math.max(1, people) * 50) / 1000))
      add('Water supply', 'PL-TANK', 'Water tank', 'm³', store, 'water-tank', 'calculated', `One day of storage: ${Math.max(1, people)} people at 50 L.`)
      add('Water supply', 'PL-PUMP', 'Booster pump set', 'nr', 1, 'booster-pump', 'calculated', 'One set for the building.')
    }
    add('Drainage', 'PL-SOIL', 'Soil pipe 110 mm', 'm', metres(of('soil')) + stacks * (heightM * storeys + 1), 'upvc-110', 'measured', 'WCs to the stack, and each stack up through the roof as a vent.', { allowance: true })
    add('Drainage', 'PL-WASTE', 'Waste pipe 50 mm', 'm', metres(of('waste')), 'upvc-50', 'measured', `Basins, showers, sinks, urinals and floor drains to the stack${each}.`, { allowance: true })
    const drain = metres(of('drain'), 1)
    add('Drainage', 'PL-DRAIN', 'Underground drain 160 mm incl. trench', 'm', drain > 0 ? drain + 10 : 0, 'upvc-160', 'measured', 'Between chambers, and 10 m to the sewer connection.', { allowance: true })
    add('Drainage', 'PL-MH', 'Inspection chambers', 'nr', (inputs.marks ?? []).filter((mark) => mark.code === 'IC').length, 'manhole', 'counted', 'One outside each wet room.')
    if (!cold.length) flags.push({ id: 'PL-COUNT', level: 'amber', text: 'No toilets, bathrooms or kitchens were found on the plan, so plumbing is not in the bill.' })
  }

  // ——— Fire alarm ———
  if (settings.fireInScope) {
    const loop = of('fire-loop')
    for (const code of ['SM', 'HD', 'SR', 'CP', 'FE']) fixtureLine('Fire alarm', code)
    if (loop.length) {
      add('Fire alarm', 'FA-CABLE', 'Fire-rated cable 2 core 1.5 mm²', 'm', metres(loop), 'fire-cable', 'measured', `One loop out from the panel and back${each}.`, { allowance: true })
      conduit('Fire alarm', 'F', loop, 'fire alarm')
      add('Fire alarm', 'FA-BOX', 'Back boxes for detectors and call points', 'nr', count('SM', 'HD', 'SR', 'CP'), box, 'calculated', 'One behind each device.')
      add('Fire alarm', 'FA-PANEL', 'Fire alarm panel, one loop', 'nr', Math.max(1, Math.ceil(count('SM', 'HD', 'SR', 'CP') / 125)), 'fire-panel', 'calculated', 'One loop takes up to about 125 devices.')
    }
  }

  if (!boq.length) flags.push({ id: 'MEP-EMPTY', level: 'red', text: 'There are no rooms to work from yet. Add a floor plan PDF in Input and MEP is laid out from it.' })
  return { boq, flags, design: { coolingKw, loadKw, mainA, circuits: perFloor * storeys, freshAirLs, people }, ranAt: new Date().toISOString() }
}

export function mepBlocked(result: MepResult) {
  return result.flags.some((flag) => flag.level === 'red')
}
