import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Package, Box, Eye, Calculator, ArrowLeft } from 'lucide-react'
import { ProductChooserSkeleton, ProjectListSkeleton } from '@/components/ui/Skeletons'
import { ModelCreation } from '@/components/projects/ModelCreation'
import { MultiFileModelCreation } from '@/components/projects/MultiFileModelCreation'
import { useNotifications } from '@/hooks/useNotifications'
import { useRBAC } from '@/contexts/RBACContext'
import type { BuildSystem } from '@/services/api'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { getApiUrl } from '@/config/api'
import {
  PRODUCTS,
  estimationSystemsForProduct,
  productById,
  productNeedsEngineerInput,
  readProjectProduct,
  rememberProduct,
  type ProductId,
} from '@/products'
import { ESTIMATION_SYSTEMS } from '@/estimation/systems'
import { openEstimatePath } from '@/estimation/activeSystems'

type FilterStatus = 'all' | 'active' | 'completed' | 'planning' | 'cancelled'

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
  const productParam = searchParams.get('product') || ''
  const selectedProduct = productById(productParam)
  const showUnclassified = productParam === 'unclassified'
  const showChooser = !selectedProduct && !showUnclassified
  const statusParam = (searchParams.get('status') || '').toLowerCase()
  const filterStatus: FilterStatus =
    statusParam === 'active' || statusParam === 'completed' || statusParam === 'planning' || statusParam === 'cancelled'
      ? statusParam
      : 'all'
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
    if (selectedProduct) rememberProduct(selectedProduct.id)
  }, [selectedProduct])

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
  }, [searchQuery, filterStatus])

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

  const matchesSelectedProduct = (project: (typeof userProjects)[number]) => {
    const product = readProjectProduct(project)
    if (showUnclassified) return product == null
    if (selectedProduct) return product === selectedProduct.id
    return true
  }

  const productProjects = userProjects.filter(matchesSelectedProduct)

  // Filter projects based on search and status
  const filteredProjects = productProjects.filter((project) => {
    const matchesSearch =
      project.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (project.description?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false)

    return matchesSearch && matchesFilter(project.status)
  })
  const unclassifiedCount = userProjects.filter((project) => readProjectProduct(project) == null).length

  // Paginate filtered projects
  const totalPages = Math.ceil(filteredProjects.length / ITEMS_PER_PAGE)
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE
  const endIndex = startIndex + ITEMS_PER_PAGE
  const paginatedProjects = filteredProjects.slice(startIndex, endIndex)

  // Only show skeleton on initial load (when no projects and loading)
  // This prevents flickering during background refreshes
  if (rbacLoading && userProjects.length === 0) {
    return showChooser ? <ProductChooserSkeleton /> : <ProjectListSkeleton />
  }

  const statusTabs: { key: FilterStatus; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'active', label: 'Active' },
    { key: 'planning', label: 'Planning' },
    { key: 'completed', label: 'Completed' },
    { key: 'cancelled', label: 'Cancelled' },
  ]

  const setStatusFilter = (status: FilterStatus) => {
    const next = new URLSearchParams(searchParams)
    if (status === 'all') next.delete('status')
    else next.set('status', status)
    setSearchParams(next, { replace: true })
  }

  const statusCount = (status: FilterStatus) =>
    productProjects.filter((project) => {
      if (status === 'all') return true
      const s = normalizeStatus(project.status)
      if (status === 'planning') return s === 'planning' || s === 'on-hold'
      return s === status
    }).length

  const openProduct = (id: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('product', id)
    next.delete('create')
    if (id !== 'unclassified') rememberProduct(id)
    setSearchParams(next, { replace: false })
  }

  const backToProducts = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('product')
    next.delete('create')
    setSearchParams(next, { replace: false })
  }

  const classifyProject = async (projectId: string, product: ProductId) => {
    const res = await authenticatedFetch(getApiUrl(`projects/${projectId}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setError(body.error || body.message || 'Could not classify the project')
      return
    }
    await refreshUserProjects()
  }

  if (showChooser) {
    return (
      <div className="uq-page">
        <div className="uq-product-grid">
          {PRODUCTS.map((product) => (
            <button
              key={product.id}
              type="button"
              onClick={() => openProduct(product.id)}
              className="uq-product-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-focus)]"
            >
              <img
                src={product.image}
                alt={product.title}
                loading="lazy"
                decoding="async"
              />
              <h2>{product.title}</h2>
            </button>
          ))}
        </div>
        {unclassifiedCount > 0 && (
          <button
            type="button"
            onClick={() => openProduct('unclassified')}
            className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded border border-[var(--uq-line)] bg-white px-4 text-sm font-semibold text-[var(--uq-ink)] sm:w-auto"
          >
            Unclassified projects ({unclassifiedCount})
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="uq-page space-y-4">
      {error && (
        <div className="bg-red-50 border border-red-200 rounded p-4" role="alert">
          <p className="text-red-700 text-sm">{error}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={backToProducts}
            className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--uq-muted)] hover:text-[var(--uq-ink)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Products
          </button>
          <h1 className="uq-page-title mt-2">
            {showUnclassified ? 'Unclassified projects' : selectedProduct?.title}
          </h1>
        </div>
      </div>

      <div className="uq-tabs" role="tablist" aria-label="Project status">
        {statusTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filterStatus === tab.key}
            className="uq-tab"
            onClick={() => setStatusFilter(tab.key)}
          >
            {tab.label}
            <span className="uq-tab-count">{statusCount(tab.key)}</span>
          </button>
        ))}
      </div>

      {filteredProjects.length === 0 ? (
        <div className="uq-empty">
          <h3 className="text-lg font-semibold text-[var(--uq-ink)] mb-2">
            {searchQuery || filterStatus !== 'all'
              ? 'No projects found'
              : showUnclassified
                ? 'No unclassified projects'
                : `No ${selectedProduct?.title ?? 'product'} projects yet`}
          </h3>
          <p className="text-[var(--uq-muted)] mb-5 max-w-md mx-auto">
            {searchQuery || filterStatus !== 'all'
              ? 'No projects match this search or status filter.'
              : canCreateProjects()
                ? 'Create a project and add drawings or documents. A model can also be published from Revit.'
                : 'No projects have been assigned to you yet.'}
          </p>
          {canCreateProjects() && (
            <button
              type="button"
              onClick={() => setShowMultiFileCreation(true)}
              className="inline-flex items-center gap-2 px-4 py-2 uq-btn transition-colors"
            >
              <Plus className="h-4 w-4" />
              New project
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="uq-project-cards xl:hidden">
            {paginatedProjects.map((project) => {
              const totalPanels = project.stats?.totalPanels || project.totalPanels || 0
              const completedPanels = project.completedPanels || 0
              const pct = totalPanels > 0 ? Math.round((completedPanels / totalPanels) * 100) : 0
              const s = normalizeStatus(project.status)
              const build = BUILD_SYSTEM_PILL[project.buildSystem ?? 'LGS']
              const hasModel = !!project.currentModel
              const product = readProjectProduct(project)
              const estimateSystems = estimationSystemsForProduct(product)
              return (
                <article key={project.id} className="uq-project-card">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-10 w-10 rounded bg-[var(--uq-navy)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                      {initials(project.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="uq-row-title break-words">
                        {project.displayNumber != null && (
                          <span className="mr-2 text-[11px] font-semibold text-[var(--uq-muted)]">
                            #{String(project.displayNumber).padStart(2, '0')}
                          </span>
                        )}
                        {project.name}
                      </div>
                      <div className="uq-row-sub break-words">{project.description || 'No description'}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className={`uq-pill capitalize ${
                      s === 'active'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : s === 'completed'
                          ? 'bg-slate-100 text-slate-700 border border-slate-200'
                          : s === 'planning' || s === 'on-hold'
                            ? 'bg-[var(--uq-yellow-soft)] text-[var(--uq-ink)] border border-[var(--uq-yellow)]/50'
                            : 'bg-red-50 text-red-800 border border-red-200'
                    }`}>
                      {s === 'on-hold' ? 'On hold' : s}
                    </span>
                    <span className={`uq-pill ${build.className}`}>{build.label}</span>
                    <span className="text-xs text-[var(--uq-muted)] self-center">
                      {totalPanels.toLocaleString()} panels · {pct}%
                    </span>
                  </div>
                  {showUnclassified ? (
                    <UnclassifiedEstimateActions
                      projectId={String(project.id)}
                      buildSystem={project.buildSystem}
                      onOpen={(path) => navigate(path)}
                    />
                  ) : productNeedsEngineerInput(product) ? (
                    <button
                      type="button"
                      className="uq-btn-secondary w-full justify-center"
                      onClick={() => navigate(`/projects/${project.id}/estimate/offering`)}
                    >
                      Estimation
                    </button>
                  ) : estimateSystems.length > 0 ? (
                    <div className="uq-project-card-actions">
                      {estimateSystems.map((systemId) => {
                        const system = ESTIMATION_SYSTEMS.find((row) => row.id === systemId)
                        if (!system) return null
                        return (
                          <button
                            key={systemId}
                            type="button"
                            className="uq-btn-secondary"
                            onClick={() => navigate(openEstimatePath(project.id, systemId))}
                          >
                            <Calculator className="h-4 w-4" />
                            {estimateSystems.length === 1 ? 'Estimation' : system.title}
                          </button>
                        )
                      })}
                    </div>
                  ) : null}
                  {showUnclassified && canCreateProjects() && (
                    <select
                      className="block min-h-11 w-full rounded border border-[var(--uq-line)] bg-white px-3 py-2 text-sm"
                      defaultValue=""
                      onChange={(e) => {
                        const next = e.target.value as ProductId
                        if (next) void classifyProject(project.id, next)
                      }}
                    >
                      <option value="">Assign product</option>
                      {PRODUCTS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="uq-project-card-actions">
                    <button
                      type="button"
                      className="uq-btn inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold"
                      onClick={() => navigate(`/projects/${project.id}`)}
                    >
                      <Eye className="h-4 w-4" />
                      View
                    </button>
                    <button
                      type="button"
                      className="uq-btn-secondary"
                      disabled={!hasModel}
                      title={hasModel ? 'Open 3D viewer' : 'No 3D model yet'}
                      onClick={() => navigate(`/projects/${project.id}/viewer-engine`)}
                    >
                      <Box className="h-4 w-4" />
                      3D
                    </button>
                  </div>
                </article>
              )
            })}
          </div>

          <div className="uq-panel hidden xl:block">
            <div className="uq-table-wrap">
              <table className="uq-table">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Status</th>
                    <th>System</th>
                    <th>Progress</th>
                    <th>Estimations</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedProjects.map((project) => {
                    const totalPanels = project.stats?.totalPanels || project.totalPanels || 0
                    const completedPanels = project.completedPanels || 0
                    const pct = totalPanels > 0 ? Math.round((completedPanels / totalPanels) * 100) : 0
                    const s = normalizeStatus(project.status)
                    const build = BUILD_SYSTEM_PILL[project.buildSystem ?? 'LGS']
                    const hasModel = !!project.currentModel
                    const product = readProjectProduct(project)
                    const estimateSystems = estimationSystemsForProduct(product)
                    return (
                      <tr key={project.id}>
                        <td>
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-9 w-9 rounded bg-[var(--uq-navy)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                              {initials(project.name)}
                            </div>
                            <div className="min-w-0">
                              <div className="uq-row-title truncate">
                                {project.displayNumber != null && (
                                  <span className="mr-2 text-[11px] font-semibold text-[var(--uq-muted)]">
                                    #{String(project.displayNumber).padStart(2, '0')}
                                  </span>
                                )}
                                {project.name}
                              </div>
                              <div className="uq-row-sub truncate">{project.description || 'No description'}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span
                            className={`uq-pill capitalize ${
                              s === 'active'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : s === 'completed'
                                  ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                  : s === 'planning' || s === 'on-hold'
                                    ? 'bg-[var(--uq-yellow-soft)] text-[var(--uq-ink)] border border-[var(--uq-yellow)]/50'
                                    : 'bg-red-50 text-red-800 border border-red-200'
                            }`}
                          >
                            {s === 'on-hold' ? 'On hold' : s}
                          </span>
                        </td>
                        <td>
                          <span className={`uq-pill ${build.className}`} title={build.hint}>
                            {build.label}
                          </span>
                        </td>
                        <td>
                          <div className="whitespace-nowrap text-xs text-[var(--uq-muted)]">
                            {totalPanels.toLocaleString()} panels · {pct}%
                          </div>
                        </td>
                        <td>
                          {showUnclassified ? (
                            <UnclassifiedEstimateActions
                              projectId={String(project.id)}
                              buildSystem={project.buildSystem}
                              onOpen={(path) => navigate(path)}
                            />
                          ) : productNeedsEngineerInput(product) ? (
                            <button
                              type="button"
                              className="uq-btn-secondary"
                              onClick={() => navigate(`/projects/${project.id}/estimate/offering`)}
                            >
                              Estimation
                            </button>
                          ) : estimateSystems.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {estimateSystems.map((systemId) => {
                                const system = ESTIMATION_SYSTEMS.find((row) => row.id === systemId)
                                if (!system) return null
                                return (
                                  <button
                                    key={systemId}
                                    type="button"
                                    className="uq-btn-secondary inline-flex items-center gap-1"
                                    onClick={() => navigate(openEstimatePath(project.id, systemId))}
                                  >
                                    <Calculator className="h-4 w-4" />
                                    {estimateSystems.length === 1 ? 'Estimation' : system.title}
                                  </button>
                                )
                              })}
                            </div>
                          ) : (
                            <span className="text-sm text-[var(--uq-muted)]">—</span>
                          )}
                          {showUnclassified && canCreateProjects() && (
                            <select
                              className="mt-2 block w-full rounded border border-[var(--uq-line)] bg-white px-2 py-1.5 text-sm"
                              defaultValue=""
                              onChange={(e) => {
                                const next = e.target.value as ProductId
                                if (next) void classifyProject(project.id, next)
                              }}
                            >
                              <option value="">Assign product</option>
                              {PRODUCTS.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.title}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              className="uq-btn inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold"
                              onClick={() => navigate(`/projects/${project.id}`)}
                            >
                              <Eye className="h-4 w-4" />
                              View
                            </button>
                            <button
                              type="button"
                              className="uq-btn-secondary"
                              disabled={!hasModel}
                              title={hasModel ? 'Open 3D viewer' : 'No 3D model yet'}
                              onClick={() => navigate(`/projects/${project.id}/viewer-engine`)}
                            >
                              <Box className="h-4 w-4" />
                              3D
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {filteredProjects.length > ITEMS_PER_PAGE && (
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-[var(--uq-muted)]">
                Showing {startIndex + 1}–{Math.min(endIndex, filteredProjects.length)} of{' '}
                {filteredProjects.length}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="uq-btn-secondary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <span className="text-sm text-[var(--uq-muted)]">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="uq-btn-secondary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {showCreationChoice && (
        <div className="fixed inset-0 bg-black/50 flex items-end justify-center z-50 p-0 sm:items-center sm:p-4">
          <div className="bg-white rounded-t sm:rounded p-4 sm:p-6 max-w-md w-full">
            <h2 className="text-xl font-bold text-slate-900 mb-4">Create new project</h2>
            <p className="text-slate-600 mb-6">Upload IFC files to create your project:</p>
            <button
              type="button"
              onClick={() => {
                setShowCreationChoice(false)
                setShowMultiFileCreation(true)
              }}
              className="w-full flex items-center gap-3 p-4 border border-[var(--uq-line)] bg-white rounded hover:border-[var(--uq-navy)] transition-colors text-left"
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
          defaultProduct={selectedProduct?.id ?? null}
          onProjectCreated={handleProjectCreated}
          onClose={() => setShowMultiFileCreation(false)}
        />
      )}
    </div>
  )
}

function UnclassifiedEstimateActions({
  projectId,
  buildSystem,
  onOpen,
}: {
  projectId: string
  buildSystem?: BuildSystem
  onOpen: (path: string) => void
}) {
  const systemId = buildSystem === 'PRECAST' ? 'precast' : buildSystem === 'HYBRID' ? 'hybrid' : buildSystem === 'LGS' ? 'lgs' : null
  return (
    <div className="space-y-2">
      <p className="text-sm text-[var(--uq-muted)]">Assign a product first.</p>
      {systemId && (
        <button
          type="button"
          className="uq-btn-secondary"
          onClick={() => onOpen(openEstimatePath(projectId, systemId))}
        >
          Open estimate
        </button>
      )}
    </div>
  )
}

