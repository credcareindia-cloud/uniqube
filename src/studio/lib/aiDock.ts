/** What the AI chat is doing, shared with the shell, the pages it fills and the working border. */
import { useEffect } from 'react'
import { create } from 'zustand'

export type AiPage =
  | 'documents'
  | 'boq'
  | 'dry_cost'
  | 'offer'
  | 'settings'
  | 'packages'
  | 'rules'
  | 'memory'
  | 'revisions'
  | 'sub_structure'
  | 'super_structure'
  | 'architecture'
  | 'mep'

export const AI_PAGE_LABEL: Record<AiPage, string> = {
  documents: 'Documents',
  boq: 'BOQ',
  dry_cost: 'Dry cost',
  offer: 'Offer',
  settings: 'Settings',
  packages: 'Packages',
  rules: 'Rules',
  memory: 'Project memory',
  revisions: 'Revisions',
  sub_structure: 'Sub structure',
  super_structure: 'Super structure',
  architecture: 'Architecture',
  mep: 'MEP',
}

export interface AiTarget {
  page: AiPage
  /** Bill line, dry cost row or offer to scroll to and mark. */
  itemIds: string[]
  /** Settings field to open at. */
  field?: string
  documentId?: string
  pageNumber?: number
  seq: number
}

/** A row the agent is writing now, shown before the saved one arrives. */
export interface PendingRow {
  id: string
  page: AiPage
  text: string
  replaces?: string
}

export interface OfferPreview {
  subject?: string
  coverNote?: string
}

interface AiDockState {
  open: boolean
  /** Desktop: fills the workspace. Phone and tablet: the sheet covers the page. */
  full: boolean
  width: number
  /** A reply is running. */
  working: boolean
  /** The reply has started changing the estimate. Drives the border around the app. */
  editing: boolean
  /** What it is changing, for the status line. */
  activity: string | null
  activityPage: AiPage | null
  pending: PendingRow[]
  offerPreview: OfferPreview | null
  target: AiTarget | null
  /** The person moved to another page during a run, so the agent stops moving them around. */
  followed: boolean
  /** Goes up when saved rows changed outside the open page. */
  changes: number
  stop: (() => void) | null
}

const WIDTH_KEY = 'uq-ai-width'
const OPEN_KEY = 'uq-ai-open'
export const AI_MIN_WIDTH = 340

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private window */
  }
}

export const wideScreen = () => window.matchMedia('(min-width: 1024px)').matches

export const useAiDock = create<AiDockState>(() => ({
  open: stored(OPEN_KEY) === '1' && typeof window !== 'undefined' && wideScreen(),
  full: false,
  width: Math.max(AI_MIN_WIDTH, Number(stored(WIDTH_KEY)) || 420),
  working: false,
  editing: false,
  activity: null,
  activityPage: null,
  pending: [],
  offerPreview: null,
  target: null,
  followed: true,
  changes: 0,
  stop: null,
}))

const set = useAiDock.setState

export function setAiOpen(open: boolean) {
  store(OPEN_KEY, open ? '1' : '0')
  set(open ? { open } : { open, full: false })
}

export function setAiWidth(width: number, save = false) {
  set({ width })
  if (save) store(WIDTH_KEY, String(Math.round(width)))
}

let seq = 0

/** Open a page and mark what changed. `force` ignores that the person moved away, for their own clicks. */
export function showInApp(target: Omit<AiTarget, 'seq' | 'itemIds'> & { itemIds?: string[] }, force = false) {
  if (!force && !useAiDock.getState().followed) return
  seq += 1
  set({ target: { ...target, itemIds: target.itemIds ?? [], seq }, full: false, ...(force ? { followed: true } : {}) })
}

export function noteChange() {
  set((s) => ({ changes: s.changes + 1 }))
}

/** Scroll the open page to the agent's latest change and flash it. Waits for the row to be drawn. */
export function useAiTarget(page: AiPage, ready: boolean) {
  const target = useAiDock((s) => s.target)
  const active = target?.page === page ? target : null
  useEffect(() => {
    if (!active?.itemIds.length || !ready) return
    let tries = 0
    let timer = 0
    const marked: Element[] = []
    const look = () => {
      const found = active.itemIds.flatMap((id) => [...document.querySelectorAll(`[data-ai-id="${CSS.escape(id)}"]`)])
      if (found.length) {
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        found[found.length - 1].scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' })
        for (const node of found) {
          node.classList.add('is-ai-changed')
          marked.push(node)
        }
        timer = window.setTimeout(() => marked.forEach((node) => node.classList.remove('is-ai-changed')), 4000)
      } else if ((tries += 1) < 30) timer = window.setTimeout(look, 150)
    }
    look()
    return () => {
      window.clearTimeout(timer)
      marked.forEach((node) => node.classList.remove('is-ai-changed'))
    }
  }, [active, ready])
}
