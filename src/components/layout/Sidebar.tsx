import { useMemo, type ComponentType } from 'react'
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import {
  FolderKanban,
  Inbox,
  Settings,
  LogOut,
  Calculator,
  Activity,
  Calendar,
  CheckCircle2,
  Ban,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRBAC } from '@/contexts/RBACContext'
import { useAuth } from '@/contexts/AuthContext'
import { estimationHref } from '@/products'

type ProjectStatusKey = 'active' | 'planning' | 'completed' | 'cancelled'

function normalizeStatus(s?: string): ProjectStatusKey | 'on-hold' {
  if (!s) return 'planning'
  const kebab = s.toString().trim().toLowerCase().replace(/[_\s]+/g, '-')
  if (kebab === 'onhold') return 'on-hold'
  if (kebab === 'active' || kebab === 'completed' || kebab === 'planning' || kebab === 'cancelled' || kebab === 'on-hold') {
    return kebab
  }
  return 'planning'
}

export function Sidebar() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { hasPermission, userProjects } = useRBAC()
  const { logout } = useAuth()

  const onProjects = location.pathname.startsWith('/projects')
  const onRequests =
    location.pathname.startsWith('/estimation/requests') || location.pathname.startsWith('/requests')
  const onEstimation = location.pathname.startsWith('/estimation') && !onRequests
  const onSettings = location.pathname.startsWith('/settings') || location.pathname.startsWith('/profile') || location.pathname.startsWith('/admin')

  const projectCounts = useMemo(() => {
    const counts = { active: 0, planning: 0, completed: 0, cancelled: 0 }
    for (const project of userProjects) {
      const status = normalizeStatus(project.status)
      if (status === 'active') counts.active += 1
      else if (status === 'completed') counts.completed += 1
      else if (status === 'cancelled') counts.cancelled += 1
      else counts.planning += 1
    }
    return counts
  }, [userProjects])

  const projectStatus = (searchParams.get('status') || '').toLowerCase() as ProjectStatusKey | ''
  const productParam = searchParams.get('product')

  const projectChildren: { key: ProjectStatusKey; label: string; icon: ComponentType<{ className?: string }>; count: number }[] = [
    { key: 'active', label: 'Active', icon: Activity, count: projectCounts.active },
    { key: 'planning', label: 'Planning', icon: Calendar, count: projectCounts.planning },
    { key: 'completed', label: 'Completed', icon: CheckCircle2, count: projectCounts.completed },
    { key: 'cancelled', label: 'Cancelled', icon: Ban, count: projectCounts.cancelled },
  ]

  const openStatus = (status: ProjectStatusKey) => {
    const next = new URLSearchParams()
    if (productParam) next.set('product', productParam)
    next.set('status', status)
    navigate(`/projects?${next.toString()}`)
  }

  return (
    <aside className="uq-sidebar h-full w-[240px] flex flex-col">
      <div className="uq-sidebar-brand">
        <div className="uq-sidebar-logo-frame">
          <img src="/UniQube_Logo.png" alt="UniQube" className="uq-sidebar-logo" />
        </div>
      </div>

      <nav className="uq-sidebar-nav">
        {hasPermission('projects.view') && (
          <div className="uq-nav-group">
            <button
              type="button"
              onClick={() => navigate('/projects')}
              className={cn('uq-nav-item', onProjects && !projectStatus && 'uq-nav-item-active')}
            >
              <FolderKanban className="h-[16px] w-[16px] shrink-0" />
              <span className="uq-nav-label">Projects</span>
            </button>
            <div className="uq-nav-children">
              {projectChildren.map((child) => {
                const Icon = child.icon
                const active = onProjects && projectStatus === child.key
                return (
                  <button
                    key={child.key}
                    type="button"
                    onClick={() => openStatus(child.key)}
                    className={cn('uq-nav-item uq-nav-item-sub', active && 'uq-nav-item-active')}
                  >
                    <Icon className="h-[16px] w-[16px] shrink-0" />
                    <span className="uq-nav-label">{child.label}</span>
                    <span className="uq-nav-count">{child.count}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {hasPermission('estimate.view') && (
          <button
            type="button"
            onClick={() => navigate(estimationHref(productParam))}
            className={cn('uq-nav-item', onEstimation && 'uq-nav-item-active')}
          >
            <Calculator className="h-[16px] w-[16px] shrink-0" />
            <span className="uq-nav-label">Estimation</span>
          </button>
        )}

        {hasPermission('estimate.view') && (
          <button
            type="button"
            onClick={() => navigate('/estimation/requests')}
            className={cn('uq-nav-item', onRequests && 'uq-nav-item-active')}
          >
            <Inbox className="h-[16px] w-[16px] shrink-0" />
            <span className="uq-nav-label">Requests</span>
          </button>
        )}
      </nav>

      <div className="uq-sidebar-footer">
        <button
          type="button"
          className={cn('uq-sidebar-settings', onSettings && 'uq-sidebar-settings-active')}
          onClick={() => navigate('/settings')}
          aria-label="Settings"
          title="Settings"
        >
          <Settings className="h-4 w-4 shrink-0" />
          Settings
        </button>
        <button
          type="button"
          className="uq-sidebar-signout"
          onClick={() => {
            logout()
            navigate('/login')
          }}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          Sign out
        </button>
      </div>
    </aside>
  )
}
