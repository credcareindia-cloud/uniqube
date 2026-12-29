import { useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Eye } from 'lucide-react'
import { CardListSkeleton } from '@/components/ui/Skeletons'
import { useRBAC } from '@/contexts/RBACContext'
import { ESTIMATION_SYSTEMS } from '@/estimation/systems'
import {
  PRODUCTS,
  estimationSystemsForProduct,
  productById,
  productNeedsEngineerInput,
  readProjectProduct,
  rememberProduct,
} from '@/products'

function initials(name?: string) {
  const parts = (name || 'P').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function shortDate(iso?: string) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

function estimateLinks(projectId: string | number, product: ReturnType<typeof readProjectProduct>) {
  const id = String(projectId)
  if (productNeedsEngineerInput(product)) {
    return [{ label: 'Open estimate', to: `/projects/${id}/estimate/offering` }]
  }
  const systems = estimationSystemsForProduct(product)
  if (systems.length === 0) {
    return [{ label: 'Open estimate', to: `/projects/${id}/estimate` }]
  }
  return systems.map((systemId) => {
    const system = ESTIMATION_SYSTEMS.find((row) => row.id === systemId)
    return {
      label: systems.length === 1 ? 'Open estimate' : system?.title ?? systemId,
      to: system?.estimatePath(id) ?? `/projects/${id}/estimate`,
    }
  })
}

export default function EstimationPickerPage() {
  const [searchParams] = useSearchParams()
  const { userProjects, isLoading, refreshUserProjects } = useRBAC()
  const selectedProduct = productById(searchParams.get('product'))?.id ?? null
  const selectedCard = productById(selectedProduct)

  useEffect(() => {
    refreshUserProjects()
  }, [refreshUserProjects])

  useEffect(() => {
    if (selectedProduct) rememberProduct(selectedProduct)
  }, [selectedProduct])

  const tenders = useMemo(() => {
    return [...userProjects]
      .filter((project) => (project.stage ?? 'PROJECT') === 'TENDER')
      .filter((project) => !selectedProduct || readProjectProduct(project) === selectedProduct)
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
  }, [selectedProduct, userProjects])

  if (!selectedProduct) {
    return (
      <div className="w-full max-w-[1280px] mx-auto">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl font-semibold text-[var(--uq-ink)]">Estimation</h1>
          <p className="mt-1 text-sm text-[var(--uq-muted)]">
            Choose a product. Each one opens the estimates that belong to that offering.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
          {PRODUCTS.map((product) => (
            <Link
              key={product.id}
              to={`/estimation?product=${product.id}`}
              className="group block rounded-[22px] bg-white p-2.5 shadow-[0_10px_30px_rgba(1,1,39,0.08)] ring-1 ring-black/5 transition hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(1,1,39,0.12)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
            >
              <img
                src={product.image}
                alt=""
                className="h-[168px] w-full rounded-[16px] object-cover sm:h-[150px]"
              />
              <div className="px-2 pb-3 pt-3">
                <h2 className="flex items-start gap-1.5 text-[13px] font-extrabold leading-snug tracking-wide text-[var(--uq-ink)]">
                  <span className="text-[var(--uq-orange)]" aria-hidden>/</span>
                  <span>{product.title}</span>
                </h2>
              </div>
            </Link>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="w-full max-w-[1400px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--uq-ink)]">{selectedCard?.title}</h1>
        <p className="mt-1 text-sm text-[var(--uq-muted)]">
          {productNeedsEngineerInput(selectedProduct)
            ? 'This product still needs engineer input before it can be priced. Open a tender to review the request.'
            : 'Tender estimates for this product. Open one to continue pricing.'}
        </p>
      </div>

      {isLoading ? (
        <CardListSkeleton label="Loading estimates" />
      ) : tenders.length === 0 ? (
        <div className="text-center py-16 rounded-3xl bg-[var(--uq-offwhite)] border border-black/5">
          <h3 className="text-lg font-semibold text-slate-900 mb-2">No estimates yet</h3>
          <p className="text-slate-600 max-w-md mx-auto">
            When a request is assigned to {selectedCard?.title ?? 'this product'}, the tender appears here so you can open its estimate.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl bg-[var(--uq-offwhite)] p-3 sm:p-4 space-y-3">
          {tenders.map((project) => {
            const product = readProjectProduct(project)
            const links = estimateLinks(project.id, product)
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
                      <h3 className="text-base font-semibold text-[var(--uq-ink)] truncate">{project.name}</h3>
                      <span className="uq-pill bg-[var(--uq-yellow-soft)] text-[var(--uq-ink)] border border-[var(--uq-yellow)]/40">
                        Tender
                      </span>
                    </div>
                    <p className="text-sm text-[var(--uq-muted)] truncate">
                      Updated {shortDate(project.updatedAt || project.createdAt)}
                      {project.description ? ` · ${project.description}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {links.map((link) => (
                      <Link
                        key={link.to}
                        to={link.to}
                        className="uq-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold"
                      >
                        <Eye className="h-4 w-4" />
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
