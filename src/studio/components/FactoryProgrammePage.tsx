import { useEffect, useMemo, useState } from 'react'
import { useRBAC } from '@/contexts/RBACContext'
import { apiFetch } from '../lib/api'

type Field = { key: string; label: string; step?: string }

const FIELDS: Field[] = [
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
]

const METRIC_LABEL: Record<string, string> = {
  gfaM2: 'Gross floor',
  gfaSqft: 'Gross floor sq ft',
  wallCount: 'Walls',
  levels: 'Levels',
  steelKg: 'Steel kg',
  factoryDays: 'Factory days',
  daysByArea: 'Days by area',
  daysByWalls: 'Days by walls',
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
}

function aed(value: number) {
  return `AED ${value.toLocaleString('en-AE', { maximumFractionDigits: 0 })}`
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

function aedOrDash(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? aed(value) : '—'
}

/** Factory programme for an LGS tender. Figures stay on the LGS system estimate, separate from the drawing BOQ. */
export function FactoryProgrammePage({ projectId }: { projectId: string }) {
  const { hasPermission } = useRBAC()
  const canEdit = hasPermission('estimate.edit')
  const [inputs, setInputs] = useState<Record<string, unknown> | null>(null)
  const [result, setResult] = useState<EstimateResult | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    let cancelled = false
    setInputs(null)
    setResult(null)
    setError(null)
    apiFetch(`/api/projects/${projectId}/system-estimates/lgs`)
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body?.error || 'Could not open the factory programme.')
        if (cancelled) return
        setInputs(body.inputs ?? {})
        setResult(body.supported === false ? null : body.result ?? null)
        setSavedAt(body.saved ? body.updatedAt : null)
        setDirty(false)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open the factory programme.')
      })
    return () => {
      cancelled = true
    }
  }, [projectId])

  useEffect(() => {
    if (!inputs || !dirty) return
    const handle = window.setTimeout(() => {
      apiFetch('/api/system-estimates/lgs/calculate', {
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
  }, [dirty, inputs])

  function patch(key: string, value: unknown) {
    setInputs((current) => ({ ...(current ?? {}), [key]: value }))
    setDirty(true)
    setError(null)
  }

  async function save() {
    if (!inputs || !canEdit) return
    setSaving(true)
    setError(null)
    try {
      const response = await apiFetch(`/api/projects/${projectId}/system-estimates/lgs`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body?.error || 'Could not save.')
      setInputs(body.inputs)
      setResult(body.result ?? null)
      setSavedAt(body.updatedAt)
      setDirty(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  const metrics = useMemo(
    () => (result ? Object.entries(result.metrics).filter(([key]) => METRIC_LABEL[key]) : []),
    [result],
  )

  return (
    <div className="uq-page factory-page">
      <header className="factory-page__head">
        <div>
          <p className="factory-page__kicker">Preliminary · not the drawing estimate</p>
          <h1>Factory programme</h1>
          <p className="factory-page__lead">
            Assumptions for factory days and a framing allowance. The priced LGS bill still comes from the drawing, engines and BOQ.
          </p>
        </div>
        <div className="factory-page__actions">
          <span className="factory-page__saved">{savedAt ? `Last saved ${new Date(savedAt).toLocaleString()}` : 'Not saved yet'}</span>
          <button type="button" className="os-btn os-btn--primary" onClick={() => void save()} disabled={!canEdit || saving || !dirty}>
            {saving ? 'Saving' : dirty ? 'Save programme' : savedAt ? 'Saved' : 'Save programme'}
          </button>
        </div>
      </header>

      {error && <p className="factory-page__error">{error}</p>}

      {!inputs && !error ? (
        <div className="factory-page__skeleton" aria-busy="true" aria-label="Loading factory programme">
          <div className="factory-page__card">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="factory-page__skel-row" />
            ))}
          </div>
          <div className="factory-page__card">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="factory-page__skel-row" />
            ))}
          </div>
        </div>
      ) : (
        <div className="factory-page__grid">
          <section className="factory-page__card">
            <h2>Assumptions</h2>
            <p className="factory-page__hint">Change a value and the preliminary result updates. Saving stores this programme only.</p>
            <div className="factory-page__fields">
              {FIELDS.map((field) => (
                <label key={field.key}>
                  {field.label}
                  <input
                    type="number"
                    step={field.step ?? '1'}
                    disabled={!canEdit}
                    value={fieldValue(inputs?.[field.key])}
                    onChange={(event) => patch(field.key, parseField(event.target.value))}
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="factory-page__card">
            <div className="factory-page__result-head">
              <div>
                <h2>Preliminary result</h2>
                <p className="factory-page__hint">Not added to the drawing selling price.</p>
              </div>
              <div className="factory-page__sell">
                <span>Preliminary total</span>
                <strong>{result ? aedOrDash(result.sellTotal) : '—'}</strong>
              </div>
            </div>

            <div className="factory-page__metrics">
              {metrics.map(([key, value]) => (
                <div key={key}>
                  <span>{METRIC_LABEL[key]}</span>
                  <b>{typeof value === 'number' ? value.toLocaleString('en-AE') : value}</b>
                </div>
              ))}
            </div>

            <div className="factory-page__table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Rate</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {(result?.lines ?? []).map((line) => (
                    <tr key={line.id}>
                      <td>
                        <strong>{line.description}</strong>
                        <small>{line.group}</small>
                      </td>
                      <td>
                        {line.quantity.toLocaleString('en-AE')} {line.unit}
                      </td>
                      <td>{line.rate.toLocaleString('en-AE')}</td>
                      <td>{aed(line.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {result && (
              <div className="factory-page__totals">
                <div>
                  <span>Direct cost</span>
                  <span>{aed(result.directCost)}</span>
                </div>
                <div>
                  <span>Margin {result.marginPct}%</span>
                  <span>{aed(result.margin)}</span>
                </div>
                <div>
                  <span>Preliminary total</span>
                  <span>{aed(result.sellTotal)}</span>
                </div>
              </div>
            )}

            <ul className="factory-page__notes">
              {(result?.notes ?? []).map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  )
}