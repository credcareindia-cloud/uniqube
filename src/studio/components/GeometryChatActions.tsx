import { setAiOpen } from '../lib/aiDock'
import type { GeometrySelection } from '../lib/geometrySelection'
import { useAppStore } from '../store'

export function GeometryChatActions({ selection }: { selection: GeometrySelection | null }) {
  const attached = useAppStore((s) => s.chatGeometry)
  if (!selection) return null
  const already = attached?.region.id === selection.region.id && attached.stage === selection.stage && attached.revision.ranAt === selection.revision.ranAt
  return (
    <div className="agents-chat__actions">
      <button
        type="button"
        className="os-btn os-btn--primary"
        onClick={() => {
          useAppStore.getState().setChatGeometry(selection)
          setAiOpen(true)
        }}
      >
        {already ? 'Added to chat' : 'Add to chat'}
      </button>
    </div>
  )
}
