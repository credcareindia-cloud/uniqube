import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  describeSelection,
  selectionFromFoundation,
  selectionFromSuper,
  selectionKey,
  validateProposal,
  type GeometrySelection,
} from '../src/studio/lib/geometrySelection.ts'
import type { EngineResult } from '../src/studio/lib/foundation/types.ts'
import type { SuperResult } from '../src/studio/lib/superstructure/types.ts'

const foundation = {
  ranAt: '2026-12-27T08:00:00.000Z',
  level: { drawingNo: 'A101', sourcePage: 2, fileId: 'file-1', name: 'GROUND FLOOR', id: 'A101', elevationMm: 0 },
  scale: { mmPerPt: 75, label: '≈1:215', method: 'auto', confidence: 0.5, samples: 21 },
  zones: [
    { id: 'Z1', levelId: 'A101', bbox: { x0: 0, y0: 0, x1: 4000, y1: 3000 }, Lx: 4000, Ly: 3000, boundingSupportIds: ['W1'], voidIds: [], roomIds: ['R1'] },
    { id: 'Z2', levelId: 'A101', bbox: { x0: 4000, y0: 0, x1: 8000, y1: 3000 }, Lx: 4000, Ly: 3000, boundingSupportIds: ['W2'], voidIds: [], roomIds: ['R2'] },
  ],
  walls: [
    { id: 'W1', levelId: 'A101', axis: 'h', pos: 0, a: 0, b: 4000, thickness: 150, length: 4000, isExternal: true, wallTypeTag: null, openings: [] },
    { id: 'W2', levelId: 'A101', axis: 'h', pos: 0, a: 4000, b: 8000, thickness: 150, length: 4000, isExternal: true, wallTypeTag: null, openings: [] },
  ],
} as unknown as EngineResult

const superstructure = {
  ranAt: '2026-12-27T08:01:00.000Z',
  levels: [{
    levelId: 'L1',
    wallRuns: [{ id: 'L1-WR1', levelId: 'L1', axis: 'h', pos: 0, a: 0, b: 4000, lengthMm: 4000, heightMm: 3000, status: 'LB', section: '600S162-54', external: true, openings: [], sourceWallIds: ['W1'] }],
    floor: { trussLines: [{ id: 'T1', direction: 'x', positionMm: 1500, zoneIds: ['Z1'], spansMm: [4000], pieces: [], totalMm: 4000 }] },
  }],
  suspendedFloor: null,
  hrsMarkups: [
    { id: 'HRS-SPAN-L1-Z1', entityIds: ['Z1'], status: 'suggested' },
    { id: 'HRS-SPAN-L1-Z2', entityIds: ['Z2'], status: 'suggested' },
  ],
} as unknown as SuperResult

function zoneSelection(): GeometrySelection {
  const picked = selectionFromFoundation('p91', foundation, 'zone', 'Z1')
  if ('error' in picked) throw new Error(picked.error)
  return picked
}

test('selection context names project, stage, revision and region', () => {
  const selection = zoneSelection()
  const text = describeSelection(selection)
  assert.match(text, /Project 91 \(p91\)/)
  assert.match(text, /Sub structure/)
  assert.match(text, /2026-12-27T08:00:00.000Z/)
  assert.match(text, /A101, page 2/)
  assert.match(text, /zone Z1/)
  assert.equal(selectionKey(selection), 'p91|sub_structure|2026-12-27T08:00:00.000Z|zone|Z1')
})

test('a span proposal stays on the selected floor area', () => {
  const selection = zoneSelection()
  const ok = validateProposal(selection, { foundation, superstructure }, {
    summary: 'Span this area left to right',
    change: { type: 'zone_direction', zoneId: 'Z1', direction: 'x' },
  })
  assert.equal('error' in ok, false)
  const other = validateProposal(selection, { foundation, superstructure }, {
    summary: 'Change the other area',
    change: { type: 'zone_direction', zoneId: 'Z2', direction: 'y' },
  })
  assert.match((other as { error: string }).error, /selected floor area/)
})

test('missing, stale and vanished selections are refused', () => {
  const selection = zoneSelection()
  assert.match((validateProposal(null, { foundation, superstructure }, { summary: 'x', change: { type: 'zone_direction', zoneId: 'Z1', direction: 'x' } }) as { error: string }).error, /Add to chat/)
  const stale = { ...selection, revision: { ...selection.revision, ranAt: '2026-12-26T08:00:00.000Z' } }
  assert.match((validateProposal(stale, { foundation, superstructure }, { summary: 'x', change: { type: 'zone_direction', zoneId: 'Z1', direction: 'x' } }) as { error: string }).error, /earlier drawing/)
  const gone = { ...foundation, zones: foundation.zones.filter((zone) => zone.id !== 'Z1') }
  assert.match((validateProposal(selection, { foundation: gone, superstructure }, { summary: 'x', change: { type: 'zone_direction', zoneId: 'Z1', direction: 'x' } }) as { error: string }).error, /no longer/)
})

test('a beam outside the selected area is refused', () => {
  const selection = zoneSelection()
  const outside = validateProposal(selection, { foundation, superstructure }, {
    summary: 'Add a beam in the next bay',
    change: { type: 'add_beam', axis: 'h', pos: 1500, a: 5000, b: 7000 },
  })
  assert.match((outside as { error: string }).error, /selected floor area/)
})

test('superstructure selection can target its own steel beam and not the next area', () => {
  const picked = selectionFromSuper('p91', foundation, superstructure, 'zone', 'Z1', 'L1')
  if ('error' in picked) throw new Error(picked.error)
  const ok = validateProposal(picked, { foundation, superstructure }, {
    summary: 'Accept the beam in this area',
    change: { type: 'hrs_decision', markupId: 'HRS-SPAN-L1-Z1', status: 'accepted' },
  })
  assert.equal('error' in ok, false)
  const other = validateProposal(picked, { foundation, superstructure }, {
    summary: 'Accept the beam in the next area',
    change: { type: 'hrs_decision', markupId: 'HRS-SPAN-L1-Z2', status: 'accepted' },
  })
  assert.match((other as { error: string }).error, /outside the selected area/)
})
