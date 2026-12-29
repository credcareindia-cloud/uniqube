import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, Printer } from 'lucide-react'
import clsx from 'clsx'
import { useAppStore } from '../store'
import { buildEstimate } from '../lib/estimate'
import { loadEngineState, type EngineState } from '../lib/foundation/run'
import { refreshMeasured } from '../lib/measured'
import { evaluateOfferGate, loadStages } from '../lib/offerGate'
import { documentsReadyForOffer } from '../lib/documentReadiness'
import { openSettings, settingsFieldFor } from '../lib/settingsDialog'
import { buildShareQuotation, scheduleOfRates, downloadText, quotationInnerHtml, quotationWordHtml, quotationWorkbookXml, withDraft } from '../lib/quotation'
import { deleteOffer, listOffers, timeAgo, updateOffer, type OfferDraft } from '../lib/workspaceRecords'
import { flushPersist } from '../lib/projectLibrary'
import { publishEstimateNow } from '../lib/estimateSnapshot'
import { refreshRevisionStatus } from '../lib/revisions'
import { useAiDock, useAiTarget } from '../lib/aiDock'
import { AiArtifactBar } from './AiArtifactBar'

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
  showId,
}: {
  projectId: string
  ready: boolean
  total: number
  currency: string
  selected: OfferDraft | null
  onSelect: (draft: OfferDraft | null) => void
  /** A draft the agent just wrote: it is opened as soon as the list has it. */
  showId: string | null
}) {
  const [drafts, setDrafts] = useState<OfferDraft[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    listOffers(projectId)
      .then((list) => setDrafts(list.filter((d) => d.status !== 'superseded')))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load offer drafts'))
  }, [projectId])
  const changes = useAiDock((s) => s.changes)
  useEffect(() => load(), [load, changes])
  const shown = useRef<OfferDraft | null>(null)
  useEffect(() => {
    const fresh = drafts?.find((d) => d.id === (showId ?? selected?.id))
    if (!fresh || fresh === shown.current) return
    shown.current = fresh
    if (fresh !== selected) onSelect(fresh)
  }, [drafts, showId, selected, onSelect])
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
            <li key={draft.id} className={clsx('uq-draft', on && 'is-on')} data-ai-id={draft.id}>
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
                      title={!ready ? 'Fix the points listed first' : !on ? 'Preview this draft first' : 'Mark this offer as sent to the client'}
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
  const navigate = useNavigate()
  const lines = useAppStore((s) => s.lines)
  const measurements = useAppStore((s) => s.measurements)
  const pageScales = useAppStore((s) => s.pageScales)
  const projectContext = useAppStore((s) => s.projectContext)
  const priceSheet = useAppStore((s) => s.priceSheet)
  const documents = useAppStore((s) => s.documents)
  const projectName = useAppStore((s) => s.projectSetup.projectName)
  const [engine, setEngine] = useState<EngineState | null>(null)
  const [stages, setStages] = useState<Awaited<ReturnType<typeof loadStages>> | null>(null)
  const [ready, setReady] = useState(false)
  const [draft, setDraft] = useState<OfferDraft | null>(null)
  useEffect(() => {
    let alive = true
    setReady(false)
    Promise.all([
      loadEngineState(projectId).catch(() => null),
      loadStages(projectId).catch(() => null),
      refreshMeasured(projectId).catch(() => null),
    ]).then(([loaded, found]) => {
      if (!alive) return
      setEngine(loaded)
      setStages(found)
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
    () => (stages ? evaluateOfferGate({ estimate, lines, priceSheet, context: projectContext, documentsReady: documentsReadyForOffer(documents), ...stages }) : null),
    [estimate, lines, priceSheet, projectContext, stages, documents],
  )
  const writing = useAiDock((s) => s.offerPreview)
  const showId = useAiDock((s) => (s.target?.page === 'offer' ? s.target.itemIds.at(-1) ?? null : null))
  const open = Boolean(gate?.ready)
  useAiTarget('offer', ready)
  // A draft can be read before the open points are fixed, but not exported or issued.
  const quote = useMemo(() => {
    if (!open && !draft && !writing) return null
    const built = buildShareQuotation({
      projectName,
      client: projectContext.client,
      location: projectContext.location,
      buildingType: projectContext.buildingType,
      currency: projectContext.commercials.currency || 'AED',
      issuedAt: draft?.issuedAt ?? null,
      priced: estimate.boq,
      foundation: engine?.result ?? null,
      context: projectContext,
      lines,
      bill: estimate.bill,
      schedule: scheduleOfRates(estimate, lines),
    })
    return withDraft(built, writing ? { ...draft?.content, ...writing } : draft?.content ?? null)
  }, [open, engine, estimate, lines, projectContext, projectName, draft, writing])
  const drafts = (
    <OfferDrafts
      projectId={projectId}
      ready={Boolean(gate?.ready)}
      total={estimate.sellRounded}
      currency={projectContext.commercials.currency || 'AED'}
      selected={draft}
      onSelect={setDraft}
      showId={showId}
    />
  )
  if (!ready) return <p className="uq-wait">Opening the quotation…</p>
  const preview = quote ? <article className="uq-letter" data-ai-id="offer-letter" dangerouslySetInnerHTML={{ __html: quotationInnerHtml(quote) }} /> : null
  if (!open || !quote) {
    const checks = (
      <>
        <ul className="uq-gate__list uq-gate__list--stop">
          {(gate?.blockers ?? ['Could not read the saved results. Reload the page.']).map((text) => (
            <li key={text}>
              {text}{' '}
              <button type="button" className="link-btn" onClick={() => {
                const field = settingsFieldFor(text)
                const estimateId = projectId.replace(/^p/, '')
                if (field || /commercial|settings|client|review/i.test(text)) openSettings(field)
                else if (/drawing|document/i.test(text)) navigate(`/projects/${estimateId}/estimate/documents`)
                else if (/opening|qto|unnamed|Architecture/i.test(text)) navigate(`/projects/${estimateId}/estimate/architecture`)
                else if (/Sub structure|scale/i.test(text)) navigate(`/projects/${estimateId}/estimate/foundation`)
                else if (/Super structure/i.test(text)) navigate(`/projects/${estimateId}/estimate/structure`)
                else if (/\bMEP\b/.test(text)) navigate(`/projects/${estimateId}/estimate/mep`)
                else if (/Packages|Pricing Library|Steel, site and logistics/i.test(text)) navigate(`/projects/${estimateId}/estimate/packages`)
                else if (/rate|BOQ|bill line|quantity/i.test(text)) navigate(`/projects/${estimateId}/estimate/boq`)
                else onBack()
              }}>
                Open the related step
              </button>
            </li>
          ))}
        </ul>
        {gate && gate.warnings.length > 0 && (
          <ul className="uq-gate__list uq-gate__list--warn">
            {gate.warnings.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
      </>
    )
    return (
      <div className="uq-page">
        <div className="uq-page__bar">
          <span>{draft?.status === 'issued' ? 'Offer · issued' : preview ? 'Offer · draft, not ready to send' : estimate.sellTotal > 0 ? 'Offer · priced, not ready to send' : 'Offer · draft'}</span>
          <button type="button" className="os-btn" onClick={onBack}>
            Back to BOQ
          </button>
        </div>
        <AiArtifactBar page="offer" />
        {drafts}
        {preview ? (
          <>
            <details className="uq-gate uq-gate--fold">
              <summary>{gate ? `${gate.blockers.length} point${gate.blockers.length === 1 ? '' : 's'} to fix before this can be sent` : 'The saved results could not be read'}</summary>
              {checks}
            </details>
            <div className="uq-letter-draft">{preview}</div>
          </>
        ) : (
          <div className="uq-gate">
            <p className="uq-wait">The offer opens when these are fixed.</p>
            {checks}
          </div>
        )}
      </div>
    )
  }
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
      <AiArtifactBar page="offer" />
      <div className="uq-gate__list--print-hide">{drafts}</div>
      {gate && gate.warnings.length > 0 && (
        <ul className="uq-gate__list uq-gate__list--warn uq-gate__list--print-hide">
          {gate.warnings.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {preview}
    </div>
  )
}
