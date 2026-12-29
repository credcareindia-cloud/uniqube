import { runEstimate } from './autoRun'
import { applyPlanRevision } from './foundation/revise'
import { loadEngineState, saveEngineState } from './foundation/run'
import { loadSuperState, saveSuperState } from './superstructure/run'
import { validateProposal, type GeometryProposal, type GeometrySelection } from './geometrySelection'

export async function applyGeometryProposal(
  projectId: string,
  selection: GeometrySelection,
  proposal: GeometryProposal,
  user: string,
): Promise<{ ok: true; summary: string } | { error: string }> {
  if (selection.projectId !== projectId) return { error: 'This proposal belongs to another project.' }
  const foundation = await loadEngineState(projectId)
  const superState = await loadSuperState(projectId, foundation.inputs.storeyCount)
  const checked = validateProposal(selection, { foundation: foundation.result, superstructure: superState.result }, proposal)
  if ('error' in checked) return checked
  if (checked.selectionKey !== proposal.selectionKey) return { error: 'This proposal is for a different selection.' }

  const change = checked.change
  if (change.type === 'hrs_decision') {
    const current = superState.overrides.hrsDecisions[change.markupId] ?? { status: 'suggested' as const, section: null, kgPerM: null, lengthMm: null, quantity: null }
    const next = {
      ...current,
      status: change.status,
      section: change.section === undefined ? current.section : change.section,
      auto: change.status === 'suggested',
    }
    const saved = {
      ...superState,
      overrides: {
        ...superState.overrides,
        hrsDecisions: { ...superState.overrides.hrsDecisions, [change.markupId]: next },
        changeLog: [...superState.overrides.changeLog, { at: new Date().toISOString(), user, entity: 'selected area', from: 'chat proposal', to: checked.summary }].slice(-200),
      },
    }
    await saveSuperState(projectId, saved)
    if (!(await runEstimate(projectId))) return { error: 'The drawing could not be redrawn with that change.' }
    return { ok: true, summary: checked.summary }
  }

  const patch =
    change.type === 'zone_direction'
      ? { summary: checked.summary, directions: [{ zoneId: change.zoneId, direction: change.direction }] }
      : change.type === 'wall_class'
        ? { summary: checked.summary, wallClasses: [{ wallId: change.wallId, class: change.class }] }
        : change.type === 'wall_support'
          ? change.promote
            ? { summary: checked.summary, promoteWallIds: [change.wallId] }
            : { summary: checked.summary, demoteWallIds: [change.wallId] }
          : { summary: checked.summary, addBeams: [{ axis: change.axis, pos: change.pos, a: change.a, b: change.b }] }

  const applied = applyPlanRevision(foundation, patch, user)
  if ('error' in applied) return applied
  await saveEngineState(projectId, applied.state)
  if (!(await runEstimate(projectId))) return { error: 'The drawing could not be redrawn with that change.' }
  return { ok: true, summary: checked.summary }
}
