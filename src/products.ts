import type { EstimationSystemId } from '@/estimation/systems'

export type ProductId = 'warehouse' | 'modular' | 'pods' | 'lgs' | 'precast-hybrid' | 'facade'

export type ProductCard = {
  id: ProductId
  title: string
  image: string
}

/** Six separate offerings. Image + title only. */
export const PRODUCTS: ProductCard[] = [
  { id: 'warehouse', title: 'Warehouse', image: '/products/warehouse.jpg' },
  { id: 'modular', title: 'Modular building', image: '/products/modular.jpg' },
  { id: 'pods', title: 'POD (bath and kitchen)', image: '/products/pods.jpg' },
  { id: 'lgs', title: 'LGS structure', image: '/products/lgs.jpg' },
  { id: 'precast-hybrid', title: 'Precast/hybrid structure', image: '/products/precast-hybrid.jpg' },
  { id: 'facade', title: 'Facade', image: '/products/facade.jpg' },
]

export function productById(id: string | null | undefined): ProductCard | null {
  if (!id) return null
  return PRODUCTS.find((product) => product.id === id) ?? null
}

export function readProjectProduct(project: { product?: string | null; metadata?: Record<string, unknown> | null }): ProductId | null {
  const fromField = productById(project.product)?.id
  if (fromField) return fromField
  const meta = project.metadata?.product
  return typeof meta === 'string' ? productById(meta)?.id ?? null : null
}

/**
 * Estimation engines that already exist for this offering.
 * Precast buildings and Hybrid (LGS + precast) stay separate paths.
 * Warehouse, modular building and facade have no engine yet.
 */
export function estimationSystemsForProduct(product: ProductId | null): EstimationSystemId[] {
  if (product === 'lgs') return ['lgs']
  if (product === 'pods') return ['pods']
  if (product === 'precast-hybrid') return ['precast', 'hybrid']
  if (product == null) return ['lgs', 'precast', 'hybrid', 'pods']
  return []
}

export function productNeedsEngineerInput(product: ProductId | null): boolean {
  return product === 'warehouse' || product === 'modular' || product === 'facade'
}

/** Unclassified legacy projects keep the existing engines. A classified product may open only its own paths. */
export function productAllowsEstimateSystem(product: ProductId | null, system: EstimationSystemId): boolean {
  if (product == null) return true
  return estimationSystemsForProduct(product).includes(system)
}

const SELECTED_PRODUCT_KEY = 'uq-selected-product'

export function rememberProduct(id: string | null | undefined) {
  if (typeof window === 'undefined') return
  const product = productById(id)?.id
  if (product) sessionStorage.setItem(SELECTED_PRODUCT_KEY, product)
}

export function readRememberedProduct(): ProductId | null {
  if (typeof window === 'undefined') return null
  return productById(sessionStorage.getItem(SELECTED_PRODUCT_KEY))?.id ?? null
}

export function carriedProduct(queryProduct?: string | null): ProductId | null {
  return productById(queryProduct)?.id ?? readRememberedProduct()
}

export function estimationHref(queryProduct?: string | null): string {
  const product = carriedProduct(queryProduct)
  return product ? `/estimation?product=${product}` : '/projects'
}
