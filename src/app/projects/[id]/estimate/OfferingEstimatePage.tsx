import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { productById, productNeedsEngineerInput, readProjectProduct } from '@/products'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { RequestEstimateDetails } from '@/components/estimation/RequestEstimateBanner'
import { CardGridSkeleton } from '@/components/ui/Skeletons'

type OfferingProject = {
  id: number | string
  name?: string | null
  product?: string | null
  metadata?: Record<string, unknown> | null
}

export default function OfferingEstimatePage() {
  const { id } = useParams<{ id: string }>()
  const [project, setProject] = useState<OfferingProject | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setLoading(true)
    setError('')
    authenticatedFetch(`projects/${id}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load this project')
        return response.json() as Promise<OfferingProject>
      })
      .then((row) => {
        if (!cancelled) setProject(row)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load this project')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const product = project ? readProjectProduct(project) : null
  const card = productById(product)

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[760px] p-1 sm:p-4">
        <CardGridSkeleton cards={1} label="Loading estimation" />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-4 p-1 sm:p-4">
      <Link
        to={product ? `/projects?product=${product}` : '/projects'}
        className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--uq-muted)] hover:text-[var(--uq-ink)]"
      >
        <ArrowLeft className="h-4 w-4" />
        {card?.title ?? 'Projects'}
      </Link>
      <h1 className="text-xl font-semibold text-[var(--uq-ink)] sm:text-2xl">
        {project?.name ?? 'Project'} · Estimation
      </h1>
      <RequestEstimateDetails />
      {error ? (
        <p className="text-sm text-[var(--uq-ink)]">{error}</p>
      ) : productNeedsEngineerInput(product) ? (
        <div className="rounded border border-[var(--uq-line)] bg-white p-5 text-sm text-[var(--uq-ink)]">
          <p>
            {card?.title} does not yet have an estimation engine. Quantities, rates and formulas need
            engineer input before this path can price a job.
          </p>
          <p className="mt-3 text-[var(--uq-muted)]">
            Drawings, documents and the project record stay available on the project page.
          </p>
          {id && (
            <Link to={`/projects/${id}`} className="mt-4 inline-flex text-sm font-semibold text-[var(--uq-ink)] underline">
              Open project
            </Link>
          )}
        </div>
      ) : (
        <p className="text-sm text-[var(--uq-muted)]">Open this project from its product list to use the existing estimation path.</p>
      )}
    </div>
  )
}
