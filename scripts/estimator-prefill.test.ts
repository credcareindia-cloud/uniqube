import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProjectContext } from '../src/studio/lib/elements.ts'
import {
  applyEstimatorPrefill,
  applyGfaChoice,
  essentialInputs,
  factsFromPlainPages,
  fillAssumedInputs,
  gfaMismatch,
  mergeSheetFacts,
  type SheetFact,
} from '../src/studio/lib/estimatorPrefill.ts'
import type { ProjectContext } from '../src/studio/types.ts'

const adminPages = [
  {
    pageNumber: 1,
    fileName: 'admin.pdf',
    drawingNo: 'A000',
    title: 'COVER',
    text: ['DRAWING TITLE:', 'COVER', 'Admin Building', 'Markovo Island', 'BUILT-UP AREA = 516 m2'].join('\n'),
  },
  {
    pageNumber: 2,
    fileName: 'admin.pdf',
    drawingNo: 'A101',
    title: 'GROUND FLOOR - WALL TYPE',
    text: ['DRAWING TITLE:', 'GROUND FLOOR - WALL TYPE', 'Admin Building', 'Markovo Island', '1 : 70'].join('\n'),
  },
  {
    pageNumber: 5,
    fileName: 'admin.pdf',
    drawingNo: 'A104',
    title: 'ELEVATIONS',
    text: ['GROUND FLOOR', '0', 'ROOF', '3750', 'PARAPET', '4650', 'Admin Building', 'Markovo Island'].join('\n'),
  },
]

function sheet(partial: Partial<SheetFact> & Pick<SheetFact, 'pageNumber'>): SheetFact {
  return {
    drawingNo: partial.drawingNo ?? null,
    title: partial.title ?? null,
    project: partial.project ?? [],
    levels: partial.levels ?? [],
    statedAreas: partial.statedAreas ?? [],
    texts: partial.texts ?? [],
    schedule: partial.schedule ?? [],
    pageNumber: partial.pageNumber,
    fileName: partial.fileName ?? 'admin.pdf',
    scaleNotes: partial.scaleNotes,
  }
}

test('reads stated area, location, building and floor height from the admin drawing text', () => {
  const facts = factsFromPlainPages(adminPages)
  assert.equal(facts.statedGfaM2, 516)
  assert.equal(facts.location, 'Markovo Island')
  assert.equal(facts.buildingName, 'Admin Building')
  assert.equal(facts.floorHeightMm, 3750)
  assert.equal(facts.client, null)
  assert.equal(facts.statedScale, '1:70')
})

test('does not treat parapet as floor-to-floor height', () => {
  const facts = factsFromPlainPages(adminPages)
  assert.notEqual(facts.floorHeightMm, 4650)
})

test('reads a labelled client from the staff drawing title block', () => {
  const facts = mergeSheetFacts([
    sheet({
      pageNumber: 1,
      drawingNo: 'A001',
      texts: [
        { text: 'CLIENT', x: 700, y: 40, w: 40, h: 8 },
        { text: 'ZAYA ZUHA ISLAND REAL ESTATE DEVELOPMENT LLC', x: 700, y: 58, w: 180, h: 8 },
        { text: 'ZUHA ISLAND', x: 700, y: 90, w: 80, h: 8 },
        { text: '(MARKOVO ISLAND)', x: 700, y: 108, w: 90, h: 8 },
      ],
    }),
  ])
  assert.equal(facts.client, 'ZAYA ZUHA ISLAND REAL ESTATE DEVELOPMENT LLC')
  assert.match(facts.clientLabel ?? '', /title block/)
})

test('prefills empty location and drawing floor height without overwriting a typed client', () => {
  const facts = factsFromPlainPages(adminPages)
  const typed = applyEstimatorPrefill({ ...emptyProjectContext(), client: 'Typed Client' }, facts)
  assert.equal(typed.client, 'Typed Client')
  assert.equal(typed.location, 'Markovo Island')
  assert.equal(typed.floors[0].heightMm, 3750)
  assert.equal(typed.inputSources?.floorHeight?.kind, 'drawing')
  assert.equal(typed.floors[0].areaM2, undefined)
})

test('request client fills only an empty estimate client', () => {
  const empty = applyEstimatorPrefill(emptyProjectContext(), null, { client: 'Quote Client' })
  assert.equal(empty.client, 'Quote Client')
  assert.equal(empty.inputSources?.client?.kind, 'request')
  const kept = applyEstimatorPrefill({ ...emptyProjectContext(), client: 'Already typed' }, null, { client: 'Quote Client' })
  assert.equal(kept.client, 'Already typed')
})

test('mixed schedule heights stay mixed and do not become one verified door height', () => {
  const facts = mergeSheetFacts([
    sheet({
      pageNumber: 3,
      drawingNo: 'A102',
      schedule: [
        { tag: 'D01', kind: 'door', heightMm: 2210 },
        { tag: 'D02', kind: 'door', heightMm: 2012 },
        { tag: 'W1', kind: 'window', heightMm: 1412 },
      ],
    }),
  ])
  assert.deepEqual(facts.doorHeightsMm, [2012, 2210])
  const filled = fillAssumedInputs(applyEstimatorPrefill(emptyProjectContext(), facts))
  assert.equal(filled.ctx.jobInputs?.doorHeightMm, 2100)
  assert.ok(filled.assumed.includes('doorHeightMm'))
  assert.equal(filled.ctx.inputSources?.doorHeightMm?.kind, 'assumed')
})

test('usual defaults already stored are still marked assumed, not verified', () => {
  const ctx: ProjectContext = {
    ...emptyProjectContext(),
    jobInputs: {
      ...emptyProjectContext().jobInputs!,
      doorHeightMm: 2100,
      windowHeightMm: 1200,
      plinthAboveNglMm: 450,
      soilBearingKpa: 150,
      lineLoadKnM: 40,
      coolingWm2: 180,
    },
    measured: { assumed: [] } as ProjectContext['measured'],
  }
  const filled = fillAssumedInputs(ctx)
  assert.deepEqual(filled.assumed.sort(), ['coolingWm2', 'doorHeightMm', 'lineLoadKnM', 'plinthAboveNglMm', 'soilBearingKpa', 'windowHeightMm'].sort())
  assert.equal(filled.ctx.inputSources?.soilBearingKpa?.kind, 'assumed')
})

test('a generic floor area on another sheet is not treated as built-up GFA', () => {
  const facts = mergeSheetFacts([
    sheet({
      pageNumber: 1,
      fileName: 'synthetic.pdf',
      statedAreas: [{ text: 'FLOOR AREA 80 m²', m2: 80 }],
      texts: [{ text: 'FLOOR AREA 80 m²' }],
    }),
    sheet({
      pageNumber: 1,
      drawingNo: 'A000',
      statedAreas: [{ text: 'BUILT-UP AREA = 516 m2', m2: 516 }],
      texts: [{ text: 'BUILT-UP AREA = 516 m2' }],
    }),
  ])
  assert.equal(facts.statedGfaM2, 516)
  assert.equal(facts.statedGfaUncertain, false)
})

test('stated built-up area is not written over a measured footprint', () => {
  const facts = factsFromPlainPages(adminPages)
  const ctx = applyEstimatorPrefill({
    ...emptyProjectContext(),
    measured: { footprintM2: 518.51, storeys: 1 } as ProjectContext['measured'],
  }, facts)
  assert.equal(ctx.drawingFacts?.statedGfaM2, 516)
  assert.equal(ctx.measured?.footprintM2, 518.51)
  assert.equal(ctx.floors[0].areaM2, undefined)
  assert.equal(gfaMismatch(ctx), true)
  const needed = essentialInputs(ctx)
  assert.ok(needed.some((item) => item.id === 'gfa'))
  const chosen = applyGfaChoice(ctx, 'measured')
  assert.equal(chosen.gfaChoice, 'measured')
  assert.equal(chosen.floors[0].areaM2, undefined)
})

test('essential inputs omit currency and keep review items', () => {
  const filled = fillAssumedInputs(emptyProjectContext())
  const needed = essentialInputs(filled.ctx, { scaleUnsure: true, scaleLabel: '≈1:168' })
  assert.ok(needed.some((item) => item.id === 'client'))
  assert.ok(needed.some((item) => item.id === 'scale'))
  assert.ok(needed.some((item) => item.id === 'assumed'))
  assert.ok(needed.some((item) => item.id === 'commercials'))
  assert.equal(needed.some((item) => /currency|validity|unit/i.test(item.title)), false)
})
