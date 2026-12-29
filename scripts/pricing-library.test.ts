/**
 * Isolated Pricing Library tests. Fixture values are synthetic.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { asPackageRegister, assemblyTotal, normalizeRegister } from '../src/studio/lib/packageRegisterModel.ts'
import {
  inferLabourCategory,
  inferLibraryCategory,
  inferPriceCategory,
  missingAmount,
  priceSheetOverview,
  priceTrace,
  registerOverview,
  registerTrace,
  statusLabel,
  verifyRegisterRows,
} from '../src/studio/lib/pricingLibrary.ts'
import { lookupUnitPrice } from '../src/studio/lib/priceSheet.ts'
import { isUnpriced, rateAmount } from '../src/studio/lib/rateCard.ts'
import { checkRate } from '../src/studio/lib/rateStatus.ts'
import type { PriceSheetRow } from '../src/studio/types.ts'

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/pricing-library.json', import.meta.url), 'utf8')) as {
  priceSheet: PriceSheetRow[]
  register: unknown
}

test('missing register amounts stay missing and are not treated as zero', () => {
  const register = normalizeRegister(FIXTURE.register)!
  assert.equal(register.library[1]?.rateAed, null)
  assert.equal(missingAmount(register.library[1]?.rateAed), true)
  assert.equal(register.labour[1]?.rateAed, null)
  assert.equal(register.subcontract[1]?.rateAed, null)
  const amount = register.subcontract[1]!.qty != null && register.subcontract[1]!.rateAed != null
    ? register.subcontract[1]!.qty * register.subcontract[1]!.rateAed
    : null
  assert.equal(amount, null)
})

test('assembly total stays unpriced when any part is missing', () => {
  const register = normalizeRegister(FIXTURE.register)!
  assert.equal(assemblyTotal(register.assemblies[0]!.parts), null)
  assert.equal(register.assemblies[0]!.totalAed, null)
  assert.equal(assemblyTotal([{ name: 'A', amountAed: 10 }, { name: 'B', amountAed: 2.5 }]), 12.5)
})

test('legacy registers keep existing rows and gain empty category lists', () => {
  const register = asPackageRegister(FIXTURE.register)!
  assert.equal(register.packages.length, 1)
  assert.equal(register.library.length, 2)
  assert.deepEqual(register.equipment, [])
  assert.deepEqual(register.logistics, [])
  assert.deepEqual(register.installation, [])
  assert.deepEqual(register.allowances, [])
  assert.equal(register.packages[0]?.costAed, 1000)
})

test('existing listed rates stay provisional until verified', () => {
  const listed = FIXTURE.priceSheet.find((row) => row.id === 'syn-material')!
  const unpriced = FIXTURE.priceSheet.find((row) => row.id === 'syn-unpriced')!
  assert.equal(isUnpriced(unpriced), true)
  assert.equal(rateAmount(unpriced), null)
  assert.equal(lookupUnitPrice(FIXTURE.priceSheet, 'boards', 'fc', '18'), undefined)
  assert.equal(lookupUnitPrice(FIXTURE.priceSheet, 'boards', 'fc', '12'), 21.5)
  assert.equal(checkRate(listed, new Date('2026-12-20')).ok, false)
  assert.equal(priceTrace(listed).status, 'provisional')
  assert.equal(statusLabel(priceTrace(listed).status), 'Provisional / unreviewed')
  assert.equal(priceTrace(unpriced).status, 'unpriced')
})

test('estimator categories cover materials, fabrication, installation and subcontract', () => {
  const register = normalizeRegister(FIXTURE.register)!
  assert.equal(inferPriceCategory(FIXTURE.priceSheet[0]!), 'materials')
  assert.equal(inferPriceCategory(FIXTURE.priceSheet[2]!), 'fabrication-labour')
  assert.equal(inferLibraryCategory(register.library[0]!), 'materials')
  assert.equal(inferLabourCategory(register.labour[0]!), 'fabrication-labour')
  assert.equal(inferLabourCategory(register.labour[1]!), 'installation')
})

test('register rows without a review stamp stay provisional', () => {
  const register = normalizeRegister(FIXTURE.register)!
  const priced = registerTrace({ amount: register.library[0]!.rateAed, unit: 'm²' }, register.source, register.currency)
  const blank = registerTrace({ amount: register.library[1]!.rateAed, unit: 'm²' }, register.source, register.currency)
  assert.equal(priced.status, 'provisional')
  assert.equal(blank.status, 'unpriced')
  const verified = verifyRegisterRows(register.library, ['lib-1'], 'Synthetic quote Q-1', new Date('2026-12-20'))
  assert.equal(verified[0]?.status, 'verified')
  assert.equal(verified[0]?.source, 'Synthetic quote Q-1')
  assert.equal(verified[1]?.status, undefined)
})

test('sourced fixture rows stay unreviewed and keep printed zeroes unpriced', () => {
  const sourced = JSON.parse(readFileSync(new URL('./fixtures/sourced-unreviewed.json', import.meta.url), 'utf8')) as {
    rates: Array<{ status: string; amount: number | null; printedAmount: number | null; sourceDocument: string; sourcePage: number }>
    rules: Array<{ status: string; sourceDocument: string }>
  }
  assert.ok(sourced.rates.length > 0)
  assert.ok(sourced.rates.every((row) => row.status === 'unreviewed'))
  assert.ok(sourced.rules.every((row) => row.status === 'unreviewed'))
  assert.ok(sourced.rates.some((row) => row.printedAmount === 0 && row.amount == null))
  assert.ok(sourced.rates.every((row) => row.sourceDocument && row.sourcePage >= 1))
})

test('overview counts unpriced and provisional inputs without inventing rates', () => {
  const sheet = priceSheetOverview(FIXTURE.priceSheet, new Date('2026-12-20'))
  assert.equal(sheet.records, 3)
  assert.equal(sheet.unpriced, 1)
  assert.equal(sheet.verified, 0)
  assert.ok(sheet.provisional >= 2)
  const register = registerOverview(normalizeRegister(FIXTURE.register)!)
  assert.ok(register.unpriced >= 3)
  assert.equal(register.verified, 0)
})
