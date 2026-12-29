import { Check, ChevronDown, Clock, Menu, Plus, Trash2, X } from 'lucide-react'
import { SCOPE_AGENTS } from '../lib/agentScopes'
import { useRevisionStatus } from '../lib/revisions'
import { useSidebarMarks, type SidebarMarks } from '../lib/sidebarMarks'
import { openSettings, useSettingsDialog } from '../lib/settingsDialog'
import { SettingsDialogHost } from './CreateEstimatePage'
import { AiDock, AiWorkingFrame } from './AiDock'
import { useAiDock } from '../lib/aiDock'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { readIndex, refreshIndex } from '../lib/projectLibrary'
import type { ProjectIndexItem } from '../lib/projectRecord'
import { useAppStore } from '../store'

export type OsScreen = 'projects' | 'guide' | 'create' | 'agents' | 'boq' | 'dry-cost' | 'costing' | 'packages' | 'rules' | 'share' | 'setup' | 'documents' | 'memory' | 'revisions' | 'factory' | 'measure'

export type AgentFocus = 'foundation' | 'structure' | 'architecture' | 'mep'

export interface OsUser {
  name: string
  email: string
}

const SESSION_KEY = 'uniqube-os-session'

export function readSession(): OsUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as OsUser
    if (!parsed?.email || !parsed?.name) return null
    return parsed
  } catch {
    return null
  }
}

export function writeSession(user: OsUser | null) {
  try {
    if (user) localStorage.setItem(SESSION_KEY, JSON.stringify(user))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
}

const CONTEXT: Array<{ id: OsScreen; label: string; mark: keyof SidebarMarks }> = [
  { id: 'setup', label: 'Settings', mark: 'setup' },
  { id: 'packages', label: 'Pricing Library', mark: 'packages' },
  { id: 'rules', label: 'Rules', mark: 'rules' },
  { id: 'memory', label: 'Project memory', mark: 'memory' },
]

const OUTPUT: Array<{ id: OsScreen; label: string; mark: keyof SidebarMarks }> = [
  { id: 'boq', label: 'BOQ', mark: 'boq' },
  { id: 'dry-cost', label: 'Dry cost', mark: 'dryCost' },
]

const VERIFICATION: Array<{ id: OsScreen; label: string; mark: keyof SidebarMarks }> = [
  { id: 'share', label: 'Offer', mark: 'share' },
  { id: 'revisions', label: 'Revisions', mark: 'revisions' },
]

export function ProjectSwitcher({
  currentId,
  currentName,
  onOpen,
  onNew,
  onDelete,
}: {
  currentId: string | null
  currentName: string
  onOpen: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => Promise<void>
}) {
  const [items, setItems] = useState<ProjectIndexItem[]>(() => readIndex())
  const [open, setOpen] = useState(false)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const label = currentId
    ? currentName.trim() || items.find((item) => item.id === currentId)?.name || 'Project'
    : 'Projects'

  useEffect(() => {
    let cancelled = false
    refreshIndex()
      .then((list) => {
        if (!cancelled) setItems(list)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [currentId, currentName])

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (pendingId) {
        setPendingId(null)
        setDeleteError(null)
        return
      }
      setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, pendingId])

  const confirmDelete = async (id: string) => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await onDelete(id)
      setItems(readIndex())
      setPendingId(null)
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the project')
    } finally {
      setDeleting(false)
    }
  }

  const choices = currentId && !items.some((item) => item.id === currentId)
    ? [{ id: currentId, name: label, createdAt: '', updatedAt: '', lineCount: 0, fileCount: 0 }, ...items]
    : items

  return (
    <div className="os-switch" ref={root}>
      <button
        type="button"
        className="os-switch__btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{label}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <ul className="os-switch__menu" role="listbox" aria-label="Projects">
          {choices.length === 0 && <li className="os-switch__empty">No saved projects</li>}
          {choices.map((item) => (
            <li key={item.id}>
              {pendingId === item.id ? (
                <div className="os-switch__confirm">
                  <p>Delete {item.name}?</p>
                  {deleteError && <p className="os-switch__confirm-error">{deleteError}</p>}
                  <div>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => {
                        setPendingId(null)
                        setDeleteError(null)
                      }}
                    >
                      Cancel
                    </button>
                    <button type="button" className="os-switch__confirm-yes" disabled={deleting} onClick={() => void confirmDelete(item.id)}>
                      {deleting ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="os-switch__item">
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.id === currentId}
                    className={clsx('os-switch__open', item.id === currentId && 'is-on')}
                    onClick={() => {
                      setOpen(false)
                      onOpen(item.id)
                    }}
                  >
                    {item.name}
                  </button>
                  <button
                    type="button"
                    className="os-switch__delete"
                    aria-label={`Delete ${item.name}`}
                    onClick={() => {
                      setDeleteError(null)
                      setPendingId(item.id)
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </li>
          ))}
          <li className="os-switch__new">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onNew()
              }}
            >
              New project
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

function RailItem({
  label,
  done,
  on,
  disabled,
  title,
  onClick,
}: {
  label: string
  done: boolean
  on: boolean
  disabled?: boolean
  title?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={clsx('is-nested', 'est-rail__item', on && 'is-on', done && 'is-done')}
      disabled={disabled}
      aria-current={on ? 'page' : undefined}
      title={title ?? (done ? `${label}, has figures. This is not a review or an offer-ready check.` : label)}
      onClick={onClick}
    >
      <span className="est-rail__mark" aria-hidden>
        {done ? <Check size={12} strokeWidth={2.6} /> : <Clock size={12} />}
      </span>
      <span>{label}</span>
      <span className="est-rail__status">{done ? 'Has figures' : 'No figures yet'}</span>
    </button>
  )
}

/** The page the person is on, in the words the AI chat uses. */
function screenName(active: OsScreen, agent: AgentFocus): string {
  if (active === 'agents') return SCOPE_AGENTS.find((item) => item.id === agent)?.label ?? 'Agents'
  if (active === 'factory') return 'Factory programme'
  return [...CONTEXT, ...OUTPUT, ...VERIFICATION].find((link) => link.id === active)?.label ?? 'Documents'
}

export function OsShell({
  user,
  active,
  activeView,
  projectId,
  projectName,
  onOpenProject: _onOpenProject,
  agentFocus,
  onNavigate,
  onNewProject,
  onSignOut,
  children,
}: {
  user: OsUser
  active: OsScreen
  activeView?: string
  agentFocus: AgentFocus
  projectId: string | null
  projectName: string
  onOpenProject: (id: string) => void
  onNavigate: (screen: OsScreen, view?: 'takeoff' | 'pricing' | 'summary' | 'settings', agent?: AgentFocus) => void
  onNewProject?: () => void
  onSignOut: () => void
  children: ReactNode
}) {
  void _onOpenProject
  const [userOpen, setUserOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const userRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const [railLine, setRailLine] = useState<{ top: number; height: number; left: number } | null>(null)
  const marks = useSidebarMarks(projectId)
  const revision = useRevisionStatus(projectId && active !== 'projects' ? projectId : null)
  const settingsDialog = useSettingsDialog()
  const docsReading = useAppStore((s) => s.documents.some((doc) => doc.status === 'reading'))
  const lockNav = docsReading
  const lockTitle = 'Wait until the document finishes reading'

  useEffect(() => {
    if (!userOpen) return
    const close = (event: MouseEvent) => {
      if (!userRef.current?.contains(event.target as Node)) setUserOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [userOpen])

  const inside = Boolean(projectId) && active !== 'projects'
  const aiOpen = useAiDock((s) => s.open)
  const closeNav = () => setNavOpen(false)
  const go = (screen: OsScreen, view?: 'takeoff' | 'pricing' | 'summary' | 'settings', agent?: AgentFocus) => {
    closeNav()
    onNavigate(screen, view, agent)
  }

  useEffect(() => {
    if (!navOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])

  useEffect(() => {
    setNavOpen(false)
  }, [active, agentFocus, projectId])

  useLayoutEffect(() => {
    const bar = barRef.current
    const shell = shellRef.current
    if (!bar || !shell) return
    const apply = () => {
      shell.style.setProperty('--est-bar-h', `${Math.round(bar.getBoundingClientRect().height)}px`)
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [inside, navOpen])

  useLayoutEffect(() => {
    const rail = railRef.current
    if (!rail || !inside) return
    const measure = () => {
      const nodes = rail.querySelectorAll<HTMLElement>('.est-rail__mark')
      if (nodes.length < 2) {
        setRailLine(null)
        return
      }
      const railBox = rail.getBoundingClientRect()
      const first = nodes[0].getBoundingClientRect()
      const last = nodes[nodes.length - 1].getBoundingClientRect()
      const top = first.top - railBox.top + first.height / 2
      const bottom = last.top - railBox.top + last.height / 2
      const next = {
        top,
        height: Math.max(0, bottom - top),
        left: first.left - railBox.left + first.width / 2,
      }
      setRailLine((current) =>
        current &&
        Math.abs(current.top - next.top) < 0.5 &&
        Math.abs(current.height - next.height) < 0.5 &&
        Math.abs(current.left - next.left) < 0.5
          ? current
          : next,
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(rail)
    return () => observer.disconnect()
  }, [inside, projectId, marks, navOpen])

  return (
    <div className="os os-app est" ref={shellRef}>
      <header className="est-bar" ref={barRef}>
        {inside && (
          <button
            type="button"
            className="est-menu"
            aria-expanded={navOpen}
            aria-controls="est-estimate-nav"
            onClick={() => setNavOpen((open) => !open)}
          >
            {navOpen ? <X size={16} /> : <Menu size={16} />}
            Menu
          </button>
        )}
        <div className="est-brand">
          <span className="est-logo-frame">
            <img className="est-mark" src="/UniQube_Logo.png" alt="UniQube" />
          </span>
          <span className="est-title">Estimation</span>
        </div>
        {inside && (
          <div className="est-project" title={projectName.trim() || 'Project'}>
            <span className="est-project__name">{projectName.trim() || 'Project'}</span>
            <span className="est-project__step">{screenName(active, agentFocus)}</span>
          </div>
        )}
        {inside && projectId && (
          <a className="est-back" href={`/projects/${projectId.replace(/^p/, '')}`}>
            Project
          </a>
        )}
        {inside && revision?.working && (
          <button
            type="button"
            className={clsx('est-rev', revision.working.changed && 'is-changed')}
            title={
              revision.working.baseLabel
                ? revision.working.changed
                  ? `Changed since ${revision.working.baseLabel}`
                  : `Same as ${revision.working.baseLabel}`
                : 'Not saved as a revision yet'
            }
            onClick={() => go('revisions')}
          >
            {revision.working.baseLabel ?? 'Unsaved draft'}
            {revision.working.baseLabel && revision.working.changed ? ' · edited' : ''}
          </button>
        )}
        {active === 'projects' && onNewProject && (
          <button type="button" className="est-primary" onClick={onNewProject}>
            <Plus size={15} /> New project
          </button>
        )}
        <div className="est-user" ref={userRef}>
          <button
            type="button"
            className="est-user__btn"
            aria-haspopup="menu"
            aria-expanded={userOpen}
            onClick={() => setUserOpen((open) => !open)}
          >
            {user.name}
            <ChevronDown size={14} />
          </button>
          {userOpen && (
            <ul className="est-user__menu" role="menu">
              <li>
                <button type="button" role="menuitem" onClick={() => window.location.assign('/profile')}>
                  Profile
                </button>
              </li>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setUserOpen(false)
                    onSignOut()
                  }}
                >
                  Sign out
                </button>
              </li>
            </ul>
          )}
        </div>
      </header>
      <div className={clsx('est-body', inside && aiOpen && 'is-ai-open')}>
        {inside && navOpen && (
          <button type="button" className="est-nav-backdrop" aria-label="Close estimate navigation" onClick={closeNav} />
        )}
        {inside && (
          <nav id="est-estimate-nav" className={clsx('est-side', navOpen && 'is-open')} aria-label="Estimate">
            <div className="est-rail" ref={railRef}>
              {railLine && <span className="est-rail__line" style={{ top: railLine.top, height: railLine.height, left: railLine.left }} />}
              <span className="est-side__tag">Input</span>
              <RailItem label="Documents" done={marks.documents} on={active === 'documents'} onClick={() => go('documents')} />
              <span className="est-side__tag">Context</span>
              <RailItem
                label="Factory programme"
                done={false}
                on={active === 'factory'}
                disabled={lockNav}
                title={lockNav ? lockTitle : 'Preliminary factory days and framing allowance'}
                onClick={() => {
                  if (lockNav) return
                  go('factory')
                }}
              />
              {CONTEXT.map((link) => (
                <RailItem
                  key={link.id}
                  label={link.label}
                  done={marks[link.mark]}
                  on={link.id === 'setup' ? settingsDialog.open : active === link.id}
                  disabled={lockNav}
                  title={lockNav ? lockTitle : undefined}
                  onClick={() => {
                    if (lockNav) return
                    closeNav()
                    if (link.id === 'setup') openSettings()
                    else onNavigate(link.id)
                  }}
                />
              ))}
              <span className="est-side__tag">Agents</span>
              {SCOPE_AGENTS.map((item) => (
                <RailItem
                  key={item.id}
                  label={item.label}
                  done={marks[item.id]}
                  on={active === 'agents' && agentFocus === item.id}
                  disabled={lockNav || !item.ready}
                  title={
                    lockNav
                      ? lockTitle
                      : !item.ready
                        ? 'Coming soon'
                        : marks[item.id]
                          ? `${item.label}, has figures. This is not a review or an offer-ready check.`
                          : item.label
                  }
                  onClick={() => {
                    if (lockNav || !item.ready) return
                    go('agents', undefined, item.id)
                  }}
                />
              ))}
              <span className="est-side__tag">Output</span>
              {OUTPUT.map((link) => (
                <RailItem
                  key={link.id}
                  label={link.label}
                  done={marks[link.mark]}
                  on={active === link.id}
                  disabled={lockNav}
                  title={lockNav ? lockTitle : undefined}
                  onClick={() => {
                    if (lockNav) return
                    go(link.id)
                  }}
                />
              ))}
              <span className="est-side__tag">Verification</span>
              {VERIFICATION.map((link) => (
                <RailItem
                  key={link.id}
                  label={link.label}
                  done={marks[link.mark]}
                  on={active === link.id}
                  disabled={lockNav}
                  title={lockNav ? lockTitle : undefined}
                  onClick={() => {
                    if (lockNav) return
                    go(link.id)
                  }}
                />
              ))}
            </div>
          </nav>
        )}
        <div className="est-canvas">
          <div className="os-fill">{children}</div>
        </div>
        <SettingsDialogHost />
        {inside && projectId && <AiDock projectId={projectId} screen={screenName(active, agentFocus)} />}
      </div>
      {inside && <AiWorkingFrame />}
    </div>
  )
}
