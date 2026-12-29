import React, { useEffect, useRef, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { WorkspaceHeader } from './WorkspaceHeader'
import { useAuth } from '@/contexts/AuthContext'
import { useNotifications } from '@/hooks/useNotifications'
import { Toaster } from '@/components/ui/toaster'
import { toast } from '@/components/ui/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { useNavigate, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { WorkspaceSkeleton } from '@/components/ui/Skeletons'

interface AppLayoutProps {
  children: React.ReactNode
}

export function AppLayout({ children }: AppLayoutProps) {
  const { user, isLoading: loading } = useAuth()
  const { notifications, markAsRead } = useNotifications()
  const shownNotificationIds = useRef<Set<string>>(new Set())
  const navigate = useNavigate()
  const location = useLocation()
  const [navOpen, setNavOpen] = useState(false)

  useEffect(() => {
    setNavOpen(false)
  }, [location.pathname, location.search])
  const isViewer = /\/projects\/[^/]+\/viewer-engine/.test(location.pathname)
  const hideChrome =
    isViewer ||
    location.pathname.startsWith('/requests') ||
    location.pathname.startsWith('/estimation/requests/') ||
    /\/projects\/[^/]+\/estimate/.test(location.pathname)
  const sessionSeenRef = useRef<Set<string>>(
    new Set<string>(
      (() => {
        try {
          const raw = sessionStorage.getItem('seen_project_created_toasts_v1')
          return raw ? (JSON.parse(raw) as string[]) : []
        } catch {
          return []
        }
      })()
    )
  )

  useEffect(() => {
    const now = Date.now()
    const tenMinutes = 10 * 60 * 1000

    notifications.forEach((n) => {
      if (shownNotificationIds.current.has(n.id)) return
      if (sessionSeenRef.current.has(n.id)) return

      const title = (n.title || '').toLowerCase()
      const isSuccess = title.includes('project created') || title.includes('created successfully')
      if (!isSuccess) return
      if (user?.role !== 'ADMIN') return

      const createdAtMs = n.createdAt ? new Date(n.createdAt).getTime() : now
      const isRecent = now - createdAtMs <= tenMinutes
      const isUnread = !n.read
      const createdByMatches = n.metadata?.createdByUserId
        ? n.metadata.createdByUserId === user?.id
        : true
      if (!(isUnread && isRecent && createdByMatches)) return

      shownNotificationIds.current.add(n.id)
      sessionSeenRef.current.add(n.id)
      try {
        sessionStorage.setItem(
          'seen_project_created_toasts_v1',
          JSON.stringify(Array.from(sessionSeenRef.current))
        )
      } catch {}

      toast({
        title: n.title || 'Project Created Successfully',
        description: n.message,
        action: n.metadata?.projectId ? (
          <ToastAction
            altText="View Project"
            onClick={() => {
              markAsRead(n.id).catch(() => {})
              navigate(`/projects/${n.metadata!.projectId}`)
            }}
          >
            View
          </ToastAction>
        ) : undefined,
        className: 'border-[var(--uq-orange)]',
      })
    })
  }, [notifications, navigate, markAsRead, user?.role, user?.id])

  useEffect(() => {
    setNavOpen(false)
  }, [location.pathname, location.search])

  useEffect(() => {
    const id = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'))
    }, isViewer ? 80 : 480)
    const id2 = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'))
    }, 520)
    return () => {
      window.clearTimeout(id)
      window.clearTimeout(id2)
    }
  }, [isViewer])

  if (loading) {
    return (
      <WorkspaceSkeleton />
    )
  }

  if (!user) {
    return <div className="min-h-screen bg-[var(--uq-content)]">{children}</div>
  }

  return (
    <div className={cn('uq-app-shell fixed inset-0 overflow-hidden flex flex-col lg:flex-row', isViewer && 'uq-shell-3d')}>
      {!isViewer && (
        <div className="uq-mobile-bar">
          <button
            type="button"
            aria-expanded={navOpen}
            aria-controls="uq-primary-nav"
            onClick={() => setNavOpen((open) => !open)}
          >
            {navOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            Menu
          </button>
          <div className="uq-sidebar-logo-frame uq-mobile-logo-frame">
            <img src="/UniQube_Logo.png" alt="UniQube" className="uq-sidebar-logo" />
          </div>
        </div>
      )}
      {navOpen && !isViewer && (
        <button
          type="button"
          className="uq-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        />
      )}
      <aside
        id="uq-primary-nav"
        className={cn('uq-shell-aside', isViewer && 'uq-shell-aside-off', navOpen && 'is-open')}
      >
        <Sidebar />
      </aside>

      <main className={cn('uq-shell-main flex-1 min-w-0 min-h-0 overflow-hidden', isViewer && 'uq-shell-main-expand')}>
        <div className="uq-main-canvas">
          <div className={cn('uq-shell-chrome shrink-0 bg-white', hideChrome && 'uq-shell-chrome-off')}>
            <WorkspaceHeader />
          </div>
          <div className={cn('uq-canvas-body', isViewer && 'uq-stage-3d')}>{children}</div>
        </div>
      </main>
      <Toaster />
    </div>
  )
}
