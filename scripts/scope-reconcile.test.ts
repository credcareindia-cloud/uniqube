import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProjectContext } from '../src/studio/lib/elements.ts'
import {
  applyFloorScope,
  buildingCostLabel,
  essentialInputs,
  factsFromPlainPages,
  scopeNeedsReconcile,
} from '../src/studio/lib/estimatorPrefill.ts'
import { evaluateOfferGate, type StageState } from '../src/studio/lib/offerGateCore.ts'
import { buildEstimate } from '../src/studio/lib/estimate.ts'
import type { ProjectContext } from '../src/studio/types.ts'

const accommodationPages = [
  { pageNumber: 1, fileName: 'accommodation.pdf', drawingNo: 'A100', title: 'COVER', text: 'COVER\nZUHA ISLAND' },
  { pageNumber: 2, fileName: 'accommodation.pdf', drawingNo: 'A101', title: 'GROUND FLOOR PLAN', text: 'GROUND FLOOR PLAN\nBUILT-UP AREA = 1264 M²\nUNIT-9\nUNIT-8' },
  { pageNumber: 3, fileName: 'accommodation.pdf', drawingNo: 'A102', title: 'FIRST FLOOR PLAN', text: 'FIRST FLOOR PLAN\nBUILT-UP AREA = 1179 M²' },
  { pageNumber: 4, fileName: 'accommodation.pdf', drawingNo: 'A103', title: 'SECOND FLOOR PLAN', text: 'SECOND FLOOR PLAN\nBUILT-UP AREA = 1179 M²' },
  { pageNumber: 5, fileName: 'accommodation.pdf', drawingNo: 'A104', title: 'ROOF PLAN', text: 'ROOF PLAN' },
  { pageNumber: 6, fileName: 'accommodation.pdf', drawingNo: 'ELV-1', title: 'ELEVATIONS', text: 'GROUND FLOOR+0.00\n1st FLOOR+3512\n2nd FLOOR+7024\nROOF FLOOR+10536' },
]

const STAGES: Record<'foundation' | 'structure' | 'architecture' | 'mep', StageState> = {
  foundation: { ran: true, blocked: false },
  structure: { ran: true, blocked: false },
  architecture: { ran: true, blocked: false },
  mep: { ran: true, blocked: false },
}

function scopedContext(patch: Partial<ProjectContext> = {}): ProjectContext {
  const facts = factsFromPlainPages(accommodationPages)
  return {
    ...emptyProjectContext(),
    client: 'Zuha',
    drawingFacts: facts,
    measured: { footprintM2: 1257.21, storeys: 1 } as ProjectContext['measured'],
    ...patch,
  }
}

test('reads three occupied floor plans and does not count the roof as a storey', () => {
  const facts = factsFromPlainPages(accommodationPages)
  assert.equal(facts.storeys, 3)
  assert.deepEqual(facts.floorPlans.map((plan) => plan.name), ['Ground floor', 'First floor', 'Second floor'])
  assert.equal(facts.floorPlans[0].statedGfaM2, 1264)
  assert.equal(facts.statedGfaUncertain, true)
  assert.equal(facts.floorHeightMm, 3512)
})

test('a one-floor estimate is not treated as the whole building when drawings show three floors', () => {
  const ctx = scopedContext()
  assert.equal(scopeNeedsReconcile(ctx), true)
  assert.equal(buildingCostLabel(ctx), 'Measured scope, cost')
  assert.ok(essentialInputs(ctx).some((item) => item.id === 'floors'))
})

test('keeping one floor is limited scope, not a whole-building result', () => {
  const ctx = applyFloorScope(scopedContext(), 'limited')
  assert.equal(ctx.floorScope, 'limited')
  assert.equal(ctx.floors.filter((floor) => floor.level >= 1).length, 1)
  assert.equal(buildingCostLabel(ctx), 'Limited scope, cost')
  assert.equal(scopeNeedsReconcile(ctx), false)
})

test('using the drawing floor count expands the estimate floors and still needs a rerun', () => {
  const ctx = applyFloorScope(scopedContext(), 'source')
  assert.equal(ctx.floorScope, 'matched')
  assert.deepEqual(ctx.floors.map((floor) => floor.name), ['Ground floor', 'First floor', 'Second floor'])
  assert.equal(ctx.rerun, true)
  assert.equal(scopeNeedsReconcile(ctx), true)
  assert.equal(buildingCostLabel(ctx), 'Measured scope, cost')
})

test('gate: unreconciled floor scope cannot look ready', () => {
  const ctx = scopedContext({
    commercials: { ...emptyProjectContext().commercials, ratesReviewedAt: '2026-11-10', commercialsReviewedAt: '2026-11-10' },
  })
  const estimate = buildEstimate({ lines: [], measurements: [], pageScales: {}, projectContext: ctx, priceSheet: [] })
  const gate = evaluateOfferGate({
    estimate,
    lines: [],
    priceSheet: [],
    context: ctx,
    documentsReady: true,
    ...STAGES,
    today: new Date('2026-11-16T09:00:00Z'),
  })
  assert.equal(gate.ready, false)
  assert.match(gate.blockers.join('\n'), /3 occupied floor plans/)
})
