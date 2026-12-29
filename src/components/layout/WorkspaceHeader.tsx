import { Plus, Search } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/layout/PageHeader'
import { useRBAC } from '@/contexts/RBACContext'

export function WorkspaceHeader() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { canCreateProjects } = useRBAC()
  const query = searchParams.get('q') || ''
  const onProjectList = location.pathname === '/projects' && Boolean(searchParams.get('product'))
  const onProjectsChooser = location.pathname === '/projects' && !searchParams.get('product')
  const pageTitle = location.pathname.startsWith('/estimation/requests')
    ? 'Requests'
    : location.pathname.startsWith('/estimation/')
      ? 'Estimation'
      : location.pathname.startsWith('/estimation')
        ? 'Estimation'
        : location.pathname.startsWith('/settings')
          ? 'Settings'
          : location.pathname.startsWith('/notifications')
            ? 'Notifications'
            : location.pathname.startsWith('/projects/')
              ? 'Project'
              : 'Projects'

  const setQuery = (value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('q', value)
    else next.delete('q')
    next.delete('create')
    const search = next.toString()
    if (location.pathname !== '/projects') {
      navigate({ pathname: '/projects', search: search ? `?${search}` : '' })
      return
    }
    setSearchParams(next, { replace: true })
  }

  return (
    <PageHeader
      title={onProjectsChooser ? undefined : pageTitle}
      leading={
        onProjectList ? (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--uq-muted)]" />
            <input
              type="search"
              placeholder="Search projects"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search projects by name or description"
              className="w-full min-h-11 pl-10 pr-4 py-2.5 bg-white border border-[var(--uq-line)] rounded text-[var(--uq-ink)] placeholder:text-[var(--uq-muted)] focus:border-[var(--uq-navy)] focus:ring-2 focus:ring-[var(--uq-navy)]/15 focus:outline-none"
            />
          </div>
        ) : undefined
      }
      actions={
        canCreateProjects() && location.pathname === '/projects' && searchParams.get('product') ? (
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams)
              next.set('create', '1')
              const search = `?${next.toString()}`
              if (location.pathname !== '/projects') {
                navigate({ pathname: '/projects', search })
                return
              }
              setSearchParams(next, { replace: true })
            }}
            className="flex w-full items-center justify-center gap-2 px-3 py-2 uq-btn font-semibold sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            New project
          </button>
        ) : undefined
      }
    />
  )
}
