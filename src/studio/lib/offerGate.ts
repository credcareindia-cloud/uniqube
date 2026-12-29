/**
 * What must be true before an offer can leave the building. The checks live in offerGateCore.ts
 * (pure, tested); this file gathers the engine results for one project.
 */
import { architectureBlocked } from './architecture/engine'
import { loadArchState } from './architecture/run'
import { loadEngineState } from './foundation/run'
import { mepBlocked } from './mep/engine'
import { loadMepState } from './mep/run'
import { loadSuperState } from './superstructure/run'
import type { GateInput, StageState } from './offerGateCore'

export { evaluateOfferGate, type GateInput, type OfferGate, type StageState } from './offerGateCore'

const stage = <T>(result: T | null | undefined, blocked: (value: T) => boolean): StageState => ({ ran: Boolean(result), blocked: result ? blocked(result) : false })

/** Engine results for one project, read fresh from the server. */
export async function loadStages(projectId: string): Promise<Pick<GateInput, 'foundation' | 'structure' | 'architecture' | 'mep' | 'scaleUnsure'>> {
  const engine = await loadEngineState(projectId)
  const [superState, arch, mep] = await Promise.all([loadSuperState(projectId, engine.inputs.storeyCount), loadArchState(projectId), loadMepState(projectId)])
  return {
    foundation: stage(engine.result, (r) => r.blocked),
    structure: stage(superState.result, (r) => r.blocked),
    architecture: stage(arch.result, architectureBlocked),
    mep: stage(mep.result, mepBlocked),
    scaleUnsure: Boolean(
      engine.result &&
        !engine.overrides.scaleConfirmed &&
        (engine.result.flags.some((flag) => flag.code === 'F-SCALE') || (engine.result.scale?.confidence ?? 1) < 0.6),
    ),
  }
}
