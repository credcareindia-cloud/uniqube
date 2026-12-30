import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Package, Box, Eye, Layers, Activity, Calendar, CheckCircle2, Ban, LayoutGrid, Presentation } from 'lucide-react'
import { CardListSkeleton } from '@/components/ui/Skeletons'
import { ModelCreation } from '@/components/projects/ModelCreation'
import { MultiFileModelCreation } from '@/components/projects/MultiFileModelCreation'
import { useNotifications } from '@/hooks/useNotifications'
import { useRBAC } from '@/contexts/RBACContext'
import type { BuildSystem } from '@/services/api'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { getApiUrl } from '@/config/api'
import { PRODUCTS, productById, readProjectProduct, rememberProduct, type ProductId } from '@/products'

type FilterStatus = 'all' | 'active' | 'completed' | 'planning' | 'cancelled' | 'demo'

const BUILD_SYSTEM_PILL: Record<BuildSystem, { label: string; hint: string; className: string }> = {
  LGS: {
    label: 'LGS',
    hint: 'Rollformed steel framing',
    className: 'bg-sky-50 text-sky-700 border border-sky-100',
  },
  PRECAST: {
    label: 'Precast',
    hint: 'Cast units, no framing members',
    className: 'bg-stone-100 text-stone-700 border border-stone-200',
  },
  HYBRID: {
    label: 'Hybrid',
    hint: 'Precast shell with LGS infill',
    className: 'bg-violet-50 text-violet-700 border border-violet-100',
  },
}

export default function ProjectsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { userProjects, canCreateProjects, isLoading: rbacLoading, refreshUserProjects } = useRBAC()
  const [error, setError] = useState<string | null>(null)
  const searchQuery = searchParams.get('q') || ''
  const statusParam = (searchParams.get('status') || '').toLowerCase()
  const filterStatus: FilterStatus =
    statusParam === 'active' || statusParam === 'completed' || statusParam === 'planning' || statusParam === 'cancelled' || statusParam === 'demo'
      ? statusParam
      : 'all'
  const selectedProduct = productById(searchParams.get('product'))?.id ?? null
  const selectedProductTitle = productById(selectedProduct)?.title
  const [showModelCreation, setShowModelCreation] = useState(false)
  const [showMultiFileCreation, setShowMultiFileCreation] = useState(false)
  const [showCreationChoice, setShowCreationChoice] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const { notifications } = useNotifications()
  const ITEMS_PER_PAGE = 9

  const initials = (name?: string) => {
    const parts = (name || 'P').trim().split(/\s+/).filter(Boolean)
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  }

  // Handle project creation success
  const handleProjectCreated = async (newProject: any) => {
    await refreshUserProjects()
    setShowModelCreation(false)
    setShowMultiFileCreation(false)
    setShowCreationChoice(false)
    navigate(`/projects/${newProject.id}`)
  }

  // Fetch on mount to ensure data is fresh when navigating back
  useEffect(() => {
    refreshUserProjects()
  }, [refreshUserProjects])

  useEffect(() => {
    if (searchParams.get('create') !== '1') return
    if (!canCreateProjects()) return
    setShowMultiFileCreation(true)
    const next = new URLSearchParams(searchParams)
    next.delete('create')
    setSearchParams(next, { replace: true })
  }, [searchParams, canCreateProjects, setSearchParams])

  // Listen for notifications to trigger refresh
  useEffect(() => {
    // Check if there's a recent notification about projects
    const hasRecentProjectNotification = notifications.some(n => {
      const age = Date.now() - new Date(n.createdAt).getTime();
      const isRecent = age < 5000; // Within last 5 seconds
      const isProjectRelated =
        n.title.toLowerCase().includes('project') ||
        n.title.toLowerCase().includes('model') ||
        n.message.toLowerCase().includes('project');

      return isRecent && isProjectRelated;
    });

    if (hasRecentProjectNotification) {
      console.log('Refreshing projects due to notification update...')
      refreshUserProjects();
    }
  }, [notifications, refreshUserProjects]);

  // useEffect(() => {
  //   setLoading(rbacLoading)
  // }, [rbacLoading])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, filterStatus, selectedProduct])

  useEffect(() => {
    if (selectedProduct) rememberProduct(selectedProduct)
  }, [selectedProduct])

  // Auto-polling disabled per request
  // useEffect(() => {
  //   const pollInterval = setInterval(() => {
  //     refreshUserProjects()
  //   }, 5000)
  //
  //   return () => clearInterval(pollInterval)
  // }, [refreshUserProjects])

  // Normalize various backend/legacy status formats to canonical keys
  const normalizeStatus = (s?: string) => {
    if (!s) return 'planning'
    const lower = s.toString().trim().toLowerCase()
    const kebab = lower.replace(/[_\s]+/g, '-')
    if (kebab === 'onhold') return 'on-hold'
    switch (kebab) {
      case 'active':
      case 'completed':
      case 'planning':
      case 'cancelled':
      case 'on-hold':
      case 'demo':
        return kebab
      default:
        return 'planning'
    }
  }

  const matchesFilter = (status?: string) => {
    const s = normalizeStatus(status)
    if (filterStatus === 'all') return true
    if (filterStatus === 'planning') return s === 'planning' || s === 'on-hold'
    return s === filterStatus
  }

  const matchesProduct = (project: (typeof userProjects)[number]) => {
    if (!selectedProduct) return true
    return readProjectProduct(project) === selectedProduct
  }

  const matchesSearch = (project: (typeof userProjects)[number]) =>
    project.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (project.description?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false)

  const productScopedProjects = userProjects.filter((project) => matchesProduct(project) && matchesSearch(project))

  const statusCounts = productScopedProjects.reduce(
    (counts, project) => {
      const status = normalizeStatus(project.status)
      counts.all += 1
      if (status === 'active') counts.active += 1
      else if (status === 'completed') counts.completed += 1
      else if (status === 'cancelled') counts.cancelled += 1
      else if (status === 'demo') counts.demo += 1
      else counts.planning += 1
      return counts
    },
    { all: 0, active: 0, planning: 0, completed: 0, cancelled: 0, demo: 0 },
  )

  const setStatusFilter = (nextStatus: FilterStatus) => {
    const next = new URLSearchParams(searchParams)
    if (nextStatus === 'all') next.delete('status')
    else next.set('status', nextStatus)
    setSearchParams(next, { replace: true })
  }

  // Filter projects based on search, product, and status
  const filteredProjects = productScopedProjects.filter((project) => matchesFilter(project.status))

  // Paginate filtered projects
  const totalPages = Math.ceil(filteredProjects.length / ITEMS_PER_PAGE)
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE
  const endIndex = startIndex + ITEMS_PER_PAGE
  const paginatedProjects = filteredProjects.slice(startIndex, endIndex)

  // Only show skeleton on initial load (when no projects and loading)
  // This prevents flickering during background refreshes
  if (rbacLoading && userProjects.length === 0) {
    return <CardListSkeleton label="Loading projects" />
  }

  return (
    <div className="w-full max-w-[1400px] mx-auto space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4">
          <p className="text-red-600 text-sm">{error}</p>
        </div>
      )}

      {selectedProductTitle && (
        <div>
          <h1 className="text-2xl font-semibold text-[var(--uq-ink)]">{selectedProductTitle}</h1>
          <p className="mt-1 text-sm text-[var(--uq-muted)]">Projects in this product. Filter by status below.</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter projects by status">
        {(
          [
            { key: 'all', label: 'All', icon: LayoutGrid, count: statusCounts.all },
            { key: 'active', label: 'Active', icon: Activity, count: statusCounts.active },
            { key: 'planning', label: 'Planning', icon: Calendar, count: statusCounts.planning, hint: 'Includes on-hold' },
            { key: 'completed', label: 'Completed', icon: CheckCircle2, count: statusCounts.completed },
            { key: 'cancelled', label: 'Cancelled', icon: Ban, count: statusCounts.cancelled },
            { key: 'demo', label: 'Demo', icon: Presentation, count: statusCounts.demo },
          ] as const
        ).map((filter) => {
          const Icon = filter.icon
          const active = filterStatus === filter.key
          return (
            <button
              key={filter.key}
              type="button"
              role="tab"
              aria-selected={active}
              title={'hint' in filter ? filter.hint : undefined}
              onClick={() => setStatusFilter(filter.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold border transition ${
                active
                  ? 'bg-[var(--uq-yellow)] text-[var(--uq-ink)] border-transparent'
                  : 'bg-white text-[var(--uq-ink)] border-black/10 hover:border-[var(--uq-ink)]/20'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{filter.label}</span>
              <span className={`min-w-[1.4rem] rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${active ? 'bg-[var(--uq-ink)] text-white' : 'bg-black/5 text-slate-600'}`}>
                {filter.count}
              </span>
            </button>
          )
        })}
      </div>

      {filteredProjects.length === 0 ? (
        <div className="text-center py-16 rounded-3xl bg-[var(--uq-offwhite)] border border-black/5">
          <h3 className="text-lg font-semibold text-slate-900 mb-2">No projects found</h3>
          <p className="text-slate-600 mb-5 max-w-md mx-auto">
            {searchQuery || filterStatus !== 'all' || selectedProduct
              ? 'Try a different search, product, or status filter.'
              : canCreateProjects()
                ? 'Create a project and publish Structure, MEP, or Architecture from Revit.'
                : 'No projects have been assigned to you yet.'}
          </p>
          {canCreateProjects() && (
            <button
              type="button"
              onClick={() => setShowMultiFileCreation(true)}
              className="inline-flex items-center gap-2 px-4 py-2 uq-btn rounded-lg transition-colors"
            >
              <Plus className="h-4 w-4" />
              New project
            </button>
          )}
        </div>
      ) : (
        <>
            <div className="rounded-3xl bg-[var(--uq-offwhite)] p-3 sm:p-4 space-y-3">
                {paginatedProjects.map((project) => {
                  const totalPanels = project.stats?.totalPanels || project.totalPanels || 0
                  const completedPanels = project.completedPanels || 0
                  const pct = totalPanels > 0 ? Math.round((completedPanels / totalPanels) * 100) : 0
                  const s = normalizeStatus(project.status)
                  const build = BUILD_SYSTEM_PILL[project.buildSystem ?? 'LGS']
                  const hasModel = !!project.currentModel
                  return (
                    <article
                      key={project.id}
                      className="rounded-2xl border border-black/5 bg-[var(--uq-offwhite-card)] px-4 py-4 sm:px-5 hover:border-black/10 hover:shadow-sm transition-all"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                        <div className="h-12 w-12 rounded-xl bg-[var(--uq-blue)] text-white flex items-center justify-center text-sm font-bold shrink-0">
                          {initials(project.name)}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            {project.displayNumber != null && (
                              <span className="text-[11px] font-semibold text-slate-400">
                                #{String(project.displayNumber).padStart(2, '0')}
                              </span>
                            )}
                            <h3 className="text-base font-semibold text-[var(--uq-ink)] truncate">
                              {project.name}
                            </h3>
                            <span
                              className={`uq-pill capitalize ${
                                s === 'active'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                  : s === 'completed'
                                    ? 'bg-slate-100 text-slate-600'
                                    : s === 'planning'
                                  ? 'bg-[var(--uq-yellow-soft)] text-[var(--uq-ink)] border border-[var(--uq-yellow)]/40'
                                  : s === 'demo'
                                    ? 'bg-teal-50 text-teal-800 border border-teal-100'
                                    : 'bg-red-50 text-red-700'
                              }`}
                            >
                              {s === 'on-hold' ? 'On hold' : s}
                            </span>
                            <span className={`uq-pill ${build.className}`} title={build.hint}>
                              {build.label}
                            </span>
                            <span className="uq-pill bg-slate-100 text-slate-600">
                              {productById(readProjectProduct(project))?.title ?? 'Unclassified'}
                            </span>
                          </div>
                          <p className="text-sm text-[var(--uq-muted)] truncate mb-3">
                            {project.description || 'No description'}
                          </p>
                          <div className="flex items-center gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                                <span className="inline-flex items-center gap-1.5">
                                  <Layers className="h-3.5 w-3.5" />
                                  {totalPanels.toLocaleString()} panels
                                </span>
                                <span className="font-semibold text-[var(--uq-ink)]">{pct}%</span>
                              </div>
                              <div className="uq-progress-track">
                                <div
                                  className="uq-progress-fill"
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <select
                            aria-label={`Product for ${project.name}`}
                            value={readProjectProduct(project) ?? ''}
                            onClick={(event) => event.stopPropagation()}
                            onChange={async (event) => {
                              const product = event.target.value as ProductId | ''
                              if (!product) return
                              const response = await authenticatedFetch(getApiUrl(`projects/${project.id}`), {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ product }),
                              })
                              if (response.ok) await refreshUserProjects()
                            }}
                            className="rounded-xl border border-black/10 bg-white px-2 py-2 text-sm text-slate-700"
                          >
                            <option value="">Assign product</option>
                            {PRODUCTS.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="uq-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold"
                            onClick={() => navigate(`/projects/${project.id}`)}
                          >
                            <Eye className="h-4 w-4" />
                            View
                          </button>
                          <button
                            type="button"
                            className="uq-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-40"
                            disabled={!hasModel}
                            title={hasModel ? 'Open 3D viewer' : 'No 3D model yet'}
                            onClick={() => navigate(`/projects/${project.id}/viewer-engine`)}
                          >
                            <Box className="h-4 w-4" />
                            3D
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
            </div>

          {filteredProjects.length > ITEMS_PER_PAGE && (
            <div className="flex items-center justify-between pt-2">
              <div className="text-sm text-slate-600">
                Showing {startIndex + 1}–{Math.min(endIndex, filteredProjects.length)} of{' '}
                {filteredProjects.length}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <span className="text-sm text-slate-600">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {showCreationChoice && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full">
            <h2 className="text-xl font-bold text-slate-900 mb-4">Create new project</h2>
            <p className="text-slate-600 mb-6">Upload IFC files to create your project:</p>
            <button
              type="button"
              onClick={() => {
                setShowCreationChoice(false)
                setShowMultiFileCreation(true)
              }}
              className="w-full flex items-center gap-3 p-4 border-2 border-orange-200 bg-[var(--uq-orange-soft)] rounded-xl hover:border-[var(--uq-orange)] transition-colors text-left"
            >
              <Package className="h-5 w-5 text-[var(--uq-orange)]" />
              <div>
                <h3 className="font-medium text-slate-900">Create project with model</h3>
                <p className="text-sm text-slate-600">Upload IFC files for building components</p>
              </div>
            </button>
            <div className="flex justify-end mt-6">
              <button
                type="button"
                onClick={() => setShowCreationChoice(false)}
                className="px-4 py-2 text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {showModelCreation && (
        <ModelCreation
          onProjectCreated={handleProjectCreated}
          onClose={() => setShowModelCreation(false)}
        />
      )}

      {showMultiFileCreation && (
        <MultiFileModelCreation
          onProjectCreated={handleProjectCreated}
          onClose={() => setShowMultiFileCreation(false)}
        />
      )}
    </div>
  )
}

