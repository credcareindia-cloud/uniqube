import { useEffect, useState } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { useAuth } from '@/contexts/AuthContext'
import { EstimateStudioSkeleton } from '@/components/ui/Skeletons'
import { estimateEntryPath } from '@/estimation/activeSystems'
import { productAllowsEstimateSystem, readProjectProduct } from '@/products'
import { StudioHost } from './StudioHost'

export default function ProjectEstimatePage() {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const requestId = searchParams.get('request')
  const { user } = useAuth()
  const [projectName, setProjectName] = useState<string | null>(null)
  const [redirectTo, setRedirectTo] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setProjectName(null)
    setRedirectTo(null)
    authenticatedFetch(`projects/${id}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((project) => {
        if (cancelled) return
        const product = project ? readProjectProduct(project) : null
        if (product && !productAllowsEstimateSystem(product, 'lgs')) {
          setRedirectTo(estimateEntryPath({
            projectId: id,
            product,
            quoteId: requestId,
          }))
          return
        }
        setProjectName(typeof project?.name === 'string' && project.name ? project.name : 'Estimate')
      })
      .catch(() => {
        if (!cancelled) setProjectName('Estimate')
      })
    return () => {
      cancelled = true
    }
  }, [id, requestId])

  if (redirectTo) {
    return <Navigate to={redirectTo} replace />
  }

  if (!id || !projectName) {
    return (
      <EstimateStudioSkeleton />
    )
  }

  return (
    <div className="h-screen w-screen overflow-hidden">
      <StudioHost
        projectId={`p${id}`}
        projectName={projectName}
        user={{ name: user?.name || 'Uniqube', email: user?.email || 'studio@uniqube.co' }}
      />
    </div>
  )
}
