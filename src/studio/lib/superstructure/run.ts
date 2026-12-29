/**
 * Browser-side runner for the superstructure engine: loads the project state, reads the foundation
 * result, runs the engine and persists inputs, engineer decisions and the last result.
 */
import { apiJson } from '../api'
import { loadEngineState } from '../foundation/run'
import type { EngineResult } from '../foundation/types'
import { EMPTY_SUPER_OVERRIDES, defaultInputs, defaultLevelRow, runSuperstructure } from './engine.ts'
import { withAutoBeams } from './autoBeams'
import { defaultAllowances } from './rules.ts'
import type { LevelRow, SuperInputs, SuperOverrides, SuperResult } from './types.ts'

/** Raise this when a rule changes, so saved projects are worked out again. */
export const SUPER_RUN_VERSION = 2

export interface SuperState {
  version?: number
  inputs: SuperInputs
  overrides: SuperOverrides
  result: SuperResult | null
}

function withDefaults(parsed: Partial<SuperState>, storeyCount: number): SuperState {
  const base = defaultInputs(storeyCount)
  const inputs: SuperInputs = {
    ...base,
    ...(parsed.inputs ?? {}),
    settings: { ...base.settings, ...(parsed.inputs?.settings ?? {}) },
    suspendedFloor: { ...base.suspendedFloor, ...(parsed.inputs?.suspendedFloor ?? {}) },
    levels: (parsed.inputs?.levels?.length ? parsed.inputs.levels : base.levels).map((row, i, all) => ({ ...defaultLevelRow(i, i === all.length - 1), ...row })),
    roofSections: parsed.inputs?.roofSections ?? [],
    balconies: parsed.inputs?.balconies ?? [],
    parameterOverrides: parsed.inputs?.parameterOverrides ?? {},
  }
  const overrides: SuperOverrides = {
    ...EMPTY_SUPER_OVERRIDES,
    ...(parsed.overrides ?? {}),
    allowances: parsed.overrides?.allowances?.length ? parsed.overrides.allowances : defaultAllowances(),
  }
  return { version: parsed.version, inputs, overrides, result: parsed.result ?? null }
}

export async function loadSuperState(projectId: string, storeyCount: number): Promise<SuperState> {
  const remote = await apiJson<Partial<SuperState> | null>(`/api/projects/${projectId}/superstructure`)
  return withDefaults(remote?.inputs ? remote : {}, storeyCount)
}

export async function saveSuperState(projectId: string, state: SuperState) {
  await apiJson(`/api/projects/${projectId}/superstructure`, { method: 'PUT', body: JSON.stringify(state) })
  const { bumpSidebarMarks } = await import('../sidebarMarks')
  bumpSidebarMarks()
}

/** The foundation result this project's superstructure builds on. */
export async function loadFoundationForSuper(projectId: string): Promise<{ result: EngineResult | null; storeyCount: number }> {
  const state = await loadEngineState(projectId)
  return { result: state.result, storeyCount: state.inputs.storeyCount }
}

/** Resize the level table, keeping the rows already filled in. */
export function resizeLevels(levels: LevelRow[], count: number): LevelRow[] {
  const n = Math.max(1, Math.min(20, Math.floor(count)))
  const rows = Array.from({ length: n }, (_, i) => levels[i] ?? defaultLevelRow(i, i === n - 1))
  return rows.map((row, i) => {
    const isTop = i === n - 1
    const wasTop = i === levels.length - 1 && n !== levels.length
    if (isTop && !['flat_roof_truss', 'flat_roof_c_joist', 'pitched_roof'].includes(row.framingType)) return { ...row, framingType: 'flat_roof_truss' as const }
    if (!isTop && (wasTop || ['flat_roof_truss', 'flat_roof_c_joist', 'pitched_roof'].includes(row.framingType))) return { ...row, framingType: 'truss' as const, parapetHeightMm: null }
    return row
  })
}

export function runSuper(state: SuperState, foundation: EngineResult): SuperState {
  const overrides = withAutoBeams(foundation, state.inputs, state.overrides)
  const result = runSuperstructure({ foundation, inputs: state.inputs, overrides })
  return { ...state, version: SUPER_RUN_VERSION, overrides, result }
}
