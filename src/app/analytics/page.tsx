import { useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CardListSkeleton } from '@/components/ui/Skeletons'
import { useRBAC } from '@/contexts/RBACContext'
import { PRODUCTS, productById, readProjectProduct, rememberProduct } from '@/products'

function normalizeStatus(status?: string) {
  if (!status) return 'planning'
  const kebab = status.toString().trim().toLowerCase().replace(/[_\s]+/g, '-')
  if (kebab === 'onhold') return 'on-hold'
  if (kebab === 'active' || kebab === 'completed' || kebab === 'planning' || kebab === 'cancelled' || kebab === 'on-hold' || kebab === 'demo') {
    return kebab
  }
  return 'planning'
}

function shortDate(iso?: string) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

export default function AnalyticsPage() {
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

  const scopedProjects = useMemo(() => {
    return [...userProjects]
      .filter((project) => !selectedProduct || readProjectProduct(project) === selectedProduct)
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
  }, [selectedProduct, userProjects])

  const stats = useMemo(() => {
    const counts = {
      total: scopedProjects.length,
      active: 0,
      planning: 0,
      completed: 0,
      cancelled: 0,
      demo: 0,
      tenders: 0,
      live: 0,
      withModel: 0,
      totalPanels: 0,
      completedPanels: 0,
    }
    for (const project of scopedProjects) {
      const status = normalizeStatus(project.status)
      if (status === 'active') counts.active += 1
      else if (status === 'completed') counts.completed += 1
      else if (status === 'cancelled') counts.cancelled += 1
      else if (status === 'demo') counts.demo += 1
      else counts.planning += 1
      if ((project.stage ?? 'PROJECT') === 'TENDER') counts.tenders += 1
      else counts.live += 1
      if (project.currentModel) counts.withModel += 1
      counts.totalPanels += project.stats?.totalPanels || project.totalPanels || 0
      counts.completedPanels += project.completedPanels || 0
    }
    return counts
  }, [scopedProjects])

  const productBreakdown = useMemo(() => {
    return PRODUCTS.map((product) => ({
      ...product,
      count: userProjects.filter((project) => readProjectProduct(project) === product.id).length,
    }))
  }, [userProjects])

  const panelPct = stats.totalPanels > 0 ? Math.round((stats.completedPanels / stats.totalPanels) * 100) : 0

  if (!selectedProduct) {
    return (
      <div className="w-full max-w-[1280px] mx-auto">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl font-semibold text-[var(--uq-ink)]">Analytics</h1>
          <p className="mt-1 text-sm text-[var(--uq-muted)]">
            Choose a product to see project volume, status, and progress for that offering.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
          {productBreakdown.map((product) => (
            <Link
              key={product.id}
              to={`/analytics?product=${product.id}`}
              className="group block rounded-[22px] bg-white p-2.5 shadow-[0_10px_30px_rgba(1,1,39,0.08)] ring-1 ring-black/5 transition hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(1,1,39,0.12)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
            >
              <img
                src={product.image}
                alt=""
                className="aspect-[16/9] w-full rounded-[16px] bg-[#eef0f4] object-contain"
              />
              <div className="px-2 pb-3 pt-3 flex items-start justify-between gap-3">
                <h2 className="text-[13px] font-extrabold leading-snug tracking-wide text-[var(--uq-ink)]">
                  {product.title}
                </h2>
                <span className="shrink-0 rounded-full bg-[var(--uq-ink)] px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                  {product.count}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    )
  }

  if (isLoading && userProjects.length === 0) {
    return <CardListSkeleton label="Loading analytics" />
  }

  const kpis = [
    { label: 'Projects', value: stats.total },
    { label: 'Active', value: stats.active },
    { label: 'Planning', value: stats.planning },
    { label: 'Completed', value: stats.completed },
    { label: 'Demo', value: stats.demo },
    { label: 'Tenders', value: stats.tenders },
    { label: 'Live jobs', value: stats.live },
  ]

  const statusRows = [
    { label: 'Active', value: stats.active, tone: 'bg-emerald-500' },
    { label: 'Planning', value: stats.planning, tone: 'bg-[var(--uq-yellow)]' },
    { label: 'Completed', value: stats.completed, tone: 'bg-slate-400' },
    { label: 'Cancelled', value: stats.cancelled, tone: 'bg-red-400' },
    { label: 'Demo', value: stats.demo, tone: 'bg-teal-600' },
  ]

  return (
    <div className="w-full max-w-[1400px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--uq-ink)]">{selectedCard?.title} analytics</h1>
        <p className="mt-1 text-sm text-[var(--uq-muted)]">
          Project volume, status mix, and panel progress for this product.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-2xl bg-white px-4 py-4 shadow-[0_10px_30px_rgba(1,1,39,0.06)] ring-1 ring-black/5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--uq-muted)]">{kpi.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--uq-ink)]">{kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-3xl bg-[var(--uq-offwhite)] p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-[var(--uq-ink)]">Status mix</h2>
          <div className="mt-4 space-y-3">
            {statusRows.map((row) => {
              const pct = stats.total > 0 ? Math.round((row.value / stats.total) * 100) : 0
              return (
                <div key={row.label}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-medium text-[var(--uq-ink)]">{row.label}</span>
                    <span className="tabular-nums text-[var(--uq-muted)]">{row.value} · {pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white">
                    <div className={`h-full rounded-full ${row.tone}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="rounded-3xl bg-[var(--uq-offwhite)] p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-[var(--uq-ink)]">Delivery snapshot</h2>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white px-4 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--uq-muted)]">Models attached</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--uq-ink)]">{stats.withModel}</p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--uq-muted)]">Panel progress</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--uq-ink)]">{panelPct}%</p>
              <p className="mt-1 text-xs text-[var(--uq-muted)]">
                {stats.completedPanels} of {stats.totalPanels} panels
              </p>
            </div>
          </div>
        </section>
      </div>

      {scopedProjects.length === 0 ? (
        <div className="text-center py-16 rounded-3xl bg-[var(--uq-offwhite)] border border-black/5">
          <h3 className="text-lg font-semibold text-slate-900 mb-2">No projects yet</h3>
          <p className="text-slate-600 max-w-md mx-auto">
            When a project is assigned to {selectedCard?.title ?? 'this product'}, its analytics appear here.
          </p>
        </div>
      ) : (
        <section className="rounded-3xl bg-[var(--uq-offwhite)] p-3 sm:p-4 space-y-3">
          <h2 className="px-1 text-sm font-semibold text-[var(--uq-ink)]">Projects in this product</h2>
          {scopedProjects.map((project) => {
            const status = normalizeStatus(project.status)
            return (
              <Link
                key={project.id}
                to={`/projects/${project.id}`}
                className="block rounded-2xl border border-black/5 bg-[var(--uq-offwhite-card)] px-4 py-4 sm:px-5 hover:border-black/10 hover:shadow-sm transition-all"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {project.displayNumber != null && (
                        <span className="text-[11px] font-semibold text-slate-400">
                          #{String(project.displayNumber).padStart(2, '0')}
                        </span>
                      )}
                      <h3 className="text-base font-semibold text-[var(--uq-ink)] truncate">{project.name}</h3>
                      <span className="uq-pill capitalize bg-white text-[var(--uq-ink)] border border-black/5">
                        {status === 'on-hold' ? 'On hold' : status}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-[var(--uq-muted)] truncate">
                      Updated {shortDate(project.updatedAt || project.createdAt)}
                      {(project.stage ?? 'PROJECT') === 'TENDER' ? ' · Tender' : ' · Live project'}
                    </p>
                  </div>
                </div>
              </Link>
            )
          })}
        </section>
      )}
    </div>
  )
}
