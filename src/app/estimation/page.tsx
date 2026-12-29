import { useEffect, useMemo } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Calculator, Eye } from 'lucide-react'
import { EstimateListSkeleton } from '@/components/ui/Skeletons'
import { useRBAC } from '@/contexts/RBACContext'
import { ESTIMATION_SYSTEMS } from '@/estimation/systems'
import { openEstimatePath } from '@/estimation/activeSystems'
import {
  carriedProduct,
  estimationSystemsForProduct,
  productById,
  productNeedsEngineerInput,
  readProjectProduct,
  rememberProduct,
} from '@/products'

export default function EstimationPickerPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { userProjects, isLoading, refreshUserProjects } = useRBAC()
  const productId = carriedProduct(searchParams.get('product'))
  const product = productById(productId)

  useEffect(() => {
    refreshUserProjects()
  }, [refreshUserProjects])

  useEffect(() => {
    if (productId) rememberProduct(productId)
  }, [productId])

  const projects = useMemo(
    () =>
      userProjects
        .filter((project) => readProjectProduct(project) === productId)
        .sort(
          (a, b) =>
            new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime(),
        ),
    [productId, userProjects],
  )

  if (!productId || !product) {
    return <Navigate to="/projects" replace />
  }

  if (isLoading && userProjects.length === 0) {
    return <EstimateListSkeleton />
  }

  const estimateSystems = estimationSystemsForProduct(productId)

  return (
    <div className="uq-page space-y-4">
      <div>
        <Link
          to={`/projects?product=${product.id}`}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--uq-muted)] hover:text-[var(--uq-ink)]"
        >
          Projects
        </Link>
        <h1 className="uq-page-title mt-1">{product.title}</h1>
      </div>

      {productNeedsEngineerInput(productId) && (
        <div className="rounded border border-[var(--uq-line)] bg-white p-5 text-sm text-[var(--uq-ink)]">
          {product.title} does not yet have an estimation engine. Quantities, rates and formulas need engineer
          input before this path can price a job.
        </div>
      )}

      {projects.length === 0 ? (
        <div className="uq-empty">
          <h3 className="mb-2 text-lg font-semibold text-[var(--uq-ink)]">No projects for this product</h3>
          <p className="mx-auto max-w-md text-[var(--uq-muted)]">
            Open {product.title} in Projects to add a project, then return here to estimate it.
          </p>
          <Link
            to={`/projects?product=${product.id}`}
            className="uq-btn mt-6 inline-flex items-center px-4 py-2 text-sm font-semibold"
          >
            Open {product.title}
          </Link>
        </div>
      ) : (
        <>
          <div className="uq-project-cards xl:hidden">
            {projects.map((project) => (
              <article key={project.id} className="uq-project-card">
                <div className="min-w-0">
                  <div className="uq-row-title break-words">{project.name}</div>
                  <div className="uq-row-sub break-words">{project.description || 'No description'}</div>
                </div>
                <EstimateActions
                  projectId={String(project.id)}
                  productId={productId}
                  estimateSystems={estimateSystems}
                  onOpen={(path) => navigate(path)}
                />
              </article>
            ))}
          </div>

          <div className="uq-panel hidden xl:block">
            <div className="uq-table-wrap">
              <table className="uq-table uq-table-fit">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Estimations</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((project) => (
                    <tr key={project.id}>
                      <td>
                        <div className="uq-row-title truncate">{project.name}</div>
                        <div className="uq-row-sub truncate">{project.description || 'No description'}</div>
                      </td>
                      <td>
                        <EstimateActions
                          projectId={String(project.id)}
                          productId={productId}
                          estimateSystems={estimateSystems}
                          onOpen={(path) => navigate(path)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="uq-btn inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold"
                          onClick={() => navigate(`/projects/${project.id}`)}
                        >
                          <Eye className="h-4 w-4" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function EstimateActions({
  projectId,
  productId,
  estimateSystems,
  onOpen,
}: {
  projectId: string
  productId: string
  estimateSystems: ReturnType<typeof estimationSystemsForProduct>
  onOpen: (path: string) => void
}) {
  if (productNeedsEngineerInput(productId as Parameters<typeof productNeedsEngineerInput>[0])) {
    return (
      <button
        type="button"
        className="uq-btn-secondary"
        onClick={() => onOpen(`/projects/${projectId}/estimate/offering`)}
      >
        Estimation
      </button>
    )
  }

  if (estimateSystems.length === 0) {
    return <span className="text-sm text-[var(--uq-muted)]">—</span>
  }

  return (
    <div className="flex flex-wrap gap-2">
      {estimateSystems.map((systemId) => {
        const system = ESTIMATION_SYSTEMS.find((row) => row.id === systemId)
        if (!system) return null
        return (
          <button
            key={systemId}
            type="button"
            className="uq-btn-secondary inline-flex items-center gap-1"
            onClick={() => onOpen(openEstimatePath(projectId, systemId))}
          >
            <Calculator className="h-4 w-4" />
            {estimateSystems.length === 1 ? 'Estimation' : system.title}
          </button>
        )
      })}
    </div>
  )
}
