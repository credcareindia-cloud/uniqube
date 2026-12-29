import { apiJson } from './api'
import { matchesLibraryQuery } from './pricingLibrary'

export interface SourcedRate {
  id: string
  category: string
  group: string
  code: string | null
  description: string
  unit: string
  quantityText: string
  amount: number | null
  printedAmount: number | null
  currency: string
  scope: string
  sourceDocument: string
  sourcePage: number
  sourceDate: string
  sourceHash: string
  status: 'unreviewed'
  notes: string
}

export interface SourcedRule {
  id: string
  name: string
  value: number | number[] | null
  unit: string | null
  sourceStatus: string
  sourceDocument: string
  sourceVersion: string
  sourceDate: string
  sourceHash: string
  status: 'unreviewed'
  notes: string
}

export async function loadSourcedRates(): Promise<SourcedRate[]> {
  const body = await apiJson<{ rows?: SourcedRate[] }>('/api/sourced-rates')
  return Array.isArray(body.rows) ? body.rows.map((row) => ({ ...row, status: 'unreviewed' })) : []
}

export async function loadSourcedRules(): Promise<SourcedRule[]> {
  const body = await apiJson<{ rows?: SourcedRule[] }>('/api/sourced-rules')
  return Array.isArray(body.rows) ? body.rows.map((row) => ({ ...row, status: 'unreviewed' })) : []
}

export function filterSourcedRates(rows: SourcedRate[], query: string) {
  return rows.filter((row) =>
    matchesLibraryQuery(query, [row.group, row.code, row.description, row.unit, row.scope, row.sourceDocument, row.notes, row.sourceDate]),
  )
}
