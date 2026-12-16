import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import clsx from 'clsx'
import { useAppStore } from '../store'
import { buildEstimate } from '../lib/estimate'
import { loadEngineState, type EngineState } from '../lib/foundation/run'
import { refreshMeasured } from '../lib/measured'
import { evaluateOfferGate, loadStageApprovals } from '../lib/offerGate'
import { loadSuperState } from '../lib/superstructure/run'
import { buildShareQuotation, scheduleOfRates, downloadText, quotationInnerHtml, quotationWordHtml, quotationWorkbookXml, withDraft } from '../lib/quotation'
import { deleteOffer, listOffers, timeAgo, updateOffer, type OfferDraft } from '../lib/workspaceRecords'
import { flushPersist } from '../lib/projectLibrary'
import { publishEstimateNow } from '../lib/estimateSnapshot'
import { refreshRevisionStatus } from '../lib/revisions'

function money(value: number) {
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
}

/** Drafts written by the team or by AI agents. Only a person issues an offer, from here. */
function OfferDrafts({
  projectId,
  ready,
  total,
  currency,
  selected,
  onSelect,
}: {
  projectId: string
  ready: boolean
  total: number
  currency: string
  selected: OfferDraft | null
  onSelect: (draft: OfferDraft | null) => void
}) {
  const [drafts, setDrafts] = useState<OfferDraft[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    listOffers(projectId)
      .then((list) => setDrafts(list.filter((d) => d.status !== 'superseded')))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load offer drafts'))
  }, [projectId])
  useEffect(() => load(), [load])
  const act = (id: string, run: () => Promise<unknown>) => {
    setBusy(id)
    setError(null)
    run()
      .then(load)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not update the offer'))
      .finally(() => setBusy(null))
  }
  if (drafts == null) return <div className="uq-drafts pm-skeleton" aria-hidden><span /></div>
  if (!drafts.length) return null
  return (
    <section className="uq-drafts" aria-label="Offer drafts">
      <h2>Offer drafts</h2>
      {error && <p className="projects__error">{error}</p>}
      <ul>
        {drafts.map((draft) => {
          const drafted = draft.totals?.sellRounded ?? null
          const moved = drafted != null && total > 0 && Math.abs(drafted - total) >= 1
          const on = selected?.id === draft.id
          return (
            <li key={draft.id} className={clsx('uq-draft', on && 'is-on')}>
              <div className="uq-draft__main">
                <strong>
                  {draft.label}
                  {draft.content.subject ? ` · ${draft.content.subject}` : ''}
                </strong>
                <span className="uq-draft__meta">
                  {draft.via === 'mcp' && <b className="pm-ai">AI</b>}
                  {draft.status === 'issued'
                    ? `Issued by ${draft.issuedBy} · ${draft.issuedAt ? timeAgo(draft.issuedAt) : ''}${draft.revisionLabel ? ` · saved as ${draft.revisionLabel}` : ''}`
                    : `${draft.author} · ${timeAgo(draft.updatedAt)}`}
                </span>
                {moved && (
                  <span className="uq-draft__warn">
                    Drafted at {currency} {money(drafted!)}; the estimate is now {currency} {money(total)}.
                  </span>
                )}
                {draft.content.notes && <span className="uq-draft__meta">Note: {draft.content.notes}</span>}
              </div>
              <div className="uq-draft__actions">
                {draft.status === 'draft' && (
                  <>
                    <button type="button" className="os-btn" onClick={() => onSelect(on ? null : draft)}>
                      {on ? 'Use standard text' : 'Use this draft'}
                    </button>
                    {moved && (
                      <button type="button" className="os-btn" disabled={busy === draft.id} onClick={() => act(draft.id, () => updateOffer(projectId, draft.id, { refreshTotals: true }))}>
                        Update price
                      </button>
                    )}
                    <button
                      type="button"
                      className="os-btn os-btn--primary"
                      disabled={!ready || !on || busy === draft.id}
                      title={!ready ? 'Clear the checks first' : !on ? 'Preview this draft first' : 'Mark this offer as sent to the client'}
                      onClick={() =>
                        act(draft.id, async () => {
                          await flushPersist()
                          await publishEstimateNow(projectId).catch(() => undefined)
                          await updateOffer(projectId, draft.id, { refreshTotals: true, status: 'issued' })
                          void refreshRevisionStatus(projectId)
                          for (const other of drafts.filter((d) => d.status === 'issued' && d.id !== draft.id)) {
                            await updateOffer(projectId, other.id, { status: 'superseded' })
                          }
                        })
                      }
                    >
                      Issue
                    </button>
                    <button
                      type="button"
                      className="os-btn"
                      disabled={busy === draft.id}
                      onClick={() => {
                        if (!window.confirm(`Delete ${draft.label}?`)) return
                        if (on) onSelect(null)
                        act(draft.id, () => deleteOffer(projectId, draft.id))
                      }}
                    >
                      Delete
                    </button>
                  </>
                )}
                {draft.status === 'issued' && (
                  <button type="button" className="os-btn" onClick={() => onSelect(on ? null : draft)}>
                    {on ? 'Hide' : 'View'}
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function QuotationPage({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const lines = useAppStore((s) => s.lines)
  const measurements = useAppStore((s) => s.measurements)
  const pageScales = useAppStore((s) => s.pageScales)
  const projectContext = useAppStore((s) => s.projectContext)
  const priceSheet = useAppStore((s) => s.priceSheet)
  const projectName = useAppStore((s) => s.projectSetup.projectName)
  const [engine, setEngine] = useState<EngineState | null>(null)
  const [stages, setStages] = useState<Awaited<ReturnType<typeof loadStageApprovals>> | null>(null)
  const [approvedAt, setApprovedAt] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [draft, setDraft] = useState<OfferDraft | null>(null)
  useEffect(() => {
    let alive = true
    setReady(false)
    Promise.all([
      loadEngineState(projectId).catch(() => null),
      loadStageApprovals(projectId),
      refreshMeasured(projectId).catch(() => null),
      loadEngineState(projectId)
        .then((foundation) => loadSuperState(projectId, foundation.inputs.storeyCount))
        .then((state) => state.overrides.approvedAt)
        .catch(() => null),
    ]).then(([loaded, approvals, , superApprovedAt]) => {
      if (!alive) return
      setEngine(loaded)
      setStages(approvals)
      setApprovedAt(superApprovedAt ?? null)
      setReady(true)
    })
    return () => {
      alive = false
    }
  }, [projectId])
  const estimate = useMemo(
    () => buildEstimate({ lines, measurements, pageScales, projectContext, priceSheet }),
    [lines, measurements, pageScales, projectContext, priceSheet],
  )
  const gate = useMemo(
    () => (stages ? evaluateOfferGate({ estimate, lines, priceSheet, context: projectContext, ...stages }) : null),
    [estimate, lines, priceSheet, projectContext, stages],
  )
  const quote = useMemo(() => {
    if (!gate?.ready) return null
    const built = buildShareQuotation({
      projectName,
      client: projectContext.client,
      location: projectContext.location,
      buildingType: projectContext.buildingType,
      currency: projectContext.commercials.currency || 'AED',
      approvedAt,
      approver: stages?.structure.approvedBy ?? null,
      priced: estimate.boq,
      foundation: engine?.result ?? null,
      context: projectContext,
      schedule: scheduleOfRates(estimate, lines),
    })
    return withDraft(built, draft?.content ?? null)
  }, [gate, engine, estimate, lines, projectContext, projectName, stages, approvedAt, draft])
  const drafts = (
    <OfferDrafts
      projectId={projectId}
      ready={Boolean(gate?.ready)}
      total={estimate.sellRounded}
      currency={projectContext.commercials.currency || 'AED'}
      selected={draft}
      onSelect={setDraft}
    />
  )
  if (!ready) return <p className="uq-wait">Opening the quotation…</p>
  if (!quote) {
    return (
      <div className="uq-page">
        <div className="uq-page__bar">
          <span>Offer</span>
          <button type="button" className="os-btn" onClick={onBack}>
            Back to BOQ
          </button>
        </div>
        {drafts}
        <div className="uq-gate">
          <p className="uq-wait">The offer opens when every check below is cleared.</p>
          <ul className="uq-gate__list uq-gate__list--stop">
            {(gate?.blockers ?? ['Could not read the engine approvals.']).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          {gate && gate.warnings.length > 0 && (
            <ul className="uq-gate__list uq-gate__list--warn">
              {gate.warnings.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    )
  }
  const html = quotationInnerHtml(quote)
  return (
    <div className="uq-page">
      <div className="uq-page__bar">
        <span>Offer · ready to share</span>
        <button type="button" className="os-btn" onClick={onBack}>
          Back to BOQ
        </button>
        <button type="button" className="os-btn" onClick={() => window.print()}>
          <Printer size={14} /> PDF
        </button>
        <button
          type="button"
          className="os-btn"
          onClick={() => downloadText(`UNIQUBE_QUOTATION-${quote.fileSlug}.xls`, quotationWorkbookXml(quote), 'application/vnd.ms-excel')}
        >
          <Download size={14} /> Excel
        </button>
        <button
          type="button"
          className="os-btn os-btn--primary"
          onClick={() => void quotationWordHtml(quote).then((html) => downloadText(`UNIQUBE_QUOTATION-${quote.fileSlug}.doc`, html, 'application/msword'))}
        >
          <Download size={14} /> Word
        </button>
      </div>
      <div className="uq-gate__list--print-hide">{drafts}</div>
      {gate && gate.warnings.length > 0 && (
        <ul className="uq-gate__list uq-gate__list--warn uq-gate__list--print-hide">
          {gate.warnings.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      <article className="uq-letter" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
