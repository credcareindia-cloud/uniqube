import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../store'
import { openSettings } from '../lib/settingsDialog'
import { loadEngineState, saveEngineState } from '../lib/foundation/run'
import {
  acceptAssumedInputs,
  applyFloorScope,
  applyGfaChoice,
  essentialInputs,
  provenanceRows,
  sourceStoreys,
} from '../lib/estimatorPrefill'
import { runEstimatorPrefill } from '../lib/runEstimatorPrefill'

export function EstimatorInputsCard({ variant = 'page' }: { variant?: 'page' | 'settings' }) {
  const projectId = useAppStore((s) => s.projectId)
  const ctx = useAppStore((s) => s.projectContext)
  const documents = useAppStore((s) => s.documents)
  const setProjectContext = useAppStore((s) => s.setProjectContext)
  const [client, setClient] = useState(ctx.client)
  const [scale, setScale] = useState<{ unsure: boolean; label: string | null; confirmed: boolean }>({ unsure: false, label: null, confirmed: false })
  const [busy, setBusy] = useState(false)
  const documentsReady = documents.length > 0 && documents.every((doc) => doc.status === 'ready' || doc.status === 'error') && documents.some((doc) => doc.status === 'ready')
  const readingDrawings = documents.some((doc) => doc.status === 'reading') || (documentsReady && !ctx.drawingFacts)

  useEffect(() => {
    setClient(ctx.client)
  }, [ctx.client])

  useEffect(() => {
    if (!projectId) return
    void runEstimatorPrefill(projectId)
  }, [projectId, documentsReady])

  useEffect(() => {
    if (!projectId) return
    let alive = true
    void loadEngineState(projectId).then((engine) => {
      if (!alive) return
      const label = engine.result?.scale.label ?? null
      const stated = ctx.drawingFacts?.statedScale ?? null
      const measuredNumber = label?.match(/1\s*:\s*(\d+)/)?.[1]
      const statedNumber = stated?.match(/1\s*:\s*(\d+)/)?.[1]
      const mismatch = Boolean(statedNumber && measuredNumber && statedNumber !== measuredNumber)
      const unsure = Boolean(
        engine.result &&
          !engine.overrides.scaleConfirmed &&
          (engine.result.flags.some((flag) => flag.code === 'F-SCALE') || (engine.result.scale?.confidence ?? 1) < 0.6 || mismatch),
      )
      setScale({ unsure, label: mismatch && stated ? `${label} measured, drawing states ${stated}` : label, confirmed: Boolean(engine.overrides.scaleConfirmed) })
    }).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId, ctx.measured?.ranAt, ctx.drawingFacts?.statedScale])

  const filled = useMemo(() => provenanceRows(ctx), [ctx])
  const needed = useMemo(
    () => essentialInputs(ctx, { scaleUnsure: scale.unsure, scaleLabel: scale.label, documentsReady: documents.length ? documentsReady : undefined }),
    [ctx, scale, documents.length, documentsReady],
  )

  const saveClient = () => {
    const value = client.trim()
    if (!value) return
    setProjectContext({
      client: value,
      inputSources: { ...(ctx.inputSources ?? {}), client: { kind: 'typed', label: 'Entered on the estimate start page' } },
    })
  }

  const confirmScale = async () => {
    if (!projectId) return
    setBusy(true)
    try {
      const engine = await loadEngineState(projectId)
      await saveEngineState(projectId, { ...engine, overrides: { ...engine.overrides, scaleConfirmed: true } })
      setScale((current) => ({ ...current, unsure: false }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={variant === 'settings' ? 'est-need est-need--settings' : 'est-need'} aria-labelledby="est-need-title">
      <header className="est-need__head">
        <div>
          <h2 id="est-need-title">Estimate inputs</h2>
          <p>Reliable project and drawing values are filled in first. Only missing or uncertain items stay on this step.</p>
        </div>
        <button type="button" className="os-btn" onClick={() => openSettings('advanced')}>
          Advanced settings
        </button>
      </header>

      {readingDrawings ? <p className="est-need__empty">Reading drawing titles, stated areas and schedules…</p> : null}

      {filled.length ? (
        <div className="est-need__filled">
          <h3>Filled from project records or drawings</h3>
          <dl>
            {filled.map((row) => (
              <div key={row.key}>
                <dt>{row.label}</dt>
                <dd>
                  <b>{row.value}</b>
                  <small>{row.source}</small>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <p className="est-need__empty">No reliable project or drawing values are available to prefill yet.</p>
      )}

      {needed.length ? (
        <div className="est-need__needed">
          <h3>Needs your input</h3>
          <ul>
            {needed.map((item) => (
              <li key={item.id}>
                <div>
                  <b>{item.title}</b>
                  <p>{item.detail}</p>
                </div>
                {item.action === 'client' ? (
                  <label className="est-need__client">
                    Client name
                    <span>
                      <input value={client} onChange={(event) => setClient(event.target.value)} placeholder="Client or company" />
                      <button type="button" className="os-btn os-btn--primary" onClick={saveClient} disabled={!client.trim()}>
                        Save client
                      </button>
                    </span>
                  </label>
                ) : null}
                {item.action === 'scale' ? (
                  <button type="button" className="os-btn os-btn--primary" onClick={() => void confirmScale()} disabled={busy}>
                    Yes, the scale is right
                  </button>
                ) : null}
                {item.action === 'floors' ? (
                  <div className="est-need__choices">
                    <button type="button" className="os-btn os-btn--primary" onClick={() => setProjectContext(applyFloorScope(ctx, 'source'))}>
                      Use {sourceStoreys(ctx)} floors from the drawings
                    </button>
                    <button type="button" className="os-btn" onClick={() => setProjectContext(applyFloorScope(ctx, 'limited'))}>
                      Keep this as limited scope
                    </button>
                  </div>
                ) : null}
                {item.action === 'gfa' ? (
                  <div className="est-need__choices">
                    {(ctx.drawingFacts?.statedGfaCandidates?.length ? ctx.drawingFacts.statedGfaCandidates : ctx.drawingFacts?.statedGfaM2 ? [{ m2: ctx.drawingFacts.statedGfaM2, text: ctx.drawingFacts.statedGfaText ?? '', sheet: ctx.drawingFacts.statedGfaSheet ?? '' }] : []).map((candidate) => (
                      <button key={`${candidate.sheet}-${candidate.m2}`} type="button" className="os-btn" onClick={() => setProjectContext(applyGfaChoice(ctx, 'stated', candidate.m2))}>
                        Use stated {candidate.m2} m²
                      </button>
                    ))}
                    <button type="button" className="os-btn" onClick={() => setProjectContext(applyGfaChoice(ctx, 'measured'))}>
                      Keep measured footprint
                    </button>
                  </div>
                ) : null}
                {item.action === 'assumed' ? (
                  <div className="est-need__choices">
                    <button type="button" className="os-btn" onClick={() => setProjectContext(acceptAssumedInputs(ctx))}>
                      Accept usual values for this estimate
                    </button>
                    <button type="button" className="os-btn" onClick={() => openSettings('doorHeight')}>
                      Edit in Advanced
                    </button>
                  </div>
                ) : null}
                {item.action === 'commercials' ? (
                  <button type="button" className="os-btn" onClick={() => openSettings('margin')}>
                    Review commercials
                  </button>
                ) : null}
                {item.action === 'rates' ? (
                  <button type="button" className="os-btn" onClick={() => window.location.assign(`/projects/${projectId?.replace(/^p/, '')}/estimate/boq`)}>
                    Review rates on the BOQ
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="est-need__empty">No essential inputs are waiting. Remaining controls stay in Advanced settings.</p>
      )}
    </section>
  )
}
