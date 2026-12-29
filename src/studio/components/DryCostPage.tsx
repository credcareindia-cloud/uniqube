import { useAppStore } from '../store'
import { fmtAed } from '../lib/estimate'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  blankLabour,
  blankMaterial,
  dryCostSources,
  DryCostConflict,
  dryCostPrint,
  lineAmount,
  loadDryCost,
  mergeDryCost,
  saveDryCost,
  sheetTotal,
  type DryCostSheet,
  type LabourRow,
  type MaterialRow,
} from '../lib/dryCost'
import { refreshMeasured } from '../lib/measured'
import { DEFAULT_LABOUR_DAY_RATE } from '../lib/labourNorms'
import { useAiDock, useAiTarget } from '../lib/aiDock'
import { AiArtifactBar } from './AiArtifactBar'

function parseNum(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function showNum(value: number | null) {
  return value == null ? '' : String(value)
}

function dayRate() {
  return useAppStore.getState().projectContext.commercials.labourDayRate ?? DEFAULT_LABOUR_DAY_RATE
}

export function DryCostPage({ projectId }: { projectId: string }) {
  const currency = useAppStore((s) => s.projectContext.commercials.currency || 'AED')
  const lines = useAppStore((s) => s.lines)
  const bill = useAppStore((s) => s.projectContext.measured?.bill)
  const scope = useAppStore((s) => s.projectContext.billScope)
  const commercials = useAppStore((s) => s.projectContext.commercials)
  const priceSheet = useAppStore((s) => s.priceSheet)
  const [sheet, setSheet] = useState<DryCostSheet | null>(null)
  const [tab, setTab] = useState<'material' | 'labour'>('material')
  const [notice, setNotice] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const readyRef = useRef(false)

  const revRef = useRef<string | null>(null)
  const printRef = useRef('')
  const saveChain = useRef<Promise<void>>(Promise.resolve())
  const sheetRef = useRef(sheet)
  sheetRef.current = sheet
  const changes = useAiDock((s) => s.changes)
  const target = useAiDock((s) => (s.target?.page === 'dry_cost' ? s.target : null))
  const seenChanges = useRef(changes)

  /** Saves only real edits. When an agent or a colleague saved first, their copy is loaded instead. */
  const save = useCallback((next: DryCostSheet) => {
    const run = saveChain.current.then(async () => {
      const print = dryCostPrint(next)
      if (print === printRef.current) return
      try {
        revRef.current = await saveDryCost(projectId, next, revRef.current)
        printRef.current = print
      } catch (error) {
        if (error instanceof DryCostConflict) {
          await reloadRef.current()
          return
        }
        setNotice(error instanceof Error ? error.message : 'Could not save the dry cost sheet.')
      }
    })
    saveChain.current = run.catch(() => undefined)
    return run
  }, [projectId])

  const reload = useCallback(async () => {
    const saved = await loadDryCost(projectId)
    revRef.current = saved?.rev ?? null
    printRef.current = dryCostPrint(saved)
    readyRef.current = true
    setDraft({})
    setSheet(mergeDryCost(saved, dryCostSources(), dayRate()))
  }, [projectId])
  const reloadRef = useRef(reload)
  reloadRef.current = reload

  useEffect(() => {
    let alive = true
    readyRef.current = false
    revRef.current = null
    printRef.current = ''
    setSheet(null)
    setNotice(null)
    setDraft({})
    refreshMeasured(projectId)
      .catch(() => null)
      .then(async () => {
        if (alive) await reloadRef.current()
      })
      .catch((error: unknown) => {
        if (!alive) return
        setNotice(error instanceof Error ? error.message : 'Could not open the dry cost sheet.')
      })
    return () => {
      alive = false
    }
  }, [projectId])

  useEffect(() => {
    if (!readyRef.current) return
    setSheet((current) => (current ? mergeDryCost(current, dryCostSources(), dayRate()) : current))
  }, [lines, bill, scope, priceSheet, commercials])

  useEffect(() => {
    if (seenChanges.current === changes) return
    seenChanges.current = changes
    if (!readyRef.current) return
    saveChain.current = saveChain.current.then(() => reloadRef.current()).catch(() => undefined)
  }, [changes])

  useEffect(() => {
    if (!sheet || !readyRef.current) return
    const timer = window.setTimeout(() => void save(sheet), 400)
    return () => window.clearTimeout(timer)
  }, [save, sheet])

  useEffect(() => {
    return () => {
      const latest = sheetRef.current
      if (latest && readyRef.current && dryCostPrint(latest) !== printRef.current) void saveDryCost(projectId, latest, revRef.current).catch(() => undefined)
    }
  }, [projectId])

  // Show the tab that holds the rows the agent just filled.
  const shownTarget = useRef(0)
  useEffect(() => {
    const id = target?.itemIds.at(-1)
    if (!id || !sheet || shownTarget.current === target!.seq) return
    if (![...sheet.labour, ...sheet.material].some((row) => row.id === id)) return
    shownTarget.current = target!.seq
    if (sheet.labour.some((row) => row.id === id)) setTab('labour')
    else setTab('material')
  }, [target, sheet])
  useAiTarget('dry_cost', Boolean(sheet))

  const materialTotal = sheet ? sheetTotal(sheet.material) : 0
  const labourTotal = sheet ? sheetTotal(sheet.labour) : 0

  function numberField(key: string, value: number | null, onCommit: (next: number | null) => void) {
    return (
      <input
        className="dry-cost__input dry-cost__input--num"
        inputMode="decimal"
        value={draft[key] ?? showNum(value)}
        onChange={(e) => {
          const text = e.target.value
          setDraft((current) => ({ ...current, [key]: text }))
          if (text.trim() === '' || /^-?\d*\.?\d*$/.test(text.trim())) onCommit(parseNum(text))
        }}
        onBlur={() =>
          setDraft((current) => {
            const next = { ...current }
            delete next[key]
            return next
          })
        }
      />
    )
  }

  function patchMaterial(id: string, patch: Partial<MaterialRow>) {
    setSheet((current) =>
      current ? { ...current, material: current.material.map((row) => (row.id === id ? { ...row, ...patch } : row)) } : current,
    )
  }

  function patchLabour(id: string, patch: Partial<LabourRow>) {
    setSheet((current) =>
      current ? { ...current, labour: current.labour.map((row) => (row.id === id ? { ...row, ...patch } : row)) } : current,
    )
  }

  function removeMaterial(row: MaterialRow) {
    setSheet((current) => {
      if (!current) return current
      return {
        ...current,
        material: current.material.filter((item) => item.id !== row.id),
        dismissedMaterial: row.sourceKey ? [...current.dismissedMaterial, row.sourceKey] : current.dismissedMaterial,
      }
    })
  }

  function removeLabour(row: LabourRow) {
    setSheet((current) => {
      if (!current) return current
      return {
        ...current,
        labour: current.labour.filter((item) => item.id !== row.id),
        dismissedLabour: row.sourceKey ? [...current.dismissedLabour, row.sourceKey] : current.dismissedLabour,
      }
    })
  }

  return (
    <div className="doc-page dry-cost">
      <AiArtifactBar page="dry_cost" />
      <header>
        <h1>Dry cost</h1>
        <p>
          What the work in this offer costs, before overhead and profit. Quantities and rates fill in by themselves. Type over any rate to change it here; clear it to go back to the BOQ rate.
          Dry cost is not the BOQ material total, the revision direct cost, or the selling price.
        </p>
      </header>
      <div className="dry-cost__totals">
        <span>Material {fmtAed(materialTotal, 2)} {currency}</span>
        <span>Labour {fmtAed(labourTotal, 2)} {currency}</span>
        <strong>Dry cost {fmtAed(materialTotal + labourTotal, 2)} {currency}</strong>
      </div>
      {notice && <p className="doc-page__note">{notice}</p>}
      <div className="dry-cost__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'material'} className={tab === 'material' ? 'is-on' : ''} onClick={() => setTab('material')}>
          Material costs
        </button>
        <button type="button" role="tab" aria-selected={tab === 'labour'} className={tab === 'labour' ? 'is-on' : ''} onClick={() => setTab('labour')}>
          Labour costs
        </button>
      </div>
      {!sheet ? (
        <div className="dry-cost__skeleton" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} />
          ))}
        </div>
      ) : tab === 'material' ? (
        <>
          <div className="dry-cost__scroll">
            <table className="summary__table dry-cost__table">
              <thead>
                <tr>
                  <th>SL</th>
                  <th>Item code</th>
                  <th>Description</th>
                  <th className="num">Qty</th>
                  <th>Unit</th>
                  <th className="num">Rate</th>
                  <th className="num">Amount</th>
                  <th>Source</th>
                  <th>Remarks</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sheet.material.length === 0 && (
                  <tr>
                    <td colSpan={10}>No material lines yet. They appear once a plan is measured, or add a row.</td>
                  </tr>
                )}
                {sheet.material.map((row, index) => {
                  const amount = lineAmount(row.qty, row.rate)
                  return (
                    <tr key={row.id} data-ai-id={row.id}>
                      <td className="num">{index + 1}</td>
                      <td><input className="dry-cost__input dry-cost__input--code" value={row.code} onChange={(e) => patchMaterial(row.id, { code: e.target.value })} /></td>
                      <td><textarea className="dry-cost__input dry-cost__input--desc" rows={2} value={row.description} onChange={(e) => patchMaterial(row.id, { description: e.target.value })} /></td>
                      <td>{numberField(`${row.id}:qty`, row.qty, (qty) => patchMaterial(row.id, { qty }))}</td>
                      <td><input className="dry-cost__input dry-cost__input--unit" value={row.unit} onChange={(e) => patchMaterial(row.id, { unit: e.target.value })} /></td>
                      <td>{numberField(`${row.id}:rate`, row.rate, (rate) => patchMaterial(row.id, { rate, rateTyped: rate != null }))}</td>
                      <td className="num">{amount == null ? '' : fmtAed(amount, 2)}</td>
                      <td>{row.source}{row.rateTyped ? ' · typed rate' : ' · follows Costing'}{row.rate == null ? ' · unpriced' : ''}</td>
                      <td><input className="dry-cost__input dry-cost__input--note" value={row.remarks} onChange={(e) => patchMaterial(row.id, { remarks: e.target.value })} /></td>
                      <td><button type="button" className="dry-cost__remove" onClick={() => removeMaterial(row)} aria-label={`Remove material row ${index + 1}`}>Remove</button></td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="is-total">
                  <td colSpan={6}>Material total</td>
                  <td className="num">{fmtAed(materialTotal, 2)}</td>
                  <td colSpan={3}>{currency}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <button type="button" className="os-btn" onClick={() => setSheet((current) => (current ? { ...current, material: [...current.material, blankMaterial()] } : current))}>
            Add material row
          </button>
        </>
      ) : (
        <>
          <div className="dry-cost__scroll">
            <table className="summary__table dry-cost__table">
              <thead>
                <tr>
                  <th>SL</th>
                  <th>Code</th>
                  <th>Trade</th>
                  <th>Description</th>
                  <th className="num">Gang</th>
                  <th className="num">Qty</th>
                  <th>Unit</th>
                  <th className="num">Rate</th>
                  <th className="num">Amount</th>
                  <th>Source</th>
                  <th>Remarks</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sheet.labour.length === 0 && (
                  <tr>
                    <td colSpan={12}>No labour lines yet. They follow the quantities, or add a row for a crew.</td>
                  </tr>
                )}
                {sheet.labour.map((row, index) => {
                  const amount = lineAmount(row.qty, row.rate)
                  return (
                    <tr key={row.id} data-ai-id={row.id}>
                      <td className="num">{index + 1}</td>
                      <td><input className="dry-cost__input dry-cost__input--code" value={row.code} onChange={(e) => patchLabour(row.id, { code: e.target.value })} /></td>
                      <td><input className="dry-cost__input dry-cost__input--trade" value={row.trade} onChange={(e) => patchLabour(row.id, { trade: e.target.value })} /></td>
                      <td><input className="dry-cost__input dry-cost__input--desc" value={row.description} onChange={(e) => patchLabour(row.id, { description: e.target.value })} /></td>
                      <td>{numberField(`${row.id}:gang`, row.gang, (gang) => patchLabour(row.id, { gang }))}</td>
                      <td>{numberField(`${row.id}:qty`, row.qty, (qty) => patchLabour(row.id, { qty, qtyTyped: true }))}</td>
                      <td><input className="dry-cost__input dry-cost__input--unit" value={row.unit} onChange={(e) => patchLabour(row.id, { unit: e.target.value })} /></td>
                      <td>{numberField(`${row.id}:rate`, row.rate, (rate) => patchLabour(row.id, { rate, rateTyped: true }))}</td>
                      <td className="num">{amount == null ? '' : fmtAed(amount, 2)}</td>
                      <td>{row.source}</td>
                      <td><input className="dry-cost__input dry-cost__input--note" value={row.remarks} onChange={(e) => patchLabour(row.id, { remarks: e.target.value })} /></td>
                      <td><button type="button" className="dry-cost__remove" onClick={() => removeLabour(row)} aria-label={`Remove labour row ${index + 1}`}>Remove</button></td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="is-total">
                  <td colSpan={8}>Labour total</td>
                  <td className="num">{fmtAed(labourTotal, 2)}</td>
                  <td colSpan={3}>{currency}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="doc-page__note">Gang is the crew size. Quantity is the days that crew needs, and rate is what the crew costs per day. Lines whose rate already includes fitting have no labour row.</p>
          <button type="button" className="os-btn" onClick={() => setSheet((current) => (current ? { ...current, labour: [...current.labour, blankLabour()] } : current))}>
            Add labour row
          </button>
        </>
      )}
    </div>
  )
}
