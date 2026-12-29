/**
 * Isolated rate-card, units, commercial order and QTO reconciliation tests.
 * Fixture values are synthetic. They are not live rates or approved commercial terms.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { defaultCommercials, emptyProjectContext } from '../src/studio/lib/elements.ts'
import { buildEstimate } from '../src/studio/lib/estimate.ts'
import { evaluateOfferGate, type StageState } from '../src/studio/lib/offerGateCore.ts'
import { checkRate } from '../src/studio/lib/rateStatus.ts'
import { bumpRateVersion, componentDirect, isFreeRate, isUnpriced, quantityForRate, quantityInTier, rateAmount, rateAppliesToQuantity, rateKind, rateVersionId, splitDirectAmount } from '../src/studio/lib/rateCard.ts'
import { buildCommercialStack, commercialInputErrors, CommercialValidationError, marginGrossUp, markupSell } from '../src/studio/lib/commercialBuildUp.ts'
import { canonicalUnit, convertQty, roundSell, sameUnit } from '../src/studio/lib/units.ts'
import { openingAreaM2, reconcileOpeningAreas, unnamedTermFlags } from '../src/studio/lib/qtoReconcile.ts'
import { documentReadiness, documentsReadyForOffer } from '../src/studio/lib/documentReadiness.ts'
import { priceBill } from '../src/studio/lib/engineBill.ts'
import type { PriceSheetRow, TakeoffLine } from '../src/studio/types.ts'

const TODAY = new Date('2026-12-20T09:00:00Z')
const RATES = JSON.parse(readFileSync(new URL('./fixtures/rate-card.json', import.meta.url), 'utf8')) as { rows: PriceSheetRow[] }
const QTO = JSON.parse(readFileSync(new URL('./fixtures/qto-openings.json', import.meta.url), 'utf8')) as {
  openingSources: Array<{ id: string; label: string; areaM2: number; provenance: string }>
  unnamedTerms: Array<{ id: string; label: string; qty: number; unit: string; source: string }>
}

const done: StageState = { ran: true, blocked: false }
const STAGES = { foundation: done, structure: done, architecture: done, mep: done }

test('units: aliases convert and unknown pairs stay unconverted', () => {
  assert.equal(canonicalUnit('m2'), 'm²')
  assert.equal(canonicalUnit('nos'), 'nr')
  assert.equal(canonicalUnit('lm'), 'm')
  assert.ok(sameUnit('nr', 'nos'))
  assert.equal(convertQty(1, 'm²', 'sqft'), 10.7639)
  assert.equal(convertQty(2, 'sqft', 'm²')! * 10.7639 > 1.99, true)
  assert.equal(convertQty(1500, 'kg', 't'), 1.5)
  assert.equal(convertQty(3, 'nr', 'm²'), null)
  assert.equal(convertQty(3, 'box', 'nr', 12), 36)
})

test('rounding: money stays at 2 decimals and selling price to nearest 10', () => {
  assert.equal(roundSell(873248.402177216), 873250)
  assert.equal(roundSell(14), 10)
  assert.equal(roundSell(15), 20)
})

test('unpriced is not the same as a reviewed free rate', () => {
  const unpriced = RATES.rows.find((row) => row.id === 'bill__fixture-unpriced')!
  const free = RATES.rows.find((row) => row.id === 'bill__fixture-free')!
  assert.equal(rateKind(unpriced), 'unpriced')
  assert.equal(isUnpriced(unpriced), true)
  assert.equal(rateAmount(unpriced), null)
  assert.equal(rateKind(free), 'free')
  assert.equal(isFreeRate(free), true)
  assert.equal(rateAmount(free), 0)
  assert.equal(checkRate(unpriced, TODAY).label, 'unpriced')
  assert.equal(checkRate(free, TODAY).ok, true)
  assert.equal(checkRate(free, TODAY).label, 'free')
})

test('rate card keeps specification, source, validity, tier, basis and version history', () => {
  const board = RATES.rows.find((row) => row.id === 'fixture-board')!
  const steel = RATES.rows.find((row) => row.id === 'fixture-reviewed')!
  assert.equal(board.specification, '12 mm fibre-cement, square edge')
  assert.equal(board.supplier, 'Fixture Supplies')
  assert.equal(board.taxBasis, 'exclusive')
  assert.equal(board.deliveryBasis, 'ex-works')
  assert.equal(board.scopeBasis, 'supply only')
  assert.equal(quantityInTier(40, board), false)
  assert.equal(quantityInTier(80, board), true)
  assert.equal(checkRate(board, TODAY).ok, false)
  assert.equal(checkRate(steel, TODAY).ok, true)
  assert.equal(rateVersionId(steel), 'fixture-reviewed@v3')
  assert.equal(steel.history?.length, 2)
  const next = bumpRateVersion(steel, { unitPrice: 6.2 })
  assert.equal(next.version, 4)
  assert.equal(next.history?.at(-1)?.unitPrice, 6.1)
  const split = componentDirect(board)
  assert.equal(split.material, 14)
  assert.equal(split.fab, 5)
  assert.equal(split.install, 3.5)
  assert.equal(quantityForRate(10, 'm²', board), 10)
  assert.equal(quantityForRate(10, 'nr', board), null)
  assert.equal(rateAppliesToQuantity(40, 'm²', board).inTier, false)
  assert.equal(rateAppliesToQuantity(80, 'm2', board).inTier, true)
  const labour = splitDirectAmount({ ...board, labourCost: 2, procurementAllowance: 1 }, 25.5)
  assert.ok(Math.abs(labour.material + labour.fab + labour.install - 25.5) < 1e-9)
})

test('margin gross-up is not a markup on cost', () => {
  const cost = 100
  assert.ok(Math.abs(markupSell(cost, 15) - 115) < 1e-9)
  assert.ok(Math.abs(marginGrossUp(cost, 15) - 100 / 0.85) < 1e-9)
  assert.notEqual(markupSell(cost, 15), marginGrossUp(cost, 15))
})

test('studio-v1 calculation order stays contingency/design, finance, overhead, then margin gross-up', () => {
  const commercials = { ...defaultCommercials(), customsPct: 0, importedMaterialPct: 100 }
  const stack = buildCommercialStack({ directTotal: 1000, material: 600, commercials })
  assert.equal(stack.method, 'studio-v1')
  assert.ok(Math.abs(stack.contingency - 20) < 1e-9)
  assert.ok(Math.abs(stack.design - 20) < 1e-9)
  assert.ok(Math.abs(stack.finance - 1040 * 0.02) < 1e-9)
  const beforeOh = 1000 + 20 + 20 + 20.8
  assert.ok(Math.abs(stack.overhead - beforeOh * 0.15) < 1e-9)
  assert.ok(Math.abs(stack.costTotal - beforeOh * 1.15) < 1e-9)
  assert.ok(Math.abs(stack.sellTotal - stack.costTotal / (1 - 0.15 - 0.07)) < 1e-9)
  assert.ok(Math.abs(stack.margin / stack.sellTotal - 0.15) < 1e-9)
})

test('workbook-study order is direct, overhead, margin gross-up, then finance/contingency, then design/commission', () => {
  const commercials = { ...defaultCommercials(), buildUpMethod: 'workbook-study' as const, customsPct: 0 }
  const stack = buildCommercialStack({ directTotal: 1000, material: 600, commercials })
  assert.equal(stack.method, 'workbook-study')
  assert.ok(Math.abs(stack.overhead - 150) < 1e-9)
  const afterMargin = 1150 / 0.85
  assert.ok(Math.abs(stack.margin - (afterMargin - 1150)) < 1e-9)
  assert.ok(Math.abs(stack.finance - afterMargin * 0.02) < 1e-9)
  assert.ok(Math.abs(stack.contingency - afterMargin * 0.02) < 1e-9)
  const afterRisk = afterMargin * 1.04
  assert.ok(Math.abs(stack.design - afterRisk * 0.02) < 1e-9)
  assert.ok(Math.abs(stack.sellTotal - (afterRisk * 1.02) / 0.93) < 1e-9)
  const studio = buildCommercialStack({ directTotal: 1000, material: 600, commercials: defaultCommercials() })
  assert.notEqual(stack.sellTotal, studio.sellTotal)
})

test('default commercial percentages stay provisional and are not treated as reviewed policy', () => {
  const c = defaultCommercials()
  assert.equal(c.commercialsReviewedAt, '')
  assert.equal(c.ratesReviewedAt, '')
  assert.match(c.assumptionNote || '', /Provisional/)
})

test('QTO opening areas keep each source and flag the discrepancy', () => {
  const recon = reconcileOpeningAreas(QTO.openingSources)
  assert.equal(recon.matched, false)
  assert.ok(recon.deltaM2 > 3)
  assert.match(recon.flags.join('\n'), /do not treat them as the same quantity/)
  assert.equal(recon.sources.length, 3)
  assert.equal(openingAreaM2(1500, 1400, 2), 4.2)
  assert.match(unnamedTermFlags(QTO.unnamedTerms).join('\n'), /Unnamed QTO term extra-1/)
})

test('estimate links quantities to rate versions and flags opening reconciliation', () => {
  const ctx = {
    ...emptyProjectContext(),
    client: 'Fixture Client',
    floors: [{ level: 1, name: 'Ground floor', heightMm: 3200, areaM2: 100 }],
    commercials: { ...defaultCommercials(), ratesReviewedAt: '2026-12-15', commercialsReviewedAt: '2026-12-15' },
  }
  const lines: TakeoffLine[] = [{ id: 'l1', tag: 'B1', system: 'Walls', widthMm: 0, heightMm: 3000, type: 'Board', quantity: 80, unit: 'm²', unitPrice: 22.5, notes: '', source: 'manual', confirmed: true, rateRowId: 'fixture-board' }]
  const estimate = buildEstimate({
    lines,
    measurements: [],
    pageScales: {},
    projectContext: ctx,
    priceSheet: RATES.rows,
    openingSources: QTO.openingSources,
  })
  assert.equal(estimate.rateLinks[0]?.rateVersion, 'fixture-board@v1')
  assert.equal(estimate.qto.openingReconciliation.matched, false)
  assert.equal(estimate.assumptionsProvisional, false)
})

test('offer gate blocks unreviewed rates, provisional commercials and unmatched openings', () => {
  const ctx = {
    ...emptyProjectContext(),
    client: 'Fixture Client',
    floors: [{ level: 1, name: 'Ground floor', heightMm: 3200, areaM2: 100 }],
    commercials: { ...defaultCommercials(), ratesReviewedAt: '2026-12-15' },
  }
  const lines: TakeoffLine[] = [{ id: 'l1', tag: 'B1', system: 'Walls', widthMm: 0, heightMm: 3000, type: 'Board', quantity: 80, unit: 'm²', unitPrice: 22.5, notes: '', source: 'manual', confirmed: true, rateRowId: 'fixture-board' }]
  const estimate = buildEstimate({ lines, measurements: [], pageScales: {}, projectContext: ctx, priceSheet: RATES.rows, openingSources: QTO.openingSources })
  const gate = evaluateOfferGate({ estimate, lines, priceSheet: RATES.rows, context: ctx, ...STAGES, today: TODAY, documentsReady: true })
  assert.equal(gate.ready, false)
  const stops = gate.blockers.join('\n')
  assert.match(stops, /unreviewed|available default/)
  assert.match(stops, /provisional/)
  assert.match(stops, /Opening area differs/)
  for (const [override, expected] of [[{ marginPct: 91 }, /calculation limit/], [{ marginPct: 90, commissionPct: 6 }, /calculation limit/], [{ overheadPct: Number.NaN }, /finite/], [{ importedMaterialPct: 101 }, /between 0 and 100/]] as const) {
    const invalidContext = { ...ctx, commercials: { ...ctx.commercials, ...override, commercialsReviewedAt: '2026-12-15' } }
    const invalidEstimate = buildEstimate({ lines, measurements: [], pageScales: {}, projectContext: invalidContext, priceSheet: RATES.rows, openingSources: QTO.openingSources })
    const invalidGate = evaluateOfferGate({ estimate: invalidEstimate, lines, priceSheet: RATES.rows, context: invalidContext, ...STAGES, today: TODAY, documentsReady: true })
    assert.equal(invalidGate.ready, false)
    assert.match(invalidGate.blockers.join('\n'), expected)
    assert.equal(Number.isFinite(invalidEstimate.sellTotal), false)
  }
  for (const badEstimate of [{ ...estimate, sellTotal: Infinity }, { ...estimate, sellRounded: Infinity }, { ...estimate, sellTotal: Number.NaN }]) {
    const invalidGate = evaluateOfferGate({ estimate: badEstimate, lines, priceSheet: RATES.rows, context: ctx, ...STAGES, today: TODAY, documentsReady: true })
    assert.equal(invalidGate.ready, false)
    assert.match(invalidGate.blockers.join('\n'), /Calculated total is not finite/)
  }
  const unreadGate = evaluateOfferGate({ estimate, lines, priceSheet: RATES.rows, context: ctx, ...STAGES, today: TODAY, documentsReady: false })
  assert.equal(unreadGate.ready, false)
  assert.match(unreadGate.blockers.join('\n'), /Drawings are not ready/)
})


test('bill pricing converts matching units and leaves an unconvertible unit unpriced', () => {
  const sheet = [{ ...RATES.rows.find((row) => row.id === 'fixture-board')!, id: 'bill__fixture-board' }]
  const convertible = priceBill(
    [{ key: 'c', section: 'Architecture', group: 'Walls', system: 'wall', scope: 'shell', code: 'B1', description: 'Board', unit: 'm²', net: 80, qty: 80, waste: 0, rateKey: 'fixture-board', elementId: null, note: '' }],
    { priceSheet: sheet, commercials: defaultCommercials(), scope: { sub: false, finishes: false, mep: false }, takeoff: [] },
  )
  assert.equal(convertible[0]?.rate, 22.5)
  assert.equal(convertible[0]?.amount, 1800)
  const blocked = priceBill(
    [{ key: 'd', section: 'Architecture', group: 'Walls', system: 'wall', scope: 'shell', code: 'B2', description: 'Board count', unit: 'nr', net: 4, qty: 4, waste: 0, rateKey: 'fixture-board', elementId: null, note: '' }],
    { priceSheet: sheet, commercials: defaultCommercials(), scope: { sub: false, finishes: false, mep: false }, takeoff: [] },
  )
  assert.equal(blocked[0]?.rate, null)
})

test('bill pricing treats a free rate as zero and an unpriced row as missing', () => {
  const bill = [
    { key: 'a', section: 'Architecture' as const, group: 'Openings', system: 'openings' as const, scope: 'shell' as const, code: 'F1', description: 'Free sample', unit: 'nr', net: 1, qty: 1, waste: 0, rateKey: 'fixture-free', elementId: null, note: '' },
    { key: 'b', section: 'Architecture' as const, group: 'Walls', system: 'wall' as const, scope: 'shell' as const, code: 'U1', description: 'Unpriced board', unit: 'm²', net: 10, qty: 10, waste: 0, rateKey: 'fixture-unpriced', elementId: null, note: '' },
  ]
  const priced = priceBill(bill, { priceSheet: RATES.rows, commercials: defaultCommercials(), scope: { sub: false, finishes: false, mep: false }, takeoff: [] })
  assert.equal(priced[0]?.rate, 0)
  assert.equal(priced[0]?.amount, 0)
  assert.equal(priced[1]?.rate, null)
})

const READ_ANALYSIS = { fileName: 'synthetic.pdf', pageCount: 1, overall: 'normal' as const, pages: [], poorCount: 0, scannedCount: 0, normalCount: 1 }

test('document readiness distinguishes missing, read and reviewed', () => {
  assert.equal(documentReadiness([]).status, 'missing')
  assert.equal(documentReadiness([{ status: 'ready', category: 'drawing', analysis: READ_ANALYSIS }]).status, 'read')
  assert.equal(documentReadiness([{ status: 'ready', category: 'drawing', analysis: READ_ANALYSIS }], true).status, 'reviewed')
  assert.equal(documentReadiness([{ status: 'reading', category: 'drawing' }]).status, 'reading')
})

test('non-finite rates remain unpriced', () => {
  for (const unitPrice of [Infinity, -Infinity, Number.NaN]) {
    const row = { unitPrice, zeroRated: true }
    assert.equal(rateKind(row), 'unpriced')
    assert.equal(rateAmount(row), null)
  }
})

test('invalid commercial percentages raise validation errors and do not change the price by clamping', () => {
  const valid = defaultCommercials()
  const clampedWouldBe = buildCommercialStack({ directTotal: 1000, material: 0, commercials: { ...valid, marginPct: 90, commissionPct: 5, customsPct: 0 } })
  for (const commercials of [
    { ...valid, marginPct: 91 },
    { ...valid, marginPct: -1 },
    { ...valid, overheadPct: Number.NaN },
    { ...valid, financePct: Number.POSITIVE_INFINITY },
    { ...valid, commissionPct: 6, marginPct: 90 },
    { ...valid, importedMaterialPct: 140 },
  ]) {
    assert.ok(commercialInputErrors(commercials).length > 0)
    assert.throws(() => buildCommercialStack({ directTotal: 1000, material: 600, commercials }), CommercialValidationError)
  }
  assert.throws(() => marginGrossUp(100, 91), CommercialValidationError)
  assert.ok(clampedWouldBe.sellTotal > 0)
  assert.notEqual(commercialInputErrors({ ...valid, marginPct: 91 }).length, 0)
})

test('unread, incomplete, error and bid-only documents are not labeled read or reviewed', () => {
  assert.equal(documentReadiness([{ status: 'reading', category: 'drawing' }], true).status, 'reading')
  assert.equal(documentReadiness([{ status: 'error', category: 'drawing' }], true).status, 'error')
  assert.equal(documentReadiness([{ status: 'ready', category: 'drawing', analysis: null }], true).status, 'reading')
  assert.equal(documentReadiness([{ status: 'ready', category: 'drawing' }], true).status, 'reading')
  assert.equal(documentReadiness([{ status: 'ready', category: 'bid', analysis: READ_ANALYSIS }], true).status, 'missing')
  assert.equal(documentReadiness([{ status: 'ready', category: 'drawing', analysis: READ_ANALYSIS }, { status: 'reading', category: 'drawing' }], true).status, 'reading')
  assert.equal(documentsReadyForOffer([{ status: 'ready', category: 'drawing', analysis: null }]), false)
  assert.equal(documentsReadyForOffer([{ status: 'ready', category: 'drawing' }]), false)
  assert.equal(documentsReadyForOffer([{ status: 'reading', category: 'drawing' }]), false)
  assert.equal(documentsReadyForOffer([{ status: 'ready', category: 'drawing', analysis: READ_ANALYSIS }]), true)
})

test('incomplete or invalid opening sources cannot match and are not discarded', () => {
  const a = { id: 'a', label: 'A', areaM2: 1, provenance: 'synthetic' }
  const b = { ...a, id: 'b', label: 'B' }
  for (const sources of [[], [a], [a, b, { ...a, id: 'c', areaM2: Number.NaN }], [a, { ...b, areaM2: -1 }]]) {
    const recon = reconcileOpeningAreas(sources)
    assert.equal(recon.matched, false)
    assert.equal(recon.sources.length, sources.length)
    assert.ok(recon.flags.length)
  }
  assert.equal(reconcileOpeningAreas([a, b]).matched, true)
  assert.equal(reconcileOpeningAreas([a, b], -1).matched, false)
  assert.match(reconcileOpeningAreas([a]).flags.join('\n'), /not a confirmed match/)
})

test('opening dimensions reject invalid inputs', () => {
  for (const value of [-1, Number.NaN, Infinity, -Infinity]) assert.throws(() => openingAreaM2(value, 1000, 1), RangeError)
  assert.throws(() => openingAreaM2(Number.MAX_VALUE, Number.MAX_VALUE, 1), RangeError)
  assert.equal(openingAreaM2(0, 1400, 2), 0)
  assert.match(unnamedTermFlags([{ id: 'bad', label: 'Named', qty: Number.NaN, unit: '', source: 'synthetic' }]).join('\n'), /invalid quantity/)
  assert.match(unnamedTermFlags([{ id: 'bad', label: 'Named', qty: Number.NaN, unit: '', source: 'synthetic' }]).join('\n'), /no unit/)
})

