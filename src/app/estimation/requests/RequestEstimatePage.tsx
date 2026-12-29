import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, FileImage, Plus } from 'lucide-react'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { getApiUrl } from '@/config/api'
import { useRBAC } from '@/contexts/RBACContext'
import { RequestDetailSkeleton } from '@/components/ui/Skeletons'
import { ESTIMATION_SYSTEMS, type EstimationSystemId } from '@/estimation/systems'
import { estimationSystemsForProduct, productById, productNeedsEngineerInput, type ProductId } from '@/products'
import {
  loadProjectEstimationSnapshot,
  estimateEntryPath,
  openEstimatePath,
  productHasSingleEstimatePath,
  registerEstimationSystem,
  setRequestEstimateContext,
  systemShortLabel,
  systemStatusLabel,
  type ProjectEstimationSnapshot,
} from '@/estimation/activeSystems'

type QuoteRequest = {
  id: string
  name: string
  email: string
  projectName: string
  note: string
  product: string | null
  drawingName: string | null
  modelName: string | null
  hasDrawing: boolean
  status: string
  projectId: number | null
  createdAt: string
}

type DrawingDoc = { id: string; name: string }

function aed(value: number | null | undefined) {
  return value != null && value > 0 ? `AED ${value.toLocaleString('en-AE', { maximumFractionDigits: 0 })}` : '—'
}

export default function RequestEstimatePage() {
  const { quoteId } = useParams<{ quoteId: string }>()
  const navigate = useNavigate()
  const { hasPermission } = useRBAC()
  const canStart = hasPermission('estimate.edit')
  const [quote, setQuote] = useState<QuoteRequest | null>(null)
  const [snapshot, setSnapshot] = useState<ProjectEstimationSnapshot | null>(null)
  const [drawing, setDrawing] = useState<DrawingDoc | null>(null)
  const [drawingUrl, setDrawingUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<EstimationSystemId | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!quoteId) return
    setLoading(true)
    setError('')
    try {
      const res = await authenticatedFetch(getApiUrl('quotes'))
      if (!res.ok) throw new Error('Could not load the request')
      const rows = (await res.json()) as QuoteRequest[]
      const row = rows.find((r) => r.id === quoteId)
      if (!row) throw new Error('This request was not found')
      setQuote(row)

      if (row.projectId) {
        setRequestEstimateContext(row.id)
        const snap = await loadProjectEstimationSnapshot(row.projectId)
        if (snap.quoteRequestId) setRequestEstimateContext(snap.quoteRequestId)
        setSnapshot(snap)
        const docs = await authenticatedFetch(getApiUrl(`documents/${row.projectId}?category=DRAWINGS`))
        let previewed = false
        if (docs.ok) {
          const body = (await docs.json()) as { documents?: DrawingDoc[] }
          const first = body.documents?.[0]
          setDrawing(first ?? null)
          if (first) {
            const dl = await authenticatedFetch(getApiUrl(`documents/${row.projectId}/${first.id}/download`))
            if (dl.ok) {
              const { url } = (await dl.json()) as { url: string }
              setDrawingUrl(url)
              previewed = true
            }
          }
        }
        if (!previewed && (row.hasDrawing || row.drawingName)) {
          const file = await authenticatedFetch(getApiUrl(`quotes/${row.id}/files/drawing`))
          if (file.ok) {
            const blob = await file.blob()
            setDrawing({ id: row.id, name: row.drawingName || 'drawing.pdf' })
            setDrawingUrl(URL.createObjectURL(blob))
          } else {
            setDrawingUrl(null)
          }
        }
      } else {
        setSnapshot(null)
        setDrawing(null)
        setDrawingUrl(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the request')
    } finally {
      setLoading(false)
    }
  }, [quoteId])

  useEffect(() => {
    void load()
  }, [load])

  const quoteProduct = (productById(quote?.product)?.id ?? null) as ProductId | null
  const availableSystems = quoteProduct
    ? ESTIMATION_SYSTEMS.filter((system) => estimationSystemsForProduct(quoteProduct).includes(system.id))
    : []
  const startedSystems = useMemo(() => {
    if (!snapshot) return new Set<EstimationSystemId>()
    const allowed = new Set(availableSystems.map((system) => system.id))
    return new Set(snapshot.systems.filter((id) => allowed.has(id)))
  }, [snapshot, availableSystems])

  const openSystem = async (system: EstimationSystemId) => {
    if (!quote?.projectId) return
    setBusy(system)
    setError('')
    try {
      await registerEstimationSystem(quote.projectId, system)
      setRequestEstimateContext(quote.id)
      navigate(openEstimatePath(quote.projectId, system, quote.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this estimate')
      setBusy(null)
    }
  }

  const startProject = async () => {
    if (!quote || !canStart) return
    setBusy('lgs')
    setError('')
    try {
      const response = await authenticatedFetch(getApiUrl(`quotes/${quote.id}/start`), { method: 'POST' })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || data.error || 'Could not start the project')
      if (data.projectId) {
        navigate(estimateEntryPath({ projectId: data.projectId, product: quote.product, quoteId: quote.id }))
        return
      }
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the project')
    } finally {
      setBusy(null)
    }
  }

  if (!quoteId) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-[var(--uq-muted)]">Missing request id.</p>
        <Link to="/estimation/requests" className="mt-4 inline-block text-sm font-semibold text-[var(--uq-blue)]">
          Back to requests
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-6">
      <div>
        <Link
          to="/estimation/requests"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--uq-muted)] hover:text-[var(--uq-ink)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Requests
        </Link>
        <h1 className="mt-3 text-xl font-semibold text-[var(--uq-ink)] sm:text-2xl">{quote?.projectName ?? 'Estimate'}</h1>
        {quote && (
          <p className="mt-1 break-words text-sm text-[var(--uq-muted)]">
            Request {quote.id} · {new Date(quote.createdAt).toLocaleString()} · {quote.name} · {quote.email}
            {` · ${productById(quote.product)?.title ?? 'Unclassified'}`}
            {quote.drawingName ? ` · Drawing: ${quote.drawingName}` : ' · Text brief, no drawing attached'}
          </p>
        )}
        {quote?.note ? (
          <p className="mt-3 rounded border border-[var(--uq-line)] bg-white px-4 py-3 text-sm text-[var(--uq-ink)]">
            <span className="font-semibold">Brief. </span>
            {quote.note}
          </p>
        ) : quote ? (
          <p className="mt-3 text-sm text-[var(--uq-muted)]">No brief was entered on this request.</p>
        ) : null}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {loading ? (
        <RequestDetailSkeleton />
      ) : !quote ? (
        <p className="text-sm text-[var(--uq-muted)]">Request not found.</p>
      ) : !quote.projectId ? (
        <div className="uq-empty">
          <h2 className="text-lg font-semibold text-[var(--uq-ink)]">Start a tender project</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--uq-muted)]">
            Create the project from this request, then open the estimation path for the selected product.
          </p>
          {canStart && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void startProject()}
              className="uq-btn mt-6 inline-flex items-center gap-2 rounded px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {busy ? 'Starting…' : 'Start project'}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div className="rounded border border-[var(--uq-line)] bg-white p-4">
              <h2 className="text-sm font-semibold text-[var(--uq-ink)]">Documents</h2>
              <p className="mt-1 text-xs text-[var(--uq-muted)]">
                {drawingUrl
                  ? productNeedsEngineerInput(quoteProduct)
                    ? 'This drawing is stored on the request and on the project. Pricing still needs engineer input for this product.'
                    : 'This drawing is stored on the request. Opening the estimate restores it into Documents and reads the PDF.'
                  : quote.hasDrawing || quote.drawingName
                    ? 'A drawing name is on the request, but the file is not available to view.'
                    : quote.note
                      ? 'No drawing attached. This request is a text brief until a PDF is added.'
                      : 'No drawing attached yet.'}
              </p>
              {drawingUrl && drawing?.name?.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  title={drawing.name}
                  src={drawingUrl}
                  className="mt-3 h-[min(420px,55vh)] w-full rounded border border-black/10 bg-slate-50"
                />
              ) : drawingUrl ? (
                <img src={drawingUrl} alt={drawing?.name ?? 'Drawing'} className="mt-3 max-h-[420px] w-full rounded border border-black/10 object-contain bg-slate-50" />
              ) : (
                <div className="mt-3 flex flex-col items-center justify-center rounded border border-dashed border-black/15 bg-[var(--uq-offwhite)] py-12 text-center">
                  <FileImage className="mb-2 h-8 w-8 text-slate-400" />
                  <p className="text-sm text-[var(--uq-muted)]">
                    {quote.drawingName ? quote.drawingName : 'No drawing on this request yet'}
                  </p>
                </div>
              )}
            </div>
            <div className="rounded border border-[var(--uq-line)] bg-white p-4">
              <h2 className="text-sm font-semibold text-[var(--uq-ink)]">Tender</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div>
                  <dt className="text-[var(--uq-muted)]">Project</dt>
                  <dd className="font-semibold text-[var(--uq-ink)]">
                    <Link to={`/projects/${quote.projectId}`} className="hover:text-[var(--uq-blue)]">
                      #{quote.projectId} · open project
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--uq-muted)]">Product</dt>
                  <dd className="mt-1 text-[var(--uq-ink)]">
                    {productById(quoteProduct)?.title ?? 'Unclassified'}. Estimation follows this product.
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--uq-muted)]">Estimates</dt>
                  <dd className="mt-1 flex flex-wrap gap-1.5">
                    {productNeedsEngineerInput(quoteProduct) ? (
                      <span className="text-[var(--uq-muted)]">Engineer input required before pricing.</span>
                    ) : startedSystems.size === 0 ? (
                      <span className="text-[var(--uq-muted)]">Not opened yet.</span>
                    ) : (
                      [...startedSystems].map((id) => (
                        <span key={id} className="uq-pill border border-black/10 bg-white text-slate-700">
                          {systemShortLabel(id)} · {systemStatusLabel(snapshot?.bySystem[id], id)}
                        </span>
                      ))
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--uq-muted)]">Assumptions</dt>
                  <dd className="text-[var(--uq-ink)]">Default quantities, rates and commercial percentages stay provisional until a person reviews them. A selling price is shown only when the estimate supports one.</dd>
                </div>
              </dl>
            </div>
          </div>

          {startedSystems.size > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-[var(--uq-ink)]">Open an estimate</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {availableSystems.filter((s) => startedSystems.has(s.id)).map((system) => {
                  const summary = snapshot?.bySystem[system.id]
                  const sell = summary?.supported ? summary.sellTotal : null
                  return (
                    <article
                      key={system.id}
                      className="flex flex-col justify-between rounded border border-[var(--uq-line)] bg-white p-4 sm:flex-row sm:items-center"
                    >
                      <div>
                        <h3 className="font-semibold text-[var(--uq-ink)]">
                          {productHasSingleEstimatePath(quoteProduct) ? 'Estimation' : system.title}
                        </h3>
                        <p className="mt-0.5 text-sm text-[var(--uq-muted)]">{systemStatusLabel(summary, system.id)}</p>
                        <p className="mt-0.5 text-sm text-[var(--uq-muted)]">
                          {sell != null ? `Selling price ${aed(sell)}` : 'Selling price —'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void openSystem(system.id)}
                        className="uq-btn mt-3 inline-flex items-center gap-2 rounded px-4 py-2 text-sm font-semibold sm:mt-0 disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4" />
                        Open
                      </button>
                    </article>
                  )
                })}
              </div>
            </section>
          )}

          {!quoteProduct ? (
            <section className="rounded border border-[var(--uq-line)] bg-white p-5 text-sm text-[var(--uq-ink)]">
              Assign a product on this request before opening estimation. Existing estimates stay available from the project record.
            </section>
          ) : productNeedsEngineerInput(quoteProduct) ? (
            <section className="rounded border border-[var(--uq-line)] bg-white p-5 text-sm text-[var(--uq-ink)]">
              <p>{productById(quoteProduct)?.title} does not yet have an estimation engine. Quantities, rates and formulas need engineer input before this path can price a job.</p>
              {quote.projectId && (
                <Link
                  to={estimateEntryPath({ projectId: quote.projectId, product: quote.product, quoteId: quote.id })}
                  className="mt-4 inline-flex text-sm font-semibold text-[var(--uq-ink)] underline"
                >
                  Open estimate
                </Link>
              )}
            </section>
          ) : productHasSingleEstimatePath(quoteProduct) ? (
            startedSystems.size > 0 ? null : (
            <section className="rounded border border-[var(--uq-line)] bg-white p-5">
              <h2 className="text-lg font-semibold text-[var(--uq-ink)]">Open the estimate</h2>
              <p className="mt-1 text-sm text-[var(--uq-muted)]">
                This request is {productById(quoteProduct)?.title}. The estimate uses that product path and restores the request drawing into Documents.
              </p>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void openSystem(availableSystems[0].id)}
                className="uq-btn mt-4 inline-flex items-center gap-2 rounded px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                <Eye className="h-4 w-4" />
                {busy ? 'Opening…' : 'Open estimate'}
              </button>
            </section>
            )
          ) : (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--uq-ink)]">
              Choose the precast or hybrid path
            </h2>
            <p className="text-sm text-[var(--uq-muted)]">
              Precast buildings and Hybrid (LGS + precast) stay separate paths. Each keeps its own quantities and rates.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {availableSystems.filter((s) => !startedSystems.has(s.id)).map((system) => (
                <button
                  key={system.id}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void openSystem(system.id)}
                  className="group rounded border border-[var(--uq-line)] bg-white p-2.5 text-left transition hover:border-[#c5ced9] disabled:opacity-50"
                >
                  <img
                    src={system.image}
                    alt={system.title}
                    className="h-[120px] w-full rounded object-cover object-center"
                  />
                  <span className="mt-3 block px-1 text-sm font-semibold text-[var(--uq-ink)]">{system.title}</span>
                  <span className="mt-2 block px-1 text-xs font-semibold text-[var(--uq-blue)]">
                    {busy === system.id ? 'Opening…' : 'Open this path'}
                  </span>
                </button>
              ))}
            </div>
            {availableSystems.length > 0 && availableSystems.every((system) => startedSystems.has(system.id)) && (
              <p className="text-sm text-[var(--uq-muted)]">Both precast and hybrid paths are already open.</p>
            )}
          </section>
          )}
        </>
      )}
    </div>
  )
}