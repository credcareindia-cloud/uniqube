/** Skip a save that would empty Documents unless the estimator removed the last PDF. */
export function shouldSkipEmptyDocumentPersist(input: {
  documentCount: number
  drawingsRestoring: boolean
  openedWithDocuments: boolean
  userClearedDocuments: boolean
  restoreFailed: boolean
}): boolean {
  if (input.documentCount > 0) return false
  if (input.userClearedDocuments) return false
  return input.drawingsRestoring || input.openedWithDocuments || input.restoreFailed
}
