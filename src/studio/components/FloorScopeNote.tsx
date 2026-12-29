import { estimateStoreys, scopeNeedsReconcile, sourceStoreys } from '../lib/estimatorPrefill'
import { useAppStore } from '../store'

/** Disclose a one-floor or partial result when the drawings show more occupied floors. */
export function FloorScopeNote({ measuredFloors, stage }: { measuredFloors?: number; stage: string }) {
  const ctx = useAppStore((s) => s.projectContext)
  const source = sourceStoreys(ctx)
  if (!source) return null
  const current = measuredFloors ?? ctx.measured?.storeys ?? estimateStoreys(ctx)
  const plans = ctx.drawingFacts?.floorPlans?.map((plan) => plan.name).join(', ')
  if (ctx.floorScope === 'limited') {
    return (
      <p className="fe__muted">
        This estimate is limited scope. The drawings show {source} occupied floor plan{source === 1 ? '' : 's'}
        {plans ? ` (${plans})` : ''}. {stage} figures are not a whole-building result.
      </p>
    )
  }
  if (!scopeNeedsReconcile(ctx) && current === source) return null
  return (
    <p className="fe__muted">
      Drawings show {source} occupied floor plan{source === 1 ? '' : 's'}
      {plans ? ` (${plans})` : ''}. This {stage} currently measures {current} floor{current === 1 ? '' : 's'}
      {stage === 'super structure' && current === 1 ? ', with the roof above that one floor' : ''}. It is not a complete building result until the source scope is reconciled and reviewed.
    </p>
  )
}
