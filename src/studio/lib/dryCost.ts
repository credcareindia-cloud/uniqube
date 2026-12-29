import { apiFetch, apiJson } from './api'
import { useAppStore } from '../store'
import { asDryCost, dryCostPrint, mergeDryCost, takeoffSources, DryCostConflict, type DryCostSheet, type SourceLine } from './dryCostCore'
import { billScopeOf, priceBill } from './engineBill'

export * from './dryCostCore'

/** Everything the offer pays for, with its rate: the measured lines and the takeoff lines. */
export function dryCostSources(): SourceLine[] {
  const { projectContext: ctx, priceSheet, lines } = useAppStore.getState()
  const bill = priceBill(ctx.measured?.bill ?? [], { priceSheet, commercials: ctx.commercials, scope: billScopeOf(ctx), takeoff: lines })
  return [
    ...bill
      .filter((line) => line.inOffer)
      .map((line) => ({ key: line.key, source: line.section, code: line.code, description: line.description, qty: line.qty, unit: line.unit, rate: line.rate, labourIn: line.labourIn })),
    ...takeoffSources(lines),
  ]
}

export async function loadDryCost(projectId: string): Promise<DryCostSheet | null> {
  const remote = await apiJson<unknown>(`/api/projects/${projectId}/dry-cost`)
  return asDryCost(remote)
}

/** Saves the sheet and returns its new `rev`. Throws DryCostConflict when a newer copy exists. */
export async function saveDryCost(projectId: string, sheet: DryCostSheet, rev: string | null = sheet.rev ?? null): Promise<string | null> {
  const res = await apiFetch(`/api/projects/${projectId}/dry-cost`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...sheet, rev }),
  })
  const saved = (await res.json().catch(() => null)) as { rev?: string; error?: string } | null
  if (res.status === 409) throw new DryCostConflict(saved?.error)
  if (!res.ok) throw new Error(saved?.error || 'Could not save the dry cost sheet.')
  const { syncMeasuredLabour } = await import('./measured')
  syncMeasuredLabour(projectId, sheet)
  const { bumpSidebarMarks } = await import('./sidebarMarks')
  bumpSidebarMarks()
  return saved?.rev ?? null
}

/** Put the latest engine quantities on the saved sheet, so an agent finds the rows without the page being open. */
export async function syncDryCost(projectId: string, dayRate: number): Promise<void> {
  const saved = await loadDryCost(projectId)
  if (useAppStore.getState().projectId !== projectId) return
  const sources = dryCostSources()
  if (!sources.length) return
  const before = dryCostPrint(saved)
  const merged = mergeDryCost(saved, sources, dayRate)
  if (dryCostPrint(merged) === before) return
  await saveDryCost(projectId, merged).catch((error) => {
    if (!(error instanceof DryCostConflict)) throw error
  })
}
