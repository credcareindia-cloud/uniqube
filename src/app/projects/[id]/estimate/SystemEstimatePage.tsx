import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react'
import { EstimateStudioSkeleton } from '@/components/ui/Skeletons'
import { useAuth } from '@/contexts/AuthContext'
import { useRBAC } from '@/contexts/RBACContext'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { apiFetch } from '@/studio/lib/api'
import { estimationSystem, type EstimationSystemId } from '@/estimation/systems'
import { RequestEstimateDetails, useLinkedRequest } from '@/components/estimation/RequestEstimateBanner'
import { estimateEntryPath, requestEstimateHubPath, withRequestQuery } from '@/estimation/activeSystems'
import { estimationHref, productAllowsEstimateSystem, readProjectProduct } from '@/products'

type PodRow = {
  id: string
  name: string
  kind: 'bathroom' | 'kitchen'
  qty: number
  lengthM: number
  widthM: number
}

type EstimateLine = {
  id: string
  group: string
  description: string
  quantity: number
  unit: string
  rate: number
  amount: number
}

type EstimateResult = {
  lines: EstimateLine[]
  directCost: number
  marginPct: number
  margin: number
  sellTotal: number
  metrics: Record<string, number | string>
  notes: string[]
  phases?: Array<{ phase: string; activity: string; rate: string; manpower: number }>
  schedule?: Array<{ floor: string; repeat: number; rooms: string }>
}

const PALM_GROVE_PODS: PodRow[] = [
  { id: 'ensuite', name: 'Ensuite', kind: 'bathroom', qty: 16, lengthM: 2.4, widthM: 1.8 },
  { id: 'guest', name: 'Guest bathroom', kind: 'bathroom', qty: 9, lengthM: 2.1, widthM: 1.6 },
  { id: 'wc', name: 'Ground floor WC', kind: 'bathroom', qty: 1, lengthM: 2.2, widthM: 1.8 },
  { id: 'master', name: 'Master bathroom', kind: 'bathroom', qty: 1, lengthM: 3.2, widthM: 2.4 },
  { id: 'powder', name: 'Powder room', kind: 'bathroom', qty: 1, lengthM: 1.8, widthM: 1.2 },
  { id: 'kitchen', name: 'Typical kitchen', kind: 'kitchen', qty: 8, lengthM: 3.0, widthM: 2.4 },
  { id: 'ph-kitchen', name: 'Penthouse kitchen', kind: 'kitchen', qty: 1, lengthM: 3.6, widthM: 2.8 },
]

type Field = { key: string; label: string; step?: string }

const FIELDS: Record<EstimationSystemId, Field[]> = {
  lgs: [
    { key: 'gfaM2', label: 'Gross floor area (m²)' },
    { key: 'wallCount', label: 'Walls' },
    { key: 'levels', label: 'Levels' },
    { key: 'sqftPerDay', label: 'Factory sq ft per day' },
    { key: 'wallsPerShift', label: 'Walls per shift' },
    { key: 'steelKgPerM2', label: 'Steel kg per m²' },
    { key: 'supplyAedKg', label: 'Framing supply (AED/kg)', step: '0.1' },
    { key: 'installAedM2', label: 'Erection (AED/m²)' },
    { key: 'boardAedM2', label: 'Boards (AED/m²)' },
    { key: 'marginPct', label: 'Margin %' },
  ],
  precast: [
    { key: 'floors', label: 'Floors' },
    { key: 'gfaM2', label: 'Gross floor area (m²)' },
    { key: 'wallAreaM2', label: 'Wall area (m²)' },
    { key: 'slabAreaM2', label: 'Slab area (m²)' },
    { key: 'stairFlights', label: 'Stair flights' },
    { key: 'coreCount', label: 'Cores' },
    { key: 'wallThicknessMm', label: 'Wall thickness (mm)' },
    { key: 'slabThicknessMm', label: 'Slab thickness (mm)' },
    { key: 'rebarKgPerM3', label: 'Rebar kg per m³' },
    { key: 'wallSupplyAedM2', label: 'Wall supply (AED/m²)' },
    { key: 'slabSupplyAedM2', label: 'Slab supply (AED/m²)' },
    { key: 'stairAedEach', label: 'Stair flight (AED)' },
    { key: 'coreAedEach', label: 'Core (AED)' },
    { key: 'connectionAedEach', label: 'Connection (AED)' },
    { key: 'installAedM2', label: 'Install (AED/m²)' },
    { key: 'craneAedDay', label: 'Crane (AED/day)' },
    { key: 'transportAedLoad', label: 'Transport (AED/load)' },
    { key: 'villaM2PerDay', label: 'Factory m² per day' },
    { key: 'marginPct', label: 'Margin %' },
  ],
  hybrid: [
    { key: 'floors', label: 'Floors' },
    { key: 'gfaM2', label: 'Gross floor area (m²)' },
    { key: 'precastSharePct', label: 'Precast share %' },
    { key: 'lgsSharePct', label: 'LGS share %' },
    { key: 'podCount', label: 'Pods' },
    { key: 'connectionCount', label: 'Interface connections' },
    { key: 'wallSupplyAedM2', label: 'Precast wall (AED/m²)' },
    { key: 'slabSupplyAedM2', label: 'Precast slab (AED/m²)' },
    { key: 'lgsAedM2', label: 'LGS infill (AED/m²)' },
    { key: 'siteBuiltAedM2', label: 'Site-built remainder (AED/m²)' },
    { key: 'podAedEach', label: 'Typical pod (AED)' },
    { key: 'connectionAedEach', label: 'Connection (AED)' },
    { key: 'villaM2PerDay', label: 'Precast m² per day' },
    { key: 'sqftPerDay', label: 'LGS sq ft per day' },
    { key: 'podsPerDay', label: 'Pods per day' },
    { key: 'marginPct', label: 'Margin %' },
  ],
  pods: [
    { key: 'bathroomFrameAed', label: 'Bathroom frame (AED)' },
    { key: 'bathroomMepAed', label: 'Bathroom MEP (AED)' },
    { key: 'bathroomWaterproofAed', label: 'Bathroom waterproofing (AED)' },
    { key: 'bathroomFinishAedM2', label: 'Bathroom finishes (AED/m²)' },
    { key: 'bathroomFixtureAed', label: 'Bathroom fixtures (AED)' },
    { key: 'kitchenFrameAed', label: 'Kitchen frame (AED)' },
    { key: 'kitchenMepAed', label: 'Kitchen MEP (AED)' },
    { key: 'kitchenFinishAedM2', label: 'Kitchen finishes (AED/m²)' },
    { key: 'kitchenFixtureAed', label: 'Kitchen joinery (AED)' },
    { key: 'labourAedHour', label: 'Factory labour (AED/h)' },
    { key: 'crewSize', label: 'Assembly crew' },
    { key: 'shiftHours', label: 'Shift hours' },
    { key: 'transportAedEach', label: 'Transport (AED/pod)' },
    { key: 'installAedEach', label: 'Install (AED/pod)' },
    { key: 'podsPerDay', label: 'Pods per day' },
    { key: 'marginPct', label: 'Margin %' },
  ],
}

const METRIC_LABEL: Record<string, string> = {
  gfaM2: 'Gross floor',
  gfaSqft: 'Gross floor sq ft',
  wallCount: 'Walls',
  levels: 'Levels',
  steelKg: 'Steel kg',
  factoryDays: 'Factory days',
  daysByArea: 'Days by area',
  daysByWalls: 'Days by walls',
  floors: 'Floors',
  concreteM3: 'Concrete m³',
  rebarKg: 'Rebar kg',
  wallPanels: 'Wall panels',
  slabPanels: 'Slab panels',
  craneDays: 'Crane days',
  transportLoads: 'Transport loads',
  precastSharePct: 'Precast %',
  lgsSharePct: 'LGS %',
  siteSharePct: 'Site-built %',
  precastGfaM2: 'Precast m²',
  lgsGfaM2: 'LGS m²',
  siteGfaM2: 'Site-built m²',
  podCount: 'Pods',
  connectionCount: 'Connections',
  precastDays: 'Precast days',
  lgsDays: 'LGS days',
  podDays: 'Pod days',
  bathroomCount: 'Bathrooms',
  kitchenCount: 'Kitchens',
  finishM2: 'Finish m²',
  podsPerDay: 'Pods per day',
  crewSize: 'Assembly crew',
  shiftHours: 'Shift hours',
  labourHoursPerPod: 'Labour hours / pod',
}

function aed(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? `AED ${value.toLocaleString('en-AE', { maximumFractionDigits: 0 })}` : '—'
}

function fieldValue(value: unknown) {
  if (value == null || value === '') return ''
  const parsed = Number(value)
  return Number.isFinite(parsed) ? String(parsed) : ''
}

function parseField(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export default function SystemEstimatePage({ systemId }: { systemId: EstimationSystemId }) {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const requestQuery = searchParams.get('request')
  const { user } = useAuth()
  const { hasPermission } = useRBAC()
  const system = estimationSystem(systemId)
  const canEdit = hasPermission('estimate.edit')
  const [projectName, setProjectName] = useState<string | null>(null)
  const [redirectTo, setRedirectTo] = useState<string | null>(null)
  const [inputs, setInputs] = useState<Record<string, unknown> | null>(null)
  const [result, setResult] = useState<EstimateResult | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const requestId = useLinkedRequest()?.id ?? null

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setRedirectTo(null)
    authenticatedFetch(`projects/${id}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((project) => {
        if (cancelled) return
        const product = project ? readProjectProduct(project) : null
        if (product && !productAllowsEstimateSystem(product, systemId)) {
          setRedirectTo(estimateEntryPath({
            projectId: id,
            product,
            quoteId: requestQuery,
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
  }, [id, requestQuery, systemId])

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setInputs(null)
    setResult(null)
    setSaved(false)
    setSavedAt(null)
    setError(null)
    apiFetch(`/api/projects/p${id}/system-estimates/${systemId}`)
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body?.error || 'Could not open this estimate.')
        if (cancelled) return
        setInputs(body.inputs ?? {})
        setResult(body.result ?? null)
        setSaved(Boolean(body.saved))
        setSavedAt(body.saved ? body.updatedAt : null)
        setDirty(false)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open this estimate.')
      })
    return () => {
      cancelled = true
    }
  }, [id, systemId])

  useEffect(() => {
    if (!inputs || !dirty) return
    const handle = window.setTimeout(() => {
      apiFetch(`/api/system-estimates/${systemId}/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs }),
      })
        .then(async (response) => {
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error || 'Could not calculate.')
          setResult(body.result ?? null)
        })
        .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not calculate.'))
    }, 220)
    return () => window.clearTimeout(handle)
  }, [dirty, inputs, systemId])

  const pods = useMemo(() => (Array.isArray(inputs?.pods) ? (inputs?.pods as PodRow[]) : []), [inputs])

  function patch(key: string, value: unknown) {
    setInputs((current) => ({ ...(current ?? {}), [key]: value }))
    setDirty(true)
    setError(null)
  }

  function patchPod(podId: string, key: keyof PodRow, value: string) {
    const next = pods.map((pod) => {
      if (pod.id !== podId) return pod
      if (key === 'name' || key === 'kind' || key === 'id') return { ...pod, [key]: value }
      return { ...pod, [key]: parseField(value) ?? 0 }
    })
    patch('pods', next)
  }

  async function save() {
    if (!id || !inputs || !canEdit) return
    setSaving(true)
    setError(null)
    try {
      const response = await apiFetch(`/api/projects/p${id}/system-estimates/${systemId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body?.error || 'Could not save.')
      setInputs(body.inputs)
      setResult(body.result ?? null)
      setSaved(true)
      setSavedAt(body.updatedAt)
      setDirty(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  if (!system || !id) {
    return (
      <div className="min-h-screen grid place-items-center bg-[#f6f7fb]">
        <p>That estimate is not available.</p>
      </div>
    )
  }

  if (redirectTo) {
    return <Navigate to={redirectTo} replace />
  }

  if (!projectName || (!inputs && !error)) {
    return (
      <EstimateStudioSkeleton />
    )
  }

  const metrics = result ? Object.entries(result.metrics).filter(([key]) => METRIC_LABEL[key]) : []

  return (
    <div className="min-h-screen bg-[#f4f6fb] text-[var(--uq-ink)]" style={{ backgroundImage: 'linear-gradient(rgba(1,1,39,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(1,1,39,0.04) 1px, transparent 1px)', backgroundSize: '24px 24px' }}>
      <header className="sticky top-0 z-20 border-b border-black/5 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Link
              to={requestId ? requestEstimateHubPath(requestId) : estimationHref()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[var(--uq-ink)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {requestId ? 'Request' : system.title}
            </Link>
            <h1 className="truncate text-lg font-semibold">{projectName}</h1>
            <p className="text-xs text-slate-500">{user?.name || 'UniQube'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {system.id === 'lgs' && (
              <Link to={withRequestQuery(`/projects/${id}/estimate`)} className="inline-flex items-center rounded border border-black/10 bg-white px-3 py-2 text-sm font-semibold">
                Open drawing estimate
              </Link>
            )}
            <button
              type="button"
              onClick={save}
              disabled={!canEdit || saving || !dirty}
              className="uq-btn inline-flex items-center gap-2 rounded px-4 py-2 text-sm font-semibold disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving' : dirty ? 'Save estimate' : saved ? 'Saved' : 'Save estimate'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid min-w-0 max-w-[1400px] grid-cols-1 gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <RequestEstimateDetails className="min-w-0 lg:col-span-2" />
        <section className="rounded border border-[var(--uq-line)] bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--uq-muted)]">Step 1</p>
          <h2 className="text-base font-semibold">Inputs</h2>
          <p className="mt-1 text-sm text-[var(--uq-muted)]">
            {system.id === 'lgs'
              ? 'Factory programme and a preliminary framing allowance. The priced drawing estimate stays in the LGS studio.'
              : 'Only known drawing figures are filled in. Enter the remaining quantities and rates before a total can be shown. Saving stores this draft.'}
          </p>
          {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          {system.id === 'pods' && (
            <div className="mt-4 space-y-3">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setInputs((current) => ({
                      ...(current ?? {}),
                      pods: PALM_GROVE_PODS,
                      crewSize: 106,
                      shiftHours: 10,
                      podsPerDay: 30,
                    }))
                    setDirty(true)
                  }}
                  className="inline-flex items-center rounded border border-black/10 px-3 py-2 text-sm font-semibold"
                >
                  Load Palm Grove schedule
                </button>
              )}
              {pods.map((pod) => (
                <div key={pod.id} className="rounded border border-black/5 bg-[#f8f8fb] p-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="col-span-2 text-xs font-medium text-slate-600 sm:col-span-2">
                      Name
                      <input value={pod.name} onChange={(event) => patchPod(pod.id, 'name', event.target.value)} className="mt-1 w-full rounded border border-black/10 px-2 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Kind
                      <select value={pod.kind} onChange={(event) => patchPod(pod.id, 'kind', event.target.value)} className="mt-1 w-full rounded border border-black/10 px-2 py-2 text-sm">
                        <option value="bathroom">Bathroom</option>
                        <option value="kitchen">Kitchen</option>
                      </select>
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Qty
                      <input type="number" min={0} value={pod.qty} onChange={(event) => patchPod(pod.id, 'qty', event.target.value)} className="mt-1 w-full rounded border border-black/10 px-2 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Length m
                      <input type="number" min={0.8} step="0.1" value={pod.lengthM} onChange={(event) => patchPod(pod.id, 'lengthM', event.target.value)} className="mt-1 w-full rounded border border-black/10 px-2 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Width m
                      <input type="number" min={0.8} step="0.1" value={pod.widthM} onChange={(event) => patchPod(pod.id, 'widthM', event.target.value)} className="mt-1 w-full rounded border border-black/10 px-2 py-2 text-sm" />
                    </label>
                  </div>
                  {canEdit && (
                    <button type="button" onClick={() => patch('pods', pods.filter((item) => item.id !== pod.id))} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-red-700">
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => patch('pods', [...pods, { id: `pod-${Date.now()}`, name: 'Bathroom pod', kind: 'bathroom', qty: 1, lengthM: 2.4, widthM: 1.8 }])}
                  className="inline-flex items-center gap-2 rounded border border-black/10 px-3 py-2 text-sm font-semibold"
                >
                  <Plus className="h-4 w-4" />
                  Add pod type
                </button>
              )}
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FIELDS[system.id].map((field) => (
              <label key={field.key} className="text-xs font-medium text-slate-600">
                {field.label}
                <input
                  type="number"
                  step={field.step ?? '1'}
                  disabled={!canEdit}
                  value={fieldValue(inputs?.[field.key])}
                  onChange={(event) => patch(field.key, parseField(event.target.value))}
                  className="mt-1 w-full rounded border border-black/10 px-2 py-2 text-sm text-[var(--uq-ink)] disabled:bg-slate-50"
                />
              </label>
            ))}
          </div>
        </section>

        <section className="rounded border border-[var(--uq-line)] bg-white p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--uq-muted)]">Step 2</p>
              <h2 className="text-base font-semibold">Results</h2>
              <p className="text-sm text-[var(--uq-muted)]">
                {savedAt ? `Saved ${new Date(savedAt).toLocaleString()}` : 'Unsaved draft'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Sell total</p>
              <p className="text-2xl font-semibold">{result ? aed(result.sellTotal) : '—'}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {metrics.map(([key, value]) => (
              <div key={key} className="rounded bg-[#f8f8fb] px-3 py-2">
                <p className="text-[11px] text-slate-500">{METRIC_LABEL[key]}</p>
                <p className="text-sm font-semibold">{typeof value === 'number' ? value.toLocaleString('en-AE') : value}</p>
              </div>
            ))}
          </div>

          {result?.schedule && result.schedule.length > 0 && (
            <div className="mt-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Floor schedule</h3>
              {result.schedule.map((row) => (
                <div key={row.floor} className="rounded bg-[#f8f8fb] px-3 py-2">
                  <p className="text-sm font-semibold">{row.floor} · ×{row.repeat}</p>
                  <p className="text-xs text-slate-500">{row.rooms}</p>
                </div>
              ))}
            </div>
          )}

          {result?.phases && result.phases.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Assembly team</h3>
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-xs text-slate-500">
                    <th className="py-2 pr-3 font-medium">Phase</th>
                    <th className="py-2 pr-3 font-medium">Activity</th>
                    <th className="py-2 pr-3 font-medium">Rate</th>
                    <th className="py-2 text-right font-medium">Crew</th>
                  </tr>
                </thead>
                <tbody>
                  {result.phases.map((phase) => (
                    <tr key={`${phase.phase}-${phase.activity}`} className="border-b border-black/5">
                      <td className="py-2 pr-3 text-xs text-slate-500">{phase.phase}</td>
                      <td className="py-2 pr-3">{phase.activity}</td>
                      <td className="py-2 pr-3 text-xs text-slate-500">{phase.rate}</td>
                      <td className="py-2 text-right">{phase.manpower}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!result && (
            <p className="mt-4 text-sm text-slate-500">
              A selling price appears after the quantities and rates needed for this system are entered. UniQube does not invent missing figures.
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-black/5 text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Item</th>
                  <th className="py-2 pr-3 font-medium">Qty</th>
                  <th className="py-2 pr-3 font-medium">Rate</th>
                  <th className="py-2 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(result?.lines ?? []).map((line) => (
                  <tr key={line.id} className="border-b border-black/5">
                    <td className="py-2 pr-3">
                      <p className="font-medium">{line.description}</p>
                      <p className="text-[11px] text-slate-500">{line.group}</p>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">{line.quantity.toLocaleString('en-AE')} {line.unit}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{line.rate.toLocaleString('en-AE')}</td>
                    <td className="py-2 text-right whitespace-nowrap">{aed(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result && (
            <div className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between"><span>Direct cost</span><span>{aed(result.directCost)}</span></div>
              <div className="flex justify-between"><span>Margin {result.marginPct}%</span><span>{aed(result.margin)}</span></div>
              <div className="flex justify-between font-semibold"><span>Sell total</span><span>{aed(result.sellTotal)}</span></div>
            </div>
          )}

          <ul className="mt-4 space-y-1 text-xs text-slate-500">
            {(result?.notes ?? []).map((note) => <li key={note}>{note}</li>)}
          </ul>
        </section>
      </main>
    </div>
  )
}
