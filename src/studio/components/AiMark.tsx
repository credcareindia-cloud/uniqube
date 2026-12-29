import clsx from 'clsx'

/** The UniQube cube, drawn small. Its faces light up in turn while the agent works. */
export function AiMark({ live = false, size = 16 }: { live?: boolean; size?: number }) {
  return (
    <svg className={clsx('ai-mark', live && 'is-live')} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2 21 7 12 12 3 7Z" />
      <path d="M3 8.6 11.2 13.2V22L3 17.4Z" />
      <path d="M21 8.6 12.8 13.2V22L21 17.4Z" />
    </svg>
  )
}
