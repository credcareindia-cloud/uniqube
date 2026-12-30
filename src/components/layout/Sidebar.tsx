import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import {
  FolderKanban,
  Settings,
  LogOut,
  ChevronDown,
  Calculator,
  BarChart3,
  Factory,
  Warehouse,
  Building2,
  Package,
  Layers,
  Blocks,
  PanelsTopLeft,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRBAC } from '@/contexts/RBACContext'
import { useAuth } from '@/contexts/AuthContext'
import { SHEDS } from '@/app/production/plant'
import { PRODUCTS, productById, readProjectProduct, type ProductId } from '@/products'

const PRODUCT_ICONS: Record<ProductId, typeof Warehouse> = {
  warehouse: Warehouse,
  modular: Building2,
  pods: Package,
  lgs: Layers,
  'precast-hybrid': Blocks,
  facade: PanelsTopLeft,
}

export function Sidebar() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { hasPermission, userProjects } = useRBAC()
  const { logout } = useAuth()

  const onProjects = location.pathname.startsWith('/projects')
  const onRequests =
    location.pathname.startsWith('/requests') || location.pathname.startsWith('/estimation/requests')
  const onEstimation = location.pathname.startsWith('/estimation') && !onRequests
  const onAnalytics = location.pathname.startsWith('/analytics')
  const onProduction = location.pathname.startsWith('/production')
  const onDesigning = location.pathname.startsWith('/production/design')
  const onSettings = location.pathname.startsWith('/settings') || location.pathname.startsWith('/profile') || location.pathname.startsWith('/admin')

  const [projectsOpen, setProjectsOpen] = useState(onProjects)
  const [estimationOpen, setEstimationOpen] = useState(onEstimation)
  const [analyticsOpen, setAnalyticsOpen] = useState(onAnalytics)
  const [productionOpen, setProductionOpen] = useState(onProduction)

  useEffect(() => {
    if (onProjects) setProjectsOpen(true)
  }, [onProjects])

  useEffect(() => {
    if (onEstimation) setEstimationOpen(true)
  }, [onEstimation])

  useEffect(() => {
    if (onAnalytics) setAnalyticsOpen(true)
  }, [onAnalytics])

  useEffect(() => {
    if (onProduction) setProductionOpen(true)
  }, [onProduction])

  const selectedProduct = productById(searchParams.get('product'))?.id ?? null

  const projectCounts = useMemo(() => {
    const counts = Object.fromEntries(PRODUCTS.map((product) => [product.id, 0])) as Record<ProductId, number>
    for (const project of userProjects) {
      const product = readProjectProduct(project)
      if (product) counts[product] += 1
    }
    return counts
  }, [userProjects])

  const estimateCounts = useMemo(() => {
    const counts = Object.fromEntries(PRODUCTS.map((product) => [product.id, 0])) as Record<ProductId, number>
    for (const project of userProjects) {
      if ((project.stage ?? 'PROJECT') !== 'TENDER') continue
      const product = readProjectProduct(project)
      if (product) counts[product] += 1
    }
    return counts
  }, [userProjects])

  const productListHref = (base: '/projects' | '/estimation' | '/analytics', id: ProductId) => {
    const next = new URLSearchParams()
    next.set('product', id)
    const q = searchParams.get('q')
    if (q && base === '/projects') next.set('q', q)
    return `${base}?${next.toString()}`
  }

  return (
    <aside className="uq-sidebar h-full w-[240px] flex flex-col">
      <div className="uq-sidebar-brand">
        <img src="/uniQube.png" alt="UNIQUBE" />
      </div>

      <nav className="uq-sidebar-nav">
        {hasPermission('projects.view') && (
          <div className="uq-nav-group">
            <button
              type="button"
              onClick={() => {
                setProjectsOpen((open) => !open)
                navigate('/projects')
              }}
              className={cn('uq-nav-item', onProjects && !selectedProduct && 'uq-nav-item-active')}
              aria-expanded={projectsOpen}
            >
              <FolderKanban className="h-[16px] w-[16px] shrink-0" />
              <span className="uq-nav-label">Projects</span>
              <ChevronDown className={cn('uq-nav-chevron ml-auto h-4 w-4 shrink-0 transition-transform', projectsOpen && 'rotate-180')} />
            </button>
            {projectsOpen && (
              <div className="uq-nav-children">
                {PRODUCTS.map((product) => {
                  const Icon = PRODUCT_ICONS[product.id]
                  const active = onProjects && selectedProduct === product.id
                  return (
                    <button
                      key={product.id}
                      type="button"
                      title={product.title}
                      onClick={() => navigate(productListHref('/projects', product.id))}
                      className={cn('uq-nav-item uq-nav-item-nested', active && 'uq-nav-item-active')}
                    >
                      <Icon className="h-[14px] w-[14px] shrink-0" />
                      <span className="uq-nav-label truncate">{product.title}</span>
                      <span className="uq-nav-count">{projectCounts[product.id]}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {hasPermission('estimate.view') && (
          <div className="uq-nav-group">
            <button
              type="button"
              onClick={() => {
                setEstimationOpen((open) => !open)
                navigate('/estimation')
              }}
              className={cn('uq-nav-item', onEstimation && !selectedProduct && 'uq-nav-item-active')}
              aria-expanded={estimationOpen}
            >
              <Calculator className="h-[16px] w-[16px] shrink-0" />
              <span className="uq-nav-label">Estimation</span>
              <ChevronDown className={cn('uq-nav-chevron ml-auto h-4 w-4 shrink-0 transition-transform', estimationOpen && 'rotate-180')} />
            </button>
            {estimationOpen && (
              <div className="uq-nav-children">
                {PRODUCTS.map((product) => {
                  const Icon = PRODUCT_ICONS[product.id]
                  const active = onEstimation && selectedProduct === product.id
                  return (
                    <button
                      key={product.id}
                      type="button"
                      title={product.title}
                      onClick={() => navigate(productListHref('/estimation', product.id))}
                      className={cn('uq-nav-item uq-nav-item-nested', active && 'uq-nav-item-active')}
                    >
                      <Icon className="h-[14px] w-[14px] shrink-0" />
                      <span className="uq-nav-label truncate">{product.title}</span>
                      <span className="uq-nav-count">{estimateCounts[product.id]}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {hasPermission('projects.view') && (
          <div className="uq-nav-group">
            <button
              type="button"
              onClick={() => {
                setAnalyticsOpen((open) => !open)
                navigate('/analytics')
              }}
              className={cn('uq-nav-item', onAnalytics && !selectedProduct && 'uq-nav-item-active')}
              aria-expanded={analyticsOpen}
            >
              <BarChart3 className="h-[16px] w-[16px] shrink-0" />
              <span className="uq-nav-label">Analytics</span>
              <ChevronDown className={cn('uq-nav-chevron ml-auto h-4 w-4 shrink-0 transition-transform', analyticsOpen && 'rotate-180')} />
            </button>
            {analyticsOpen && (
              <div className="uq-nav-children">
                {PRODUCTS.map((product) => {
                  const Icon = PRODUCT_ICONS[product.id]
                  const active = onAnalytics && selectedProduct === product.id
                  return (
                    <button
                      key={product.id}
                      type="button"
                      title={product.title}
                      onClick={() => navigate(productListHref('/analytics', product.id))}
                      className={cn('uq-nav-item uq-nav-item-nested', active && 'uq-nav-item-active')}
                    >
                      <Icon className="h-[14px] w-[14px] shrink-0" />
                      <span className="uq-nav-label truncate">{product.title}</span>
                      <span className="uq-nav-count">{projectCounts[product.id]}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {hasPermission('production') && (
          <div className="uq-nav-group">
            <button
              type="button"
              onClick={() => {
                setProductionOpen((open) => !open)
                navigate('/production')
              }}
              className={cn('uq-nav-item', onProduction && !onDesigning && !searchParams.get('shed') && 'uq-nav-item-active')}
              aria-expanded={productionOpen}
            >
              <Factory className="h-[16px] w-[16px] shrink-0" />
              <span className="uq-nav-label">Live production</span>
              <ChevronDown className={cn('uq-nav-chevron ml-auto h-4 w-4 shrink-0 transition-transform', productionOpen && 'rotate-180')} />
            </button>
            {productionOpen && (
              <div className="uq-nav-children">
                {SHEDS.map((shed) => (
                  <button
                    key={shed.id}
                    type="button"
                    onClick={() => navigate(`/production?shed=${shed.id}`)}
                    className={cn('uq-nav-item uq-nav-item-nested', onProduction && !onDesigning && searchParams.get('shed') === shed.id && 'uq-nav-item-active')}
                  >
                    <span className="uq-nav-label truncate">{shed.name}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => navigate('/production/design')}
                  className={cn('uq-nav-item uq-nav-item-nested', onDesigning && 'uq-nav-item-active')}
                >
                  <span className="uq-nav-label truncate">Designing</span>
                </button>
              </div>
            )}
          </div>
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
