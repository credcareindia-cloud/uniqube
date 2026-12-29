import { apiJson } from '../api'
import { DEFAULT_SETTINGS, MEP_VERSION, runMep } from './engine'
import type { MepInputs, MepSettings, MepState } from './types'

export function emptyMepState(): MepState {
  const inputs: MepInputs = { drawings: [], legend: [], fixtures: [], marks: [], routes: [], circuits: [], units: [], settings: { ...DEFAULT_SETTINGS }, building: null }
  return { version: MEP_VERSION, inputs, result: runMep(inputs) }
}

/** Figures saved before routes were drawn carried a 20% allowance on guessed lengths. */
function settingsFrom(parsed: Partial<MepState>): MepSettings {
  const saved = (parsed.inputs?.settings ?? {}) as Partial<MepSettings>
  const old = !parsed.version
  const filled = Object.fromEntries(Object.entries(saved).filter(([key, value]) => value != null || !['coolingWm2', 'freshAirLsPerPerson', 'wetAirChanges'].includes(key)))
  return {
    ...DEFAULT_SETTINGS,
    ...filled,
    ...(old ? { allowancePct: saved.allowancePct === 20 || saved.allowancePct == null ? DEFAULT_SETTINGS.allowancePct : saved.allowancePct } : {}),
    sanitary: { ...DEFAULT_SETTINGS.sanitary, ...(saved.sanitary ?? {}) },
  }
}

function withDefaults(parsed: Partial<MepState>): MepState {
  const inputs: MepInputs = {
    drawings: (parsed.inputs?.drawings ?? []).map((drawing) => ({
      ...drawing,
      pageWidth: drawing.pageWidth || 0,
      pageHeight: drawing.pageHeight || 0,
    })),
    legend: parsed.inputs?.legend ?? [],
    fixtures: parsed.inputs?.fixtures ?? [],
    marks: parsed.inputs?.marks ?? [],
    routes: parsed.inputs?.routes ?? [],
    circuits: parsed.inputs?.circuits ?? [],
    units: parsed.inputs?.units ?? [],
    settings: settingsFrom(parsed),
    building: parsed.inputs?.building ?? null,
  }
  return { version: parsed.version, inputs, result: parsed.version === MEP_VERSION && parsed.result ? parsed.result : null }
}

export async function loadMepState(projectId: string): Promise<MepState> {
  const remote = await apiJson<Partial<MepState> | null>(`/api/projects/${projectId}/mep`)
  return remote?.inputs ? withDefaults(remote) : emptyMepState()
}

export async function saveMepState(projectId: string, state: MepState) {
  await apiJson(`/api/projects/${projectId}/mep`, { method: 'PUT', body: JSON.stringify(state) })
  const { bumpSidebarMarks } = await import('../sidebarMarks')
  bumpSidebarMarks()
}
