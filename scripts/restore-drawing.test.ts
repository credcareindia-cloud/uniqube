import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawingNameKey, studioHasDrawing } from '../src/studio/lib/restoreDrawingCore.ts'
import { shouldSkipEmptyDocumentPersist } from '../src/studio/lib/persistDocumentsCore.ts'

test('restore treats the same drawing name with or without .pdf as one file', () => {
  assert.equal(
    drawingNameKey('ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2.pdf'),
    drawingNameKey('ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2'),
  )
})

test('restore does not add a second copy when the estimate already holds the drawing bytes', () => {
  const docs = [{
    name: 'ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2',
    sourceName: 'ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2.pdf',
    file: { name: 'ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2.pdf', size: 3017100 },
  }]
  assert.equal(studioHasDrawing(docs, 'ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2.pdf'), true)
})

test('restore still loads the stored drawing when Documents is empty', () => {
  assert.equal(studioHasDrawing([], 'ZUHA_L SHAPE STAFF BUILDING_ARCH-R0 (07-09-2026) 2.pdf'), false)
})

test('an opening or restoring estimate does not save an empty Documents list over a stored drawing', () => {
  assert.equal(shouldSkipEmptyDocumentPersist({
    documentCount: 0,
    drawingsRestoring: true,
    openedWithDocuments: true,
    userClearedDocuments: false,
    restoreFailed: false,
  }), true)
  assert.equal(shouldSkipEmptyDocumentPersist({
    documentCount: 0,
    drawingsRestoring: false,
    openedWithDocuments: true,
    userClearedDocuments: false,
    restoreFailed: false,
  }), true)
  assert.equal(shouldSkipEmptyDocumentPersist({
    documentCount: 0,
    drawingsRestoring: false,
    openedWithDocuments: false,
    userClearedDocuments: false,
    restoreFailed: true,
  }), true)
})

test('removing the last PDF can still save an empty Documents list', () => {
  assert.equal(shouldSkipEmptyDocumentPersist({
    documentCount: 0,
    drawingsRestoring: false,
    openedWithDocuments: true,
    userClearedDocuments: true,
    restoreFailed: false,
  }), false)
})
