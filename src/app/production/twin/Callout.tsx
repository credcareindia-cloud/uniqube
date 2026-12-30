import { Html } from '@react-three/drei'
import { cn } from '@/lib/utils'
import type { Status } from '../plant'
import { STATUS } from '../status'

/** Normal stations stay quiet; only a slow or stopped one takes a status colour. */
const TONE: Record<Status, { code: string; detail: string; pin: string }> = {
  running: { code: 'bg-[var(--uq-ink)] text-white', detail: 'text-[var(--uq-muted)]', pin: 'bg-[var(--uq-ink)]' },
  slow: { code: 'bg-amber-400 text-[var(--uq-ink)]', detail: 'font-medium text-amber-800', pin: 'bg-amber-500' },
  stopped: { code: 'bg-red-600 text-white', detail: 'font-medium text-red-700', pin: 'bg-red-600' },
}

type CalloutProps = {
  /** The point being annotated, in world metres. */
  at: [x: number, y: number, z: number]
  /** Leader length in screen pixels, so rows of tags stay apart at every zoom. */
  leader: number
  /** Hang the tag to the left of its leader, for points near the right edge of the view. */
  hangLeft?: boolean
  /** Station number. Left out for equipment that is not a step in the line. */
  code?: string
  title: string
  detail: string
  /** Keep the detail neutral when it does not describe the status, such as an output count. */
  plainDetail?: boolean
  status: Status
  onClick: () => void
}

/** A drawing-style callout: a tag on a leader line, pinned to a point in the scene. */
export function Callout({ at, leader, hangLeft, code, title, detail, plainDetail, status, onClick }: CalloutProps) {
  const tone = TONE[status]
  return (
    <Html position={at} zIndexRange={[20, 0]} pointerEvents="none">
      <div className="absolute bottom-0 left-0 flex w-0 flex-col items-center">
        <button
          type="button"
          onClick={onClick}
          aria-label={`${title}, ${STATUS[status].label}, ${detail}`}
          className={cn(
            'pointer-events-auto flex w-max items-stretch overflow-hidden whitespace-nowrap rounded-[4px] border border-[#010127]/25 bg-white text-left shadow-[0_1px_3px_rgba(1,1,39,0.16)] transition-colors hover:border-[var(--uq-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]',
            hangLeft && '-translate-x-[16%]',
          )}
        >
          <span
            className={cn('flex shrink-0 items-center justify-center text-[11px] font-semibold tabular-nums', code ? 'w-7' : 'w-1', tone.code)}
            aria-hidden
          >
            {code}
          </span>
          <span className="block px-2 py-1">
            <span className="block text-[12px] font-semibold leading-4 text-[var(--uq-ink)]">{title}</span>
            <span className={cn('block text-[11px] leading-[14px] tabular-nums', plainDetail ? TONE.running.detail : tone.detail)}>{detail}</span>
          </span>
        </button>
        <span className="w-px bg-[#010127]/70" style={{ height: leader }} aria-hidden />
        <span className={cn('-mb-1 h-2 w-2 shrink-0 rounded-full ring-2 ring-white', tone.pin)} aria-hidden />
      </div>
    </Html>
  )
}
