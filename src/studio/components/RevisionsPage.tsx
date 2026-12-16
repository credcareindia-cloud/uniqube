import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileText, GitCompare, History, RotateCcw, Save, X } from 'lucide-react'
import clsx from 'clsx'
import { flushPersist, resumeWrites, suspendWrites } from '../lib/projectLibrary'
import { publishEstimateNow } from '../lib/estimateSnapshot'
import { timeAgo } from '../lib/workspaceRecords'
import {
  SAVE_REASONS,
  compareRevisions,
  listRevisions,
  money,
  openRevisionDrawing,
  refreshRevisionStatus,
  restoreRevision,
  revisionDetail,
  saveRevision,
  signed,
  startFreshEstimate,
  type Revision,
  type RevisionDetail,
  type RevisionDiff,
  type RevisionReason,
  type RevisionTotals,
  type WorkingStatus,
} from '../lib/revisions'

const ENGINE_LABEL: Record<string, string> = {
  foundation: 'Sub structure',
  superstructure: 'Super structure',
  architecture: 'Architecture',
  mep: 'MEP',
  dry_cost: 'Dry cost',
}

const LINE_FIELD_LABEL: Record<string, string> = {
  tag: 'Tag',
  system: 'System',
  type: 'Description',
  floor: 'Floor',
  quantity: 'Qty',
  unit: 'Unit',
  unitPrice: 'Rate',
  confirmed: 'Confirmed',
}

function Skeleton({ rows }: { rows: number }) {
  return (
    <div className="pm-skeleton" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  )
}

function show(value: unknown): string {
  if (value == null || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'number') return value.toLocaleString(undefined, { maximumFractionDigits: 2 })
  return String(value)
}

function fieldName(path: string): string {
  return path
    .replace(/^projectContext\./, '')
    .replace(/^projectSetup\./, 'setup.')
    .split('.')
    .map((part) => part.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    .join(' › ')
}

function Totals({ summary, note }: { summary: RevisionTotals; note?: boolean }) {
  const cur = summary.currency || 'AED'
  return (
    <>
      <dl className="rv-stats">
        <div>
          <dt>Selling price</dt>
          <dd>{money(summary.sell, cur)}</dd>
        </div>
        <div>
          <dt>Per sqft</dt>
          <dd>{summary.perSqft == null ? '—' : `${cur} ${summary.perSqft.toLocaleString()}`}</dd>
        </div>
        <div>
          <dt>GFA</dt>
          <dd>{summary.gfaM2 == null ? '—' : `${summary.gfaM2.toLocaleString()} m²`}</dd>
        </div>
        <div>
          <dt>Bill lines</dt>
          <dd>
            {summary.lines}
            {summary.unconfirmedLines > 0 && <small> · {summary.unconfirmedLines} unconfirmed</small>}
          </dd>
        </div>
        <div>
          <dt>Drawings</dt>
          <dd>{summary.documents.length}</dd>
        </div>
      </dl>
      {note && summary.calculated && !summary.calculatedForThisVersion && (
        <p className="pm-muted rv-note">Figures are from the last calculation, made before the latest change.</p>
      )}
      {note && !summary.calculated && <p className="pm-muted rv-note">Not calculated yet.</p>}
    </>
  )
}

function Byline({ revision }: { revision: Revision }) {
  return (
    <span className="pm-byline">
      {revision.via === 'mcp' && <b className="pm-ai">AI</b>}
      {revision.author} · {new Date(revision.createdAt).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
    </span>
  )
}

function DetailView({
  projectId,
  detail,
  previous,
  isBase,
  onCompare,
  onRestore,
}: {
  projectId: string
  detail: RevisionDetail
  previous: Revision | null
  isBase: boolean
  onCompare: (from: string, to: string) => void
  onRestore: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const cur = detail.summary.currency || 'AED'
  return (
    <div className="rv-detail">
      <div className="rv-detail__head">
        <span className="rv-tag">{detail.label}</span>
        <div className="rv-detail__title">
          <h2>{detail.title}</h2>
          <p>
            <span className={clsx('rv-reason', `rv-reason--${detail.reason}`)}>{detail.reasonLabel}</span>
            {isBase && <span className="rv-reason rv-reason--base">Working copy started here</span>}
            {detail.offers.map((offer) => (
              <span key={offer.id} className="rv-reason rv-reason--offer">
                Offer {offer.label} {offer.status}
              </span>
            ))}
          </p>
          <Byline revision={detail} />
        </div>
      </div>
      {detail.notes && <p className="pm-card__body rv-notes">{detail.notes}</p>}

      <div className="rv-actions">
        <button type="button" className="os-btn" onClick={() => onCompare(detail.id, 'working')}>
          <GitCompare size={14} /> Compare with working copy
        </button>
        {previous && (
          <button type="button" className="os-btn" onClick={() => onCompare(previous.id, detail.id)}>
            <GitCompare size={14} /> Changes since {previous.label}
          </button>
        )}
        {!confirming ? (
          <button type="button" className="os-btn" onClick={() => setConfirming(true)}>
            <RotateCcw size={14} /> Go back to {detail.label}
          </button>
        ) : null}
      </div>
      {confirming && (
        <div className="rv-confirm" role="alertdialog" aria-label={`Go back to ${detail.label}`}>
          <p>
            The working copy becomes {detail.label} again: bill lines, rates, measurements, project information, engine results and drawings. Changes
            not yet saved are kept first as their own revision.
          </p>
          <div className="rv-actions">
            <button
              type="button"
              className="os-btn os-btn--primary"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void onRestore().finally(() => setBusy(false))
              }}
            >
              {busy ? 'Going back…' : `Go back to ${detail.label}`}
            </button>
            <button type="button" className="os-btn" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <Totals summary={detail.summary} note />

      {detail.summary.boq.length > 0 && (
        <>
          <h3>BOQ by system</h3>
          <table className="rv-table">
            <tbody>
              {detail.summary.boq.map((row) => (
                <tr key={row.system}>
                  <td>{row.label}</td>
                  <td className="rv-num">{money(row.amount, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>Drawings</h3>
      {detail.summary.documents.length === 0 ? (
        <p className="pm-empty">No drawings in this revision.</p>
      ) : (
        <ul className="rv-files">
          {detail.summary.documents.map((doc) => {
            const kept = detail.fileIds.includes(doc.id)
            return (
              <li key={doc.id}>
                <FileText size={14} aria-hidden />
                <span className="rv-files__name">{doc.name}</span>
                {doc.pages != null && <span className="pm-muted">{doc.pages} p</span>}
                {kept ? (
                  <button
                    type="button"
                    className="os-btn rv-files__open"
                    onClick={() => {
                      setFileError(null)
                      void openRevisionDrawing(projectId, detail.id, doc.id).catch((e) => setFileError(e instanceof Error ? e.message : 'Could not open'))
                    }}
                  >
                    Open
                  </button>
                ) : (
                  <span className="pm-muted">file not kept</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {fileError && <p className="projects__error">{fileError}</p>}

      <h3>Engines</h3>
      <p className="rv-engines">
        {Object.entries(detail.summary.engines).map(([name, state]) => (
          <span key={name} className={clsx('rv-engine', state.approved ? 'is-approved' : state.ran ? 'is-ran' : 'is-off')}>
            {ENGINE_LABEL[name] ?? name}: {state.approved ? 'approved' : state.ran ? 'run' : 'not run'}
          </span>
        ))}
      </p>

      {detail.lines.length > 0 && (
        <details className="rv-lines">
          <summary>Bill lines ({detail.lines.length})</summary>
          <div className="rv-scroll">
            <table className="rv-table">
              <thead>
                <tr>
                  <th>Tag</th>
                  <th>Description</th>
                  <th className="rv-num">Qty</th>
                  <th className="rv-num">Rate</th>
                  <th className="rv-num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.slice(0, 400).map((line) => (
                  <tr key={line.id} className={clsx(!line.confirmed && 'is-unconfirmed')}>
                    <td>{line.tag || '—'}</td>
                    <td>{line.type || line.system}</td>
                    <td className="rv-num">
                      {show(line.quantity)} {line.unit}
                    </td>
                    <td className="rv-num">{show(line.unitPrice)}</td>
                    <td className="rv-num">{show(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detail.lines.length > 400 && <p className="pm-muted">Showing the first 400 lines.</p>}
        </details>
      )}
    </div>
  )
}

function DeltaRow({ label, delta, currency }: { label: string; delta: { from: number | null; to: number | null; change: number | null }; currency?: string }) {
  const fmt = (v: number | null) => (currency ? money(v, currency) : show(v))
  return (
    <tr>
      <td>{label}</td>
      <td className="rv-num">{fmt(delta.from)}</td>
      <td className="rv-num">{fmt(delta.to)}</td>
      <td className={clsx('rv-num', 'rv-delta', delta.change != null && delta.change > 0 && 'is-up', delta.change != null && delta.change < 0 && 'is-down')}>
        {signed(delta.change, currency)}
      </td>
    </tr>
  )
}

function CompareView({
  diff,
  loading,
  from,
  to,
  options,
  onChange,
  onClose,
}: {
  diff: RevisionDiff | null
  loading: boolean
  from: string
  to: string
  options: Array<{ id: string; label: string }>
  onChange: (from: string, to: string) => void
  onClose: () => void
}) {
  const cur = diff?.currency ?? 'AED'
  const nothing =
    diff &&
    !diff.boq.length &&
    !diff.lines.added.count &&
    !diff.lines.removed.count &&
    !diff.lines.changed.count &&
    !diff.rates.count &&
    !diff.documents.added.length &&
    !diff.documents.removed.length &&
    !diff.projectInfo.count &&
    !diff.engines.length
  return (
    <div className="rv-compare">
      <div className="rv-compare__head">
        <h2>
          <GitCompare size={16} aria-hidden /> Compare
        </h2>
        <button type="button" className="pm-icon" aria-label="Close comparison" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="rv-compare__pick">
        <label>
          <span>From</span>
          <select value={from} onChange={(e) => onChange(e.target.value, to)}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>To</span>
          <select value={to} onChange={(e) => onChange(from, e.target.value)}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading || !diff ? (
        <Skeleton rows={4} />
      ) : (
        <>
          <div className="rv-scroll">
            <table className="rv-table">
              <thead>
                <tr>
                  <th />
                  <th className="rv-num">From</th>
                  <th className="rv-num">To</th>
                  <th className="rv-num">Change</th>
                </tr>
              </thead>
              <tbody>
                <DeltaRow label="Selling price" delta={diff.totals.sell} currency={cur} />
                <DeltaRow label="Direct cost" delta={diff.totals.direct} currency={cur} />
                <DeltaRow label="Per sqft" delta={diff.totals.perSqft} />
                <DeltaRow label="GFA m²" delta={diff.totals.gfaM2} />
                <DeltaRow label="Bill lines" delta={diff.totals.lines} />
                <DeltaRow label="Measurements" delta={diff.totals.measurements} />
              </tbody>
            </table>
          </div>
          {!diff.figuresComparable && <p className="pm-muted rv-note">One side was never calculated, so money totals cannot be compared.</p>}
          {nothing && <p className="pm-empty">No differences in lines, rates, drawings, project information or engines.</p>}

          {diff.boq.length > 0 && (
            <>
              <h3>BOQ by system</h3>
              <div className="rv-scroll">
                <table className="rv-table">
                  <tbody>
                    {diff.boq.map((row) => (
                      <DeltaRow key={row.system} label={row.label} delta={row} currency={cur} />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {(diff.documents.added.length > 0 || diff.documents.removed.length > 0) && (
            <>
              <h3>Drawings</h3>
              <ul className="rv-changes">
                {diff.documents.added.map((doc) => (
                  <li key={`a${doc.id}`} className="is-added">
                    Added {doc.name}
                  </li>
                ))}
                {diff.documents.removed.map((doc) => (
                  <li key={`r${doc.id}`} className="is-removed">
                    Removed {doc.name}
                  </li>
                ))}
              </ul>
            </>
          )}

          {diff.lines.added.count + diff.lines.removed.count + diff.lines.changed.count > 0 && (
            <>
              <h3>Bill lines</h3>
              <ul className="rv-changes">
                {diff.lines.added.items.map((line) => (
                  <li key={`a${line.id}`} className="is-added">
                    <strong>{line.tag || line.system}</strong> {line.type} · {show(line.quantity)} {line.unit} × {show(line.unitPrice)} = {money(line.amount, cur)}
                  </li>
                ))}
                {diff.lines.removed.items.map((line) => (
                  <li key={`r${line.id}`} className="is-removed">
                    <strong>{line.tag || line.system}</strong> {line.type} · {money(line.amount, cur)}
                  </li>
                ))}
                {diff.lines.changed.items.map((line) => (
                  <li key={`c${line.id}`} className="is-changed">
                    <strong>{line.tag || line.system}</strong> {line.type} ·{' '}
                    {Object.entries(line.changes)
                      .map(([field, c]) => `${LINE_FIELD_LABEL[field] ?? field} ${show(c.from)} → ${show(c.to)}`)
                      .join(', ')}
                    {line.change ? ` (${signed(line.change, cur)})` : ''}
                  </li>
                ))}
              </ul>
              {[diff.lines.added, diff.lines.removed, diff.lines.changed].some((list) => list.count > list.items.length) && (
                <p className="pm-muted">Long lists are cut at 150 entries each.</p>
              )}
            </>
          )}

          {diff.rates.count > 0 && (
            <>
              <h3>Rates ({diff.rates.count})</h3>
              <ul className="rv-changes">
                {diff.rates.items.map((rate) => (
                  <li key={rate.id} className={rate.from == null ? 'is-added' : rate.to == null ? 'is-removed' : 'is-changed'}>
                    <strong>{rate.name}</strong> {rate.unit ? `per ${rate.unit}` : ''} · {show(rate.from)} → {show(rate.to)}
                    {rate.statusFrom && rate.status && rate.statusFrom !== rate.status ? ` (${rate.statusFrom} → ${rate.status})` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}

          {diff.projectInfo.count > 0 && (
            <>
              <h3>Project information</h3>
              <ul className="rv-changes">
                {diff.projectInfo.items.map((item) => (
                  <li key={item.field} className="is-changed">
                    <strong>{fieldName(item.field)}</strong>: {show(item.from)} → {show(item.to)}
                  </li>
                ))}
              </ul>
            </>
          )}

          {diff.engines.length > 0 && (
            <>
              <h3>Engines re-run or changed</h3>
              <ul className="rv-changes">
                {diff.engines.map((engine) => (
                  <li key={engine.engine} className="is-changed">
                    <strong>{ENGINE_LABEL[engine.engine] ?? engine.engine}</strong>
                    {!engine.before ? ' run for the first time' : !engine.after ? ' cleared' : engine.after.approvedAt && !engine.before.approvedAt ? ' approved' : ' changed'}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  )
}

export function RevisionsPage({ projectId }: { projectId: string }) {
  const [working, setWorking] = useState<WorkingStatus | null>(null)
  const [revisions, setRevisions] = useState<Revision[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<RevisionDetail | null>(null)
  const [compare, setCompare] = useState<{ from: string; to: string } | null>(null)
  const [diff, setDiff] = useState<RevisionDiff | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [form, setForm] = useState<{ open: boolean; title: string; reason: RevisionReason; notes: string; busy: boolean }>({
    open: false,
    title: '',
    reason: 'new_drawings',
    notes: '',
    busy: false,
  })
  const [fresh, setFresh] = useState<{ open: boolean; keepDocuments: boolean; busy: boolean }>({ open: false, keepDocuments: true, busy: false })
  const panelRef = useRef<HTMLElement>(null)

  const load = useCallback(async () => {
    try {
      const data = await listRevisions(projectId)
      setWorking(data.working)
      setRevisions(data.revisions)
      setError(null)
      setSelected((id) => (id && data.revisions.some((r) => r.id === id) ? id : (data.revisions[0]?.id ?? null)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load revisions')
      setRevisions((list) => list ?? [])
    }
  }, [projectId])

  useEffect(() => {
    void flushPersist().finally(() => void load())
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => {
    if (!selected) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetail(null)
    revisionDetail(projectId, selected)
      .then((d) => {
        if (!cancelled) setDetail(d)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not open the revision')
      })
    return () => {
      cancelled = true
    }
  }, [projectId, selected])

  useEffect(() => {
    if (!compare) {
      setDiff(null)
      return
    }
    let cancelled = false
    setDiffLoading(true)
    compareRevisions(projectId, compare.from, compare.to)
      .then((d) => {
        if (!cancelled) setDiff(d)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not compare')
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, compare])

  const focusPanel = () => {
    if (window.matchMedia('(max-width: 960px)').matches) window.setTimeout(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const openCompare = (from: string, to: string) => {
    setCompare({ from, to })
    focusPanel()
  }

  const previousOf = useMemo(() => {
    const list = revisions ?? []
    return (id: string): Revision | null => {
      const at = list.findIndex((r) => r.id === id)
      return at >= 0 && at + 1 < list.length ? list[at + 1] : null
    }
  }, [revisions])

  const compareOptions = useMemo(
    () => [{ id: 'working', label: 'Working copy' }, ...(revisions ?? []).map((r) => ({ id: r.id, label: `${r.label} · ${r.title}` }))],
    [revisions],
  )

  const save = async () => {
    setForm((f) => ({ ...f, busy: true }))
    try {
      await flushPersist()
      await publishEstimateNow(projectId).catch(() => undefined)
      const saved = await saveRevision(projectId, { title: form.title.trim(), reason: form.reason, notes: form.notes.trim() })
      setForm({ open: false, title: '', reason: 'new_drawings', notes: '', busy: false })
      setSelected(saved.id)
      setCompare(null)
      await load()
      void refreshRevisionStatus(projectId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the revision')
      setForm((f) => ({ ...f, busy: false }))
    }
  }

  const restore = async (id: string) => {
    try {
      await flushPersist()
      suspendWrites()
      await restoreRevision(projectId, id)
      window.location.reload()
    } catch (e) {
      resumeWrites()
      setError(e instanceof Error ? e.message : 'Could not go back to that revision')
    }
  }

  const startFresh = async () => {
    setFresh((f) => ({ ...f, busy: true }))
    try {
      await flushPersist()
      suspendWrites()
      await startFreshEstimate(projectId, fresh.keepDocuments)
      window.location.reload()
    } catch (e) {
      resumeWrites()
      setError(e instanceof Error ? e.message : 'Could not start a new estimate')
      setFresh((f) => ({ ...f, busy: false }))
    }
  }

  const state = !working
    ? null
    : !working.baseLabel
      ? revisions?.length
        ? 'New estimate, not saved as a revision yet.'
        : 'No revisions yet. Save R0 to keep this estimate on record before it changes.'
      : working.changed
        ? `Changed since ${working.baseLabel}. Save a revision to keep these changes on record.`
        : `Same as ${working.baseLabel}.`

  return (
    <div className="uq-page pm rv">
      <div className="pm-head">
        <div>
          <h1>Revisions</h1>
          <p>
            Every saved version of this estimate with its drawings, rates, engine results and totals. Save a revision when a round of changes is
            done, for example when the client sends revised drawings, so earlier figures and drawings stay on record. Issuing an offer saves one
            automatically.
          </p>
        </div>
        {working && (
          <span className={clsx('rv-status', working.changed ? 'is-changed' : 'is-clean')}>
            {working.baseLabel ? `${working.baseLabel}${working.changed ? ' · edited' : ''}` : 'Not saved'}
          </span>
        )}
      </div>
      {error && (
        <p className="projects__error rv-error">
          {error}
          <button type="button" className="pm-icon" aria-label="Dismiss" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </p>
      )}

      <section className="pm-panel rv-working" aria-labelledby="rv-working">
        <div className="rv-working__head">
          <div>
            <h2 id="rv-working">Working copy</h2>
            {state ? <p className="rv-state">{state}</p> : <Skeleton rows={1} />}
          </div>
          <div className="rv-actions">
            <button
              type="button"
              className="os-btn os-btn--primary"
              disabled={!working || form.open}
              onClick={() => setForm((f) => ({ ...f, open: true, reason: working?.documentsAdded.length ? 'new_drawings' : f.reason }))}
            >
              <Save size={14} /> Save revision
            </button>
            {working?.baseRevisionId && working.changed && (
              <button type="button" className="os-btn" onClick={() => openCompare(working.baseRevisionId!, 'working')}>
                <GitCompare size={14} /> What changed since {working.baseLabel}
              </button>
            )}
            <button type="button" className="os-btn" disabled={fresh.open} onClick={() => setFresh((f) => ({ ...f, open: true }))}>
              <History size={14} /> Start a new estimate
            </button>
          </div>
        </div>

        {working && (working.documentsAdded.length > 0 || working.documentsRemoved.length > 0) && (
          <ul className="rv-changes rv-changes--inline">
            {working.documentsAdded.map((doc) => (
              <li key={`a${doc.id}`} className="is-added">
                New drawing: {doc.name}
              </li>
            ))}
            {working.documentsRemoved.map((doc) => (
              <li key={`r${doc.id}`} className="is-removed">
                Removed: {doc.name}
              </li>
            ))}
          </ul>
        )}

        {form.open && (
          <form
            className="rv-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (form.title.trim().length >= 3) void save()
            }}
          >
            <div className="rv-form__row">
              <input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={`Title, e.g. "Architectural drawings rev C"`}
                aria-label="Revision title"
                maxLength={200}
                autoFocus
              />
              <select value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value as RevisionReason }))} aria-label="Reason">
                {SAVE_REASONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              rows={2}
              placeholder="What changed and why (optional), e.g. client email of 12 Dec, ground floor plan revised"
              aria-label="Notes"
            />
            <div className="rv-actions rv-actions--end">
              <button type="button" className="os-btn" onClick={() => setForm((f) => ({ ...f, open: false }))} disabled={form.busy}>
                Cancel
              </button>
              <button type="submit" className="os-btn os-btn--primary" disabled={form.busy || form.title.trim().length < 3}>
                {form.busy ? 'Saving…' : 'Save revision'}
              </button>
            </div>
          </form>
        )}

        {fresh.open && (
          <div className="rv-confirm" role="alertdialog" aria-label="Start a new estimate">
            <p>
              Starts a new estimate for this project. Project information, client inputs and rates stay. Bill lines, measurements and engine results
              start empty. The current estimate is kept as a revision first.
            </p>
            <label className="pm-check">
              <input type="checkbox" checked={fresh.keepDocuments} onChange={(e) => setFresh((f) => ({ ...f, keepDocuments: e.target.checked }))} />
              Keep the current drawings
            </label>
            <div className="rv-actions">
              <button type="button" className="os-btn os-btn--primary" disabled={fresh.busy} onClick={() => void startFresh()}>
                {fresh.busy ? 'Starting…' : 'Start a new estimate'}
              </button>
              <button type="button" className="os-btn" disabled={fresh.busy} onClick={() => setFresh((f) => ({ ...f, open: false }))}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {working ? <Totals summary={working.summary} note /> : <Skeleton rows={1} />}
      </section>

      <div className="rv-grid">
        <section className="pm-panel rv-list" aria-labelledby="rv-history">
          <h2 id="rv-history">History</h2>
          {revisions == null ? (
            <Skeleton rows={4} />
          ) : revisions.length === 0 ? (
            <p className="pm-empty">Nothing saved yet.</p>
          ) : (
            <ol className="rv-timeline">
              {revisions.map((revision) => (
                <li key={revision.id}>
                  <button
                    type="button"
                    className={clsx('rv-item', selected === revision.id && !compare && 'is-selected')}
                    onClick={() => {
                      setSelected(revision.id)
                      setCompare(null)
                      focusPanel()
                    }}
                  >
                    <span className="rv-tag">{revision.label}</span>
                    <span className="rv-item__body">
                      <span className="rv-item__title">{revision.title}</span>
                      <span className="rv-item__meta">
                        {revision.via === 'mcp' && <b className="pm-ai">AI</b>}
                        {revision.reasonLabel} · {revision.author} · {timeAgo(revision.createdAt)}
                      </span>
                      <span className="rv-item__meta">
                        {money(revision.summary.sell, revision.summary.currency)} · {revision.summary.lines} lines · {revision.summary.documents.length} drawings
                        {working?.baseRevisionId === revision.id && <span className="rv-reason rv-reason--base">current</span>}
                        {revision.offers.map((o) => (
                          <span key={o.id} className="rv-reason rv-reason--offer">
                            Offer {o.label}
                          </span>
                        ))}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="pm-panel rv-panel" ref={panelRef} aria-live="polite">
          {compare ? (
            <CompareView
              diff={diff}
              loading={diffLoading}
              from={compare.from}
              to={compare.to}
              options={compareOptions}
              onChange={(from, to) => setCompare({ from, to })}
              onClose={() => setCompare(null)}
            />
          ) : detail ? (
            <DetailView
              projectId={projectId}
              detail={detail}
              previous={previousOf(detail.id)}
              isBase={working?.baseRevisionId === detail.id}
              onCompare={openCompare}
              onRestore={() => restore(detail.id)}
            />
          ) : revisions != null && revisions.length === 0 ? (
            <p className="pm-empty">Saved revisions appear here. Open one to see its figures and drawings, compare it, or go back to it.</p>
          ) : (
            <Skeleton rows={5} />
          )}
        </section>
      </div>
    </div>
  )
}
