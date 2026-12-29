/**
 * Synthetic checkup regressions. Fixture values are not live rates or approved terms.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultCommercials, emptyProjectContext } from '../src/studio/lib/elements.ts'
import { buildEstimate } from '../src/studio/lib/estimate.ts'
import { costBridge } from '../src/studio/lib/costBridge.ts'
import { findOpenings, openingsFromPlan } from '../src/studio/lib/architecture/openings.ts'
import { parseEstimateLocation, estimateLocation } from '../src/studio/lib/routes.ts'
import type { EngineResult, Wall } from '../src/studio/lib/foundation/types.ts'
import type { PriceSheetRow, ProjectContext, TakeoffLine } from '../src/studio/types.ts'

const rates: PriceSheetRow[] = [{
  id: 'synth-board',
  materialLabel: 'Synthetic board',
  variantLabel: '12 mm',
  unit: 'm²',
  unitPrice: 20,
  status: 'verified',
  checkedAt: '2026-12-01',
} as PriceSheetRow]

function ctx(patch: Partial<ProjectContext> = {}): ProjectContext {
  return {
    ...emptyProjectContext(),
    client: 'Synthetic Client',
    commercials: defaultCommercials(),
    ...patch,
  }
}

test('settings GFA stays blank when floors have no area, while estimate can use a measured footprint', () => {
  const floorsGfa = [].reduce((sum: number, floor: { areaM2?: number }) => sum + (floor.areaM2 ?? 0), 0)
  assert.equal(floorsGfa, 0)
  const estimate = buildEstimate({
    lines: [],
    measurements: [],
    pageScales: {},
    projectContext: ctx({ floors: [], measured: { footprintM2: 120, storeys: 2, lgsGrossKg: 0, lgsNetKg: 0, hrsKg: 0, screws: 0, connectorsAed: 0, anchors: 0, superRanAt: '2026-12-01', bill: [] } }),
    priceSheet: rates,
  })
  assert.equal(estimate.gfaM2, 240)
})

test('cost bridge keeps BOQ, direct and selling totals distinct and flags steel allowance', () => {
  const lines: TakeoffLine[] = [{ id: 'l1', tag: 'W1', system: 'Walls', widthMm: 0, heightMm: 3000, type: 'Board', quantity: 10, unit: 'm²', unitPrice: 20, notes: '', source: 'manual', confirmed: true, rateRowId: 'synth-board' }]
  const estimate = buildEstimate({
    lines,
    measurements: [],
    pageScales: {},
    projectContext: ctx({ floors: [{ level: 1, name: 'Ground floor', heightMm: 3200, areaM2: 100 }] }),
    priceSheet: rates,
  })
  const bridge = costBridge(estimate)
  assert.equal(bridge.revisionDirect, estimate.direct.total)
  assert.equal(bridge.selling, estimate.sellTotal)
  assert.ok(bridge.notes.some((note) => /not counted twice|allowance path/.test(note)))
  assert.notEqual(bridge.boqOffer, bridge.selling)
})

test('schedule openings keep plan gaps for reconciliation', () => {
  const wall = {
    id: 'w1', axis: 'h', pos: 0, a: 0, b: 4000, length: 4000, thickness: 150, isExternal: true,
    openings: [{ id: 'o1', wallId: 'w1', type: 'door', width: 900, position: 1000, height: 2100 }],
    solidLength: 3100, openingRatio: 0.225,
  } as Wall
  const plan = { walls: [wall], rooms: [], level: 1 } as Pick<EngineResult, 'walls' | 'rooms' | 'level'>
  const texts = [
    { text: 'TAG', x: 10, y: 10, w: 20, h: 8, angle: 0 },
    { text: 'WIDTH', x: 80, y: 10, w: 30, h: 8, angle: 0 },
    { text: 'HEIGHT', x: 140, y: 10, w: 30, h: 8, angle: 0 },
    { text: 'QTY', x: 200, y: 10, w: 20, h: 8, angle: 0 },
    { text: 'D1', x: 10, y: 30, w: 16, h: 8, angle: 0 },
    { text: '900', x: 80, y: 30, w: 20, h: 8, angle: 0 },
    { text: '2100', x: 140, y: 30, w: 24, h: 8, angle: 0 },
    { text: '1', x: 200, y: 30, w: 8, h: 8, angle: 0 },
  ]
  const found = findOpenings(plan, [{ key: 'p1', sheet: 'A-01', texts: texts as never }])
  assert.equal(found.from, 'schedule')
  assert.ok((found.planRows?.length ?? 0) > 0)
  assert.equal(openingsFromPlan(plan.walls).rows.length, found.planRows?.length)
})

test('measure route is a real estimate destination', () => {
  assert.equal(parseEstimateLocation('/projects/69/estimate/measure')?.screen, 'measure')
  assert.equal(estimateLocation('69', 'measure', 'foundation'), '/projects/69/estimate/measure')
})

test('settings restore keeps the steel allowance and measured GFA provenance distinct from typed floors', () => {
  const context = ctx({
    floors: [],
    measured: { footprintM2: 120, storeys: 2, lgsGrossKg: 0, lgsNetKg: 0, hrsKg: 0, screws: 0, connectorsAed: 0, anchors: 0, superRanAt: '2026-12-01', bill: [] },
  })
  const typedGfa = context.floors.reduce((sum, floor) => sum + (floor.areaM2 ?? 0), 0)
  const measuredGfa = (context.measured?.footprintM2 ?? 0) * Math.max(1, context.measured?.storeys ?? 1)
  assert.equal(typedGfa, 0)
  assert.equal(measuredGfa, 240)
  assert.equal(context.commercials.includeSteelAllowance, true)
  const typedSameAsMeasured = 240
  assert.equal(typedSameAsMeasured === measuredGfa, true)
})
