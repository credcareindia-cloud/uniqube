/**
 * Pricing and offer-gate tests. Run: npm run test:estimation
 * Every number here is a decision: if a change moves one, the test should fail until someone agrees.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { defaultCommercials, emptyProjectContext, rateForLayer, sellMultiplier } from '../src/studio/lib/elements.ts'
import { buildEstimate } from '../src/studio/lib/estimate.ts'
import { buildSeedPriceSheet, isPlaceholderSheet } from '../src/studio/lib/priceSheet.ts'
import { findNorm, labourFor, LABOUR_NORMS } from '../src/studio/lib/labourNorms.ts'
import { evaluateOfferGate, type StageState } from '../src/studio/lib/offerGateCore.ts'
import { offerInclusions, scopeConflicts } from '../src/studio/lib/quotation.ts'
import { checkRate } from '../src/studio/lib/rateStatus.ts'
import { runArchitecture } from '../src/studio/lib/architecture/engine.ts'
import { architectureSource } from '../src/studio/lib/architecture/source.ts'
import { findOpenings, openingRate, openingsKey, readSchedule, withOpenings } from '../src/studio/lib/architecture/openings.ts'
import { mergeDryCost, type SourceLine } from '../src/studio/lib/dryCostCore.ts'
import { billTotals, collectEngineBill, priceBill } from '../src/studio/lib/engineBill.ts'
import { rateFor } from '../src/studio/lib/engineRates.ts'
import type { EngineResult } from '../src/studio/lib/foundation/types.ts'
import { DEFAULT_SETTINGS, runMep } from '../src/studio/lib/mep/engine.ts'
import { mepFromPlan } from '../src/studio/lib/mep/fromPlan.ts'
import { pathLengthM } from '../src/studio/lib/mep/network.ts'
import { pickBeam, withAutoBeams } from '../src/studio/lib/superstructure/autoBeams.ts'
import { EMPTY_SUPER_OVERRIDES, defaultInputs, runSuperstructure } from '../src/studio/lib/superstructure/engine.ts'
import type { MeasuredQuantities, PriceSheetRow, ProjectContext, TakeoffLine } from '../src/studio/types.ts'
import { displaySubcontractUnit, storeSubcontractUnit } from '../src/studio/lib/subcontractUnit.ts'

const TODAY = new Date('2026-11-16T09:00:00Z')

function context(patch: Partial<ProjectContext> = {}): ProjectContext {
  const base = emptyProjectContext()
  return {
    ...base,
    client: 'Zuha Admin',
    location: 'Hamriyah, Sharjah',
    floors: [{ level: 1, name: 'Ground floor', heightMm: 3200, areaM2: 500 }],
    commercials: { ...defaultCommercials(), ratesReviewedAt: '2026-11-10', commercialsReviewedAt: '2026-11-10' },
    ...patch,
  }
}

const MEASURED: MeasuredQuantities = {
  lgsGrossKg: 26_250,
  lgsNetKg: 25_000,
  hrsKg: 5_000,
  screws: 180_000,
  connectorsAed: 5_000,
  anchors: 600,
  superRanAt: '2026-11-15T10:00:00Z',
}

function estimate(ctx: ProjectContext, lines: TakeoffLine[] = []) {
  return buildEstimate({ lines, measurements: [], pageScales: {}, projectContext: ctx, priceSheet: [] })
}

const done: StageState = { ran: true, blocked: false }
const STAGES = { foundation: done, structure: done, architecture: done, mep: done }

test('margin and commission are exact shares of the selling price', () => {
  const e = estimate(context({ measured: MEASURED }))
  assert.ok(e.sellTotal > 0)
  assert.ok(Math.abs(e.stack.margin / e.sellTotal - 0.15) < 1e-9)
  assert.ok(Math.abs(e.stack.commission / e.sellTotal - 0.07) < 1e-9)
})

test('contingency and design sit on direct cost, not on profit', () => {
  const e = estimate(context({ measured: MEASURED }))
  assert.ok(Math.abs(e.stack.contingency - e.direct.total * 0.02) < 1e-6)
  assert.ok(Math.abs(e.stack.design - e.direct.total * 0.02) < 1e-6)
})

test('with no customs the effective multiplier equals sellMultiplier', () => {
  const ctx = context({ measured: MEASURED })
  const e = estimate(ctx)
  assert.ok(Math.abs(e.multiplier - sellMultiplier(ctx.commercials)) < 1e-3)
})

test('customs applies to imported material only', () => {
  const c = { ...defaultCommercials(), ratesReviewedAt: '2026-11-10', customsPct: 5, importedMaterialPct: 40 }
  const e = estimate(context({ measured: MEASURED, commercials: c }))
  assert.ok(Math.abs(e.stack.customs - e.direct.material * 0.4 * 0.05) < 1e-6)
})

test('corporate tax is never added to the price', () => {
  const c = { ...defaultCommercials(), ratesReviewedAt: '2026-11-10', corporateTaxPct: 9 }
  const withTax = estimate(context({ measured: MEASURED, commercials: c }))
  const without = estimate(context({ measured: MEASURED }))
  assert.equal(withTax.sellTotal, without.sellTotal)
  assert.ok(withTax.warnings.some((w) => w.includes('Corporate tax')))
})

test('steel is priced from the measured super structure when there is one', () => {
  const e = estimate(context({ measured: MEASURED }))
  const lgs = e.allowances.find((a) => a.id === 'lgs')!
  assert.equal(lgs.qty, 26_250)
  assert.ok(lgs.basis.startsWith('measured'))
  assert.equal(e.allowances.find((a) => a.id === 'hrs')!.qty, 5_000)
})

test('without a measurement the ratio is used and flagged', () => {
  const e = estimate(context())
  const lgs = e.allowances.find((a) => a.id === 'lgs')!
  assert.equal(lgs.qty, 25_000) // 50 kg/m² × 500 m²
  assert.ok(lgs.basis.startsWith('RATIO'))
  assert.ok(e.warnings.some((w) => w.includes('not measured')))
})

test('measured steel far from the ratio is called out', () => {
  const e = estimate(context({ measured: { ...MEASURED, lgsGrossKg: 40_000 } }))
  assert.ok(e.warnings.some((w) => w.includes('Measured LGS is 80 kg/m²')))
})

test('installation comes from the labour model only when every row is covered', () => {
  const model = estimate(context({ measured: { ...MEASURED, labourAed: 40_000, labourGangDays: 62.5, labourUnmatched: 0 } }))
  const install = model.allowances.find((a) => a.id === 'installation')!
  assert.equal(install.direct, 40_000)
  assert.ok(install.basis.startsWith('labour model'))
  const partial = estimate(context({ measured: { ...MEASURED, labourAed: 40_000, labourGangDays: 62.5, labourUnmatched: 3 } }))
  assert.equal(partial.allowances.find((a) => a.id === 'installation')!.direct, 500 * 75)
})

test('labour norms turn quantity into gang-days and cost', () => {
  const norm = findNorm({ source: 'Super structure', code: 'SS-W1', description: 'LGS studs 89S41', unit: 'kg' })!
  assert.equal(norm.id, 'lgs-erect')
  const labour = labourFor(2_400, norm, 160)
  assert.equal(labour.gangDays, 2)
  assert.equal(labour.amount, 2 * 4 * 160)
  assert.equal(findNorm({ source: 'Architecture', code: 'D1', description: 'Door 900x2100', unit: 'nr' }), null)
  assert.ok(LABOUR_NORMS.every((n) => n.outputPerGangDay > 0 && n.gang > 0))
})

function row(patch: Partial<PriceSheetRow>): PriceSheetRow {
  return { id: 'r1', discipline: 'arch', componentId: 'c', componentLabel: 'Boards', materialId: 'm', materialLabel: 'Gypsum board', variantId: 'v', variantLabel: 'Gypsum 12.5 mm FR', unit: 'm²', unitPrice: 8.68, currency: 'AED', notes: '', ...patch } as PriceSheetRow
}

test('rate status: placeholders, undated and old rates are not quotable', () => {
  assert.equal(checkRate(row({ status: 'seed' }), TODAY).ok, false)
  assert.equal(checkRate(row({ status: 'listed' }), TODAY).ok, false)
  assert.equal(checkRate(row({ status: 'verified', rateDate: '2026-11-01' }), TODAY).ok, true)
  assert.equal(checkRate(row({ status: 'verified', rateDate: '2026-10-01' }), TODAY).ok, true) // gypsum: 90 days
  assert.equal(checkRate(row({ status: 'verified', rateDate: '2026-10-01', materialLabel: 'Steel section' }), TODAY).label, 'stale') // steel: 30 days
})

function line(patch: Partial<TakeoffLine>): TakeoffLine {
  return { id: 'l1', tag: 'IW1', system: 'Walls', widthMm: 0, heightMm: 3000, type: 'Internal wall', quantity: 100, unit: 'm²', unitPrice: 120, notes: '', source: 'manual', confirmed: true, element: 'int-wall', ...patch } as TakeoffLine
}

function cleanContext() {
  // Default external wall carries a render layer the offer excludes; a clean job drops it.
  const ctx = context({ measured: { ...MEASURED, labourAed: 40_000, labourGangDays: 62.5, labourUnmatched: 0 } })
  ctx.elements = ctx.elements.filter((id) => id !== 'ext-wall')
  return ctx
}

test('gate: provisional rates, unconfirmed scale and unread drawings cannot look ready', () => {
  const ctx = cleanContext()
  const lines = [line({ confirmed: false, rateRowId: 'market-row' })]
  const gate = evaluateOfferGate({
    estimate: estimate(ctx, lines),
    lines,
    priceSheet: [row({ id: 'market-row', status: 'listed' })],
    context: { ...ctx, commercials: { ...ctx.commercials, commercialsReviewedAt: '', ratesReviewedAt: '' } },
    ...STAGES,
    scaleUnsure: true,
    documentsReady: false,
    today: TODAY,
  })
  assert.equal(gate.ready, false)
  const stops = gate.blockers.join('\n')
  assert.match(stops, /default or unreviewed/)
  assert.match(stops, /scale is not certain/)
  assert.match(stops, /Drawings are not ready/)
  assert.match(stops, /Commercial method and percentages are still provisional/)
})

test('gate: a clean, measured estimate is ready', () => {
  const ctx = cleanContext()
  const lines = [line({})]
  const gate = evaluateOfferGate({ estimate: estimate(ctx, lines), lines, priceSheet: [], context: ctx, ...STAGES, today: TODAY })
  assert.deepEqual(gate.blockers, [])
  assert.equal(gate.ready, true)
  assert.match(gate.warnings.join(' '), /No opening-area sources/)
})

test('gate: only real gaps stop the offer, the rest are notes', () => {
  const ctx = cleanContext()
  const lines = [line({ confirmed: false, rateRowId: 'seed-row' }), line({ id: 'l2', unitPrice: 0 })]
  const gate = evaluateOfferGate({
    estimate: estimate(ctx, lines),
    lines,
    priceSheet: [row({ id: 'seed-row', status: 'seed' })],
    context: { ...ctx, client: '', commercials: { ...ctx.commercials, ratesReviewedAt: '' } },
    ...STAGES,
    structure: { ran: true, blocked: true },
    scaleUnsure: true,
    today: TODAY,
  })
  const stops = gate.blockers.join('\n')
  const notes = gate.warnings.join('\n')
  assert.equal(gate.ready, false)
  assert.match(stops, /Client is missing/)
  assert.match(stops, /Super structure could not be calculated/)
  assert.match(stops, /scale is not certain/)
  assert.match(stops, /no rate/)
  assert.match(notes, /not checked by a person/)
  assert.match(stops, /placeholder rate|Rates to check/)
  assert.match(stops, /never been reviewed/)
})

test('offer scope cannot contradict the bill', () => {
  const ctx = context()
  assert.deepEqual(scopeConflicts(ctx, []), [], 'nothing drawn, nothing to contradict')
  const drawn = [line({ element: 'ext-wall' })]
  const conflicts = scopeConflicts(ctx, drawn)
  assert.ok(conflicts.some((c) => c.includes('external envelope finish')), 'default external wall prices a render the offer excludes')
  const wallLine = offerInclusions(ctx, drawn).find((r) => r.description.includes('External wall'))
  assert.ok(wallLine && wallLine.description.includes('cement board'))
  assert.deepEqual(scopeConflicts({ ...ctx, billScope: { finishes: true } }, drawn), [], 'finishes switched on are included, so nothing conflicts')
})

test('Hamriyah price sheet is filled as available defaults, not reviewed current rates', () => {
  const sheet = buildSeedPriceSheet()
  assert.equal(isPlaceholderSheet(sheet), false)
  assert.ok(sheet.length > 80)
  assert.ok(sheet.every((row) => row.unitPrice > 0))
  assert.ok(sheet.every((row) => row.status === 'listed'))
  const library = sheet.filter((row) => row.componentId.startsWith('uniqube-'))
  assert.ok(library.length >= 60)
  const cement = rateForLayer(sheet, { id: 'ext', name: '12 mm cement board (external face)', thicknessMm: 12 }, { id: 'ext', name: '12 mm cement board (external face)', rateQuery: 'cement board 12', thicknessMm: 12 })
  assert.ok(cement)
  assert.equal(cement.componentId, 'uniqube-boards')
  assert.equal(checkRate(cement, TODAY).ok, false)
})

// ——— the measured bill, from a real 519 m² plan ———

const PLAN = JSON.parse(readFileSync(new URL('./fixtures/plan.json', import.meta.url), 'utf8')) as EngineResult

function measure(storeys = 1) {
  const inputs = defaultInputs(storeys)
  for (const level of inputs.levels) level.ffhMm = 3600
  const overrides = withAutoBeams(PLAN, inputs, EMPTY_SUPER_OVERRIDES)
  const structure = { inputs, overrides, result: runSuperstructure({ foundation: PLAN, inputs, overrides }) }
  const architecture = runArchitecture(architectureSource(PLAN, structure), { doorHeightMm: 2100, windowHeightMm: 1200 })
  const built = mepFromPlan({ footprint: PLAN.footprint.polygon, walls: PLAN.walls, rooms: PLAN.rooms }, DEFAULT_SETTINGS, { heightM: 3.6, storeys })
  const mep = runMep({ ...built, settings: DEFAULT_SETTINGS })
  return { structure, architecture, built, mep, bill: collectEngineBill({ foundation: PLAN, structure: structure.result, architecture, mep }) }
}

const ONE = measure(1)
const SHELL = { sub: false, finishes: false, mep: false }
const ALL = { sub: true, finishes: true, mep: true }
const price = (bill = ONE.bill, scope = SHELL, takeoff: TakeoffLine[] = []) => priceBill(bill, { priceSheet: buildSeedPriceSheet(), commercials: defaultCommercials(), scope, takeoff })

test('bill: every measured line has a rate in the same unit', () => {
  for (const storeys of [1, 2, 3]) {
    const { bill } = storeys === 1 ? ONE : measure(storeys)
    const priced = price(bill)
    assert.deepEqual(billTotals(priced).unpriced.map((item) => item.code), [])
    for (const item of bill) {
      if (item.rateKey?.startsWith('commercial:')) continue
      assert.equal(rateFor(buildSeedPriceSheet(), item.rateKey)?.unit, item.unit, item.code)
    }
    assert.equal(new Set(bill.map((item) => item.key)).size, bill.length, 'keys are unique')
    for (const section of ['Sub structure', 'Super structure', 'Architecture', 'MEP']) assert.ok(priced.some((item) => item.section === section && item.amount > 0), section)
  }
})

test('bill: every line whose rate has no labour finds a productivity norm', () => {
  const missing = price(measure(2).bill, ALL).filter((item) => !item.labourIn && !findNorm({ source: item.section, code: item.code, description: item.description, unit: item.unit }))
  assert.deepEqual(missing.map((item) => `${item.code} ${item.description} ${item.unit}`), [])
})

test('bill: long spans get a beam without anyone accepting it', () => {
  assert.equal(ONE.structure.result.blocked, false)
  assert.ok(ONE.structure.result.totals.hrsKg > 0)
  assert.ok(ONE.structure.result.hrsMarkups.every((item) => item.status === 'accepted'))
  const small = pickBeam(4000, 3000, 1.75)
  const large = pickBeam(8000, 6000, 4.5)
  assert.ok(large[1] > small[1])
  // A beam a person changed is never replaced.
  const id = ONE.structure.result.hrsMarkups[0].id
  const typed = { ...ONE.structure.overrides, hrsDecisions: { [id]: { status: 'deleted' as const, section: null, kgPerM: null, lengthMm: null, quantity: null } } }
  assert.equal(withAutoBeams(PLAN, ONE.structure.inputs, typed).hrsDecisions[id].status, 'deleted')
})

test('estimate: the measured bill is priced once and scope switches add to it', () => {
  const measured: MeasuredQuantities = { ...MEASURED, bill: ONE.bill, footprintM2: PLAN.footprint.areaM2, storeys: 1 }
  const run = (billScope = SHELL, lines: TakeoffLine[] = []) =>
    buildEstimate({ lines, measurements: [], pageScales: {}, projectContext: context({ measured, billScope, floors: [{ level: 1, name: 'Ground floor', heightMm: 3600 }] }), priceSheet: buildSeedPriceSheet() })
  const shell = run()
  assert.ok(Math.abs(shell.gfaM2 - PLAN.footprint.areaM2) < 0.02, 'built-up area comes from the outline')
  const direct = (e: typeof shell, id: string) => e.systems.find((item) => item.id === id)!.direct
  const own = shell.bill.filter((item) => item.inOffer && !item.viaAllowance)
  assert.ok(Math.abs(['wall', 'ceiling', 'roof', 'floor', 'openings'].reduce((sum, id) => sum + direct(shell, id), 0) - own.reduce((sum, item) => sum + item.amount, 0)) < 1)
  assert.equal(direct(shell, 'foundation'), 0)
  const all = run(ALL)
  assert.ok(direct(all, 'foundation') > 0 && direct(all, 'mep') > direct(shell, 'mep'))
  assert.equal(all.allowances.some((item) => item.id === 'mep'), false, 'the first-fix allowance is inside the full MEP bill')
  // Drawing the internal walls by hand replaces the measured ones.
  const drawn = run(SHELL, [line({ quantity: 100, unitPrice: 50 })])
  assert.ok(drawn.bill.filter((item) => item.elementId === 'int-wall').every((item) => !item.inOffer))
})

test('dry cost: rates follow Costing until someone types one', () => {
  const source = (patch: Partial<SourceLine> = {}): SourceLine => ({ key: 'architecture:X', source: 'Architecture', code: 'X', description: '12 mm cement board', qty: 100, unit: 'm²', rate: 20, labourIn: false, ...patch })
  const first = mergeDryCost(null, [source(), source({ key: 'mep:Y', labourIn: true })])
  assert.equal(first.material.length, 2)
  assert.equal(first.labour.length, 1, 'no second labour row when the rate includes it')
  assert.equal(mergeDryCost(first, [source({ rate: 25 })]).material[0].rate, 25)
  first.material[0] = { ...first.material[0], rate: 18, rateTyped: true }
  const next = mergeDryCost(first, [source({ rate: 25, qty: 120 })])
  assert.deepEqual([next.material.length, next.material[0].rate, next.material[0].qty], [1, 18, 120])
  const gone = mergeDryCost(next, [])
  assert.deepEqual([gone.material.length, gone.material[0].qty, gone.labour.length], [1, 0, 0])
  assert.deepEqual(mergeDryCost(next, [source({ rate: 25, qty: 120 })]), next, 'a second pass changes nothing')
})

test('MEP: what is drawn is what is billed', () => {
  const { built, mep } = ONE
  for (const route of built.routes) assert.ok(Math.abs(pathLengthM(route.points) + (route.dropM ?? 0) - route.lengthM) < 0.02 || route.lengthM >= pathLengthM(route.points) - 0.02, route.id)
  for (const kind of ['lighting', 'power', 'data', 'refrigerant', 'cold', 'soil', 'fire-loop']) assert.ok(built.routes.some((route) => route.kind === kind), kind)
  const design = mep.design
  assert.ok(design.coolingKw > 60 && design.coolingKw < 120, `cooling ${design.coolingKw} kW for 519 m²`)
  assert.ok(built.circuits.length > 8)
  const two = measure(2).mep
  assert.ok(two.design.coolingKw > design.coolingKw * 1.9)
})

test('doors and windows: the client schedule is read in full and placed on the plan', () => {
  const texts = JSON.parse(readFileSync(new URL('./fixtures/schedule.json', import.meta.url), 'utf8'))
  const rows = readSchedule(texts)
  assert.deepEqual(
    rows.map((row) => `${row.tag} ${row.kind} ${row.widthMm}x${row.heightMm} ${row.qty}`),
    ['W1 window 1512x1412 13', 'V1 window 1512x612 2', 'D01 door 2012x2410 1', 'D02 door 2012x2410 1', 'D03 door 2012x2210 1', 'D04 door 912x2210 1', 'D05 door 1212x2210 4', 'D06 door 1212x2210 2', 'D07 door 2012x2210 1', 'D08 door 1212x2410 2'],
  )
  const list = findOpenings(PLAN, [{ key: 'a:3', sheet: 'A102', texts }])
  const count = (kind: string, external?: boolean) => list.rows.filter((row) => row.kind === kind && (external == null || row.external === external)).reduce((sum, row) => sum + row.qty, 0)
  assert.equal(list.from, 'schedule')
  assert.equal(list.wholeBuilding, false)
  assert.equal(count('window'), 15)
  assert.equal(count('door'), 13)
  assert.ok(list.rows.find((row) => row.tag === 'D01')?.external, 'the entrance is in an outside wall')
  assert.ok(!list.rows.find((row) => row.tag === 'D03')?.external, 'the store door is inside')
  assert.ok(list.rows.every((row) => row.marks.length === row.qty), 'every tag is placed')

  const plan = withOpenings({ ...PLAN, openings: list })
  assert.equal(plan.walls.flatMap((wall) => wall.openings).length, 28)
  const result = runArchitecture(architectureSource(plan, ONE.structure), { doorHeightMm: 2100, windowHeightMm: 1200 })
  const w1 = result.lines.find((line) => line.code.startsWith('DW-W1'))!
  assert.ok(Math.abs(w1.qty - 13 * 1.512 * 1.412) < 0.02)
  assert.equal(w1.rateKey, 'window-sliding')
  assert.equal(openingRate(list.rows.find((row) => row.tag === 'D05')!), 'door-panelled')
  assert.equal(openingRate(list.rows.find((row) => row.tag === 'D01')!), 'door-glazed')

  // A corrected list is used for this drawing only.
  const fixed = { base: openingsKey(list), rows: list.rows.map((row) => (row.tag === 'W1' ? { ...row, qty: 10 } : row)) }
  assert.equal(withOpenings({ ...PLAN, openings: list }, fixed).walls.flatMap((wall) => wall.openings).length, 25)
  assert.equal(withOpenings({ ...PLAN, openings: list }, { ...fixed, base: 'other' }).walls.flatMap((wall) => wall.openings).length, 28)
})

test('the selling price holds every offer line on the BOQ, whatever the old allowance switches say', () => {
  const steel = ONE.structure.result.totals
  const measured = { ...MEASURED, lgsGrossKg: Math.round(steel.grossLgsKg), lgsNetKg: Math.round(steel.netLgsKg), hrsKg: Math.round(steel.hrsKg), screws: Math.round(steel.screws), connectorsAed: Math.round(steel.connectorsAed), anchors: Math.round((steel.anchorsM10 ?? 0) + (steel.anchorsM8 ?? 0)), bill: ONE.bill, footprintM2: 518.51, storeys: 1 } as MeasuredQuantities
  for (const includeSteelAllowance of [true, false]) {
    for (const billScope of [SHELL, ALL]) {
      const base = context({ measured, billScope })
      const e = estimate({ ...base, commercials: { ...base.commercials, includeMep: false, includeSteelAllowance } })
      const system = (id: string) => e.systems.find((item) => item.id === id)!.direct
      assert.ok(system('steel') > 0, 'steel is priced')
      const billed = billTotals(e.bill).offer
      const inPrice = e.systems.reduce((sum, item) => sum + item.direct, 0)
      assert.ok(Math.abs(billed - inPrice) < 2, `${Math.round(billed)} on the BOQ, ${Math.round(inPrice)} in the price`)
    }
  }
})

test('subcontract nr units display as Number of items and store as nr', () => {
  assert.equal(displaySubcontractUnit('nr'), 'Number of items')
  assert.equal(displaySubcontractUnit('m²'), 'm²')
  assert.equal(storeSubcontractUnit('Number of items'), 'nr')
  assert.equal(storeSubcontractUnit('nr'), 'nr')
  assert.equal(storeSubcontractUnit('m²'), 'm²')
})

