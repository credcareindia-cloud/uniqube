/**
 * Keeps projectContext.measured in step with the engines: the steel weights, the full measured bill
 * and the labour from the dry cost sheet. Everything that shows a price reads this.
 */
import { useEffect } from 'react'
import { useAppStore } from '../store'
import type { MeasuredQuantities } from '../types'
import { architectureBlocked } from './architecture/engine'
import { loadArchState } from './architecture/run'
import { inScopeLabour, loadDryCost, type DryCostSheet } from './dryCost'
import { collectEngineBill } from './engineBill'
import { loadEngineState } from './foundation/run'
import { mepBlocked } from './mep/engine'
import { loadMepState } from './mep/run'
import { loadSuperState, type SuperState } from './superstructure/run'

const NO_STEEL = { lgsGrossKg: 0, lgsNetKg: 0, hrsKg: 0, screws: 0, connectorsAed: 0, anchors: 0, superRanAt: '' }

function current(projectId: string): MeasuredQuantities | null | undefined {
  const store = useAppStore.getState()
  if (store.projectId !== projectId) return undefined
  return store.projectContext.measured ?? null
}

/** Same text for the same figures, whatever order the database returned the fields in. */
function print(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  )
}

/** The figures without the time they were read, which must not count as a change. */
const figures = (value: MeasuredQuantities | null) => (value ? print({ ...value, labourSavedAt: undefined }) : '')

/** Every store change saves the project, and every save refreshes these. Writing equal figures would loop forever. */
function write(next: MeasuredQuantities | null) {
  const store = useAppStore.getState()
  if (figures(store.projectContext.measured ?? null) === figures(next)) return
  store.setProjectContext({ measured: next })
}

/** Steel figures from the super structure. A blocked result has none. */
export function steelFromSuper(state: SuperState | null): typeof NO_STEEL {
  const result = state?.result
  if (!result || result.blocked) return NO_STEEL
  const t = result.totals
  return {
    lgsGrossKg: Math.round(t.grossLgsKg),
    lgsNetKg: Math.round(t.netLgsKg),
    hrsKg: Math.round(t.hrsKg),
    screws: Math.round(t.screws),
    connectorsAed: Math.round(t.connectorsAed),
    anchors: Math.round((t.anchorsM10 ?? 0) + (t.anchorsM8 ?? 0)),
    superRanAt: result.ranAt,
  }
}

export function syncMeasuredLabour(projectId: string, sheet: DryCostSheet) {
  const was = current(projectId)
  if (was === undefined) return
  const labour = inScopeLabour(sheet)
  write({ ...(was ?? NO_STEEL), labourAed: labour.amount, labourGangDays: labour.gangDays, labourUnmatched: labour.unmatched, labourSavedAt: new Date().toISOString() })
}

/** Read the four saved results and the labour sheet, and put them on the project. */
export async function refreshMeasured(projectId: string): Promise<MeasuredQuantities | null> {
  // A result that failed to load is unknown, not zero: keep the figures already on the project.
  const engine = await loadEngineState(projectId)
  const [superState, arch, mep, dry] = await Promise.all([
    loadSuperState(projectId, engine.inputs.storeyCount),
    loadArchState(projectId),
    loadMepState(projectId),
    loadDryCost(projectId).catch(() => null),
  ])
  const was = current(projectId)
  if (was === undefined) return null
  const foundation = engine.result && !engine.result.blocked ? engine.result : null
  const labour = dry ? inScopeLabour(dry) : null
  if (!was && !engine.result && !superState.result && !arch.result && !mep.result && !labour?.amount) return null
  const next: MeasuredQuantities = {
    ...(was ?? NO_STEEL),
    ...steelFromSuper(superState),
    bill: collectEngineBill({
      foundation,
      structure: superState.result,
      architecture: arch.result && !architectureBlocked(arch.result) ? arch.result : null,
      mep: mep.result && !mepBlocked(mep.result) ? mep.result : null,
    }),
    footprintM2: engine.result?.footprint.areaM2 || undefined,
    storeys: engine.result ? engine.inputs.storeyCount : undefined,
    ...(labour ? { labourAed: labour.amount, labourGangDays: labour.gangDays, labourUnmatched: labour.unmatched, labourSavedAt: new Date().toISOString() } : {}),
  }
  write(next)
  return current(projectId) ?? null
}

/** Pull the measured quantities for the open project when a pricing view mounts. */
export function useMeasuredRefresh() {
  const projectId = useAppStore((s) => s.projectId)
  useEffect(() => {
    if (projectId) void refreshMeasured(projectId).catch(() => undefined)
  }, [projectId])
}
