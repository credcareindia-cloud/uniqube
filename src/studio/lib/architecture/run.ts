import { apiJson } from '../api'
import { ARCH_VERSION, emptyArchSettings } from './engine'
import type { ArchSettings, ArchState } from './types'

/** The saved architecture figures. A result from older rules reads as missing, so it is worked out again. */
export async function loadArchState(projectId: string): Promise<ArchState> {
  const remote = await apiJson<Partial<ArchState> | null>(`/api/projects/${projectId}/architecture`)
  const settings: ArchSettings = { ...emptyArchSettings(), ...(remote?.settings ?? {}) }
  return { version: remote?.version, settings, result: remote?.version === ARCH_VERSION && remote.result ? remote.result : null }
}

export async function saveArchState(projectId: string, state: ArchState) {
  await apiJson(`/api/projects/${projectId}/architecture`, {
    method: 'PUT',
    body: JSON.stringify({ version: state.version, settings: state.settings, result: state.result }),
  })
  const { bumpSidebarMarks } = await import('../sidebarMarks')
  bumpSidebarMarks()
}
