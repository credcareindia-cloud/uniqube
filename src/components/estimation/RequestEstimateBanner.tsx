import { useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { getApiUrl } from '@/config/api'
import {
  clearRequestEstimateContext,
  readRequestEstimateContext,
  requestEstimateHubPath,
  setRequestEstimateContext,
} from '@/estimation/activeSystems'

type QuoteRow = {
  id: string
  projectName: string
  projectId: number | null
  note?: string
  email?: string
  createdAt?: string
  source?: string
  drawingName?: string | null
  modelName?: string | null
  hasDrawing?: boolean
  hasModel?: boolean
}

export type LinkedRequest = {
  id: string
  title: string
  brief: string | null
  source: string | null
  email: string | null
  createdAt: string | null
  drawingName: string | null
  modelName: string | null
  hasDrawing: boolean
  hasModel: boolean
}

function projectIdFromPath(pathname: string, paramId?: string): string | null {
  if (paramId) return paramId
  const match = /^\/projects\/([^/]+)\/estimate/.exec(pathname)
  return match?.[1] ?? null
}

export function useLinkedRequest(): LinkedRequest | null {
  const { id: routeProjectId } = useParams<{ id: string }>()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [quoteId, setQuoteId] = useState<string | null>(() => searchParams.get('request'))
  const [request, setRequest] = useState<LinkedRequest | null>(null)

  useEffect(() => {
    let cancelled = false
    const fromUrl = searchParams.get('request')
    const stored = readRequestEstimateContext()
    const projectId = projectIdFromPath(location.pathname, routeProjectId)

    const apply = (id: string | null) => {
      if (cancelled || !id) return
      setRequestEstimateContext(id)
      setQuoteId(id)
    }

    if (!projectId) {
      if (fromUrl) apply(fromUrl)
      else if (stored) apply(stored)
      return () => {
        cancelled = true
      }
    }

    authenticatedFetch(`projects/${projectId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((project: { metadata?: { quoteRequestId?: string } } | null) => {
        if (cancelled) return
        const fromProject = typeof project?.metadata?.quoteRequestId === 'string' ? project.metadata.quoteRequestId : null
        if (fromProject) {
          apply(fromProject)
          return
        }
        if (fromUrl) {
          apply(fromUrl)
          return
        }
        setQuoteId(null)
        setRequest(null)
        if (stored) clearRequestEstimateContext()
      })
      .catch(() => {
        if (cancelled) return
        if (fromUrl) apply(fromUrl)
        else {
          setQuoteId(null)
          setRequest(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [location.pathname, routeProjectId, searchParams])

  useEffect(() => {
    if (!quoteId) {
      setRequest(null)
      return
    }
    let cancelled = false
    authenticatedFetch(getApiUrl('quotes'))
      .then((res) => (res.ok ? res.json() : []))
      .then((rows: QuoteRow[]) => {
        if (cancelled) return
        const row = rows.find((q) => q.id === quoteId)
        const projectId = projectIdFromPath(location.pathname, routeProjectId)
        if (row?.projectId != null && projectId && String(row.projectId) !== projectId) {
          setQuoteId(null)
          setRequest(null)
          clearRequestEstimateContext()
          return
        }
        setRequest({
          id: quoteId,
          title: row?.projectName ?? 'Request',
          brief: row?.note?.trim() ? row.note : null,
          source: row?.source ?? null,
          email: row?.email ?? null,
          createdAt: row?.createdAt ?? null,
          drawingName: row?.drawingName ?? null,
          modelName: row?.modelName ?? null,
          hasDrawing: Boolean(row?.hasDrawing || row?.drawingName),
          hasModel: Boolean(row?.hasModel || row?.modelName),
        })
      })
      .catch(() => {
        if (!cancelled) {
          setRequest({
            id: quoteId,
            title: 'Request',
            brief: null,
            source: null,
            email: null,
            createdAt: null,
            drawingName: null,
            modelName: null,
            hasDrawing: false,
            hasModel: false,
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [quoteId, location.pathname, routeProjectId])

  return request
}

async function openQuoteFile(quoteId: string, kind: 'drawing' | 'model') {
  const res = await authenticatedFetch(getApiUrl(`quotes/${quoteId}/files/${kind}`))
  if (!res.ok) return
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener,noreferrer')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Keeps the linked request id available to estimate routes without showing a header strip. */
export function RequestEstimateSync() {
  useLinkedRequest()
  return null
}

export function RequestEstimateDetails({ className }: { className?: string }) {
  const request = useLinkedRequest()
  if (!request) return null

  const meta = [request.source, request.email, request.createdAt ? new Date(request.createdAt).toLocaleString() : null]
    .filter(Boolean)
    .join(' · ')

  return (
    <section className={['uq-request-details', className].filter(Boolean).join(' ')}>
      <h3>Request</h3>
      <p className="uq-request-details__title">
        {request.title}
        <span> · {request.id.slice(0, 8)}</span>
      </p>
      {meta ? <p className="uq-request-details__meta">{meta}</p> : null}
      <p className="uq-request-details__brief">
        {request.brief ? request.brief : 'No brief on this request.'}
      </p>
      <div className="uq-request-details__links">
        <Link to={requestEstimateHubPath(request.id)}>Open request</Link>
        {request.hasDrawing ? (
          <button type="button" onClick={() => void openQuoteFile(request.id, 'drawing')}>
            {request.drawingName ? `Open drawing · ${request.drawingName}` : 'Open drawing'}
          </button>
        ) : null}
        {request.hasModel ? (
          <button type="button" onClick={() => void openQuoteFile(request.id, 'model')}>
            {request.modelName ? `Open 3D model · ${request.modelName}` : 'Open 3D model'}
          </button>
        ) : null}
      </div>
    </section>
  )
}
