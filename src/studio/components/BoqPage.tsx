import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, Download, FileSpreadsheet } from 'lucide-react'
import clsx from 'clsx'
import { useAppStore } from '../store'
import { useAiTarget } from '../lib/aiDock'
import { ASSUMED, useAutoRun } from '../lib/autoRun'
import { buildingCostLabel, gfaMismatch, scopeNeedsReconcile, sourceStoreys } from '../lib/estimatorPrefill'
import { BILL_SECTIONS, billScopeOf, billTotal, billTotals, type PricedBillLine } from '../lib/engineBill'
import { buildEstimate } from '../lib/estimate'
import { costBridge } from '../lib/costBridge'
import { documentsReadyForOffer } from '../lib/documentReadiness'
import { evaluateOfferGate, loadStages, type OfferGate } from '../lib/offerGate'
import { money } from '../lib/money'
import { openSettings } from '../lib/settingsDialog'
import type { BillScope } from '../types'
import { AddedLines, NumberCell } from './AddedLines'
import { AiArtifactBar } from './AiArtifactBar'

const SCOPES: Array<{ key: keyof BillScope; scope: PricedBillLine['scope']; label: string }> = [
  { key: 'sub', scope: 'sub', label: 'Foundations' },
  { key: 'finishes', scope: 'finish', label: 'Finishes' },
  { key: 'mep', scope: 'mep', label: 'MEP' },
]

const LEFT_OUT = { takeoff: 'Counted under added lines', scope: 'Not in this offer' }

const qty = (line: PricedBillLine) => line.qty.toLocaleString('en-AE', { maximumFractionDigits: line.unit === 'nr' || line.qty >= 100 ? 0 : 2 })
/** A market figure nobody at UNIQUBE has checked yet. */
const isMarket = (line: PricedBillLine, verified: Set<string>) => Boolean(line.rowId?.startsWith('bill__') && !verified.has(line.rowId))

function downloadCsv(lines: PricedBillLine[], projectName: string) {
  const cell = (value: unknown) => {
    const text = String(value ?? '')
    // A leading = + - @ would run as a formula in Excel.
    return `"${(typeof value === 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
  }
  const rows = lines.map((line) => [line.section, line.group, line.code, line.description, line.unit, line.net, line.waste, line.qty, line.rate ?? '', Math.round(line.amount * 100) / 100, line.leftOut ? LEFT_OUT[line.leftOut] : 'Yes', line.note])
  const head = ['Section', 'Group', 'Code', 'Description', 'Unit', 'Net quantity', 'Waste %', 'Quantity', 'Rate AED', 'Amount AED', 'In this offer', 'How it was measured']
  const url = URL.createObjectURL(new Blob([`\uFEFF${[head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${(projectName || 'project').replace(/[^\w-]+/g, '-')}-boq.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function BoqPage() {
  const projectName = useAppStore((s) => s.projectSetup.projectName)
  const lines = useAppStore((s) => s.lines)
  const measurements = useAppStore((s) => s.measurements)
  const pageScales = useAppStore((s) => s.pageScales)
  const projectContext = useAppStore((s) => s.projectContext)
  const priceSheet = useAppStore((s) => s.priceSheet)
  const setProjectContext = useAppStore((s) => s.setProjectContext)
  const documents = useAppStore((s) => s.documents)
  const projectId = useAppStore((s) => s.projectId)
  const hasPdf = documents.length > 0
  const running = useAutoRun((s) => s.status === 'running')
  const failed = useAutoRun((s) => s.status === 'failed')
  const [gate, setGate] = useState<OfferGate | null>(null)
  useAiTarget('boq', true)

  const estimate = useMemo(() => buildEstimate({ lines, measurements, pageScales, projectContext, priceSheet }), [lines, measurements, pageScales, projectContext, priceSheet])
  useEffect(() => {
    if (!projectId) return
    let alive = true
    void loadStages(projectId)
      .then((stages) => {
        if (!alive) return
        setGate(evaluateOfferGate({
          estimate,
          lines,
          priceSheet,
          context: projectContext,
          documentsReady: documentsReadyForOffer(documents),
          ...stages,
        }))
      })
      .catch(() => {
        if (alive) setGate(null)
      })
    return () => {
      alive = false
    }
  }, [projectId, estimate, lines, priceSheet, projectContext, documents])
  const verified = useMemo(() => new Set(priceSheet.filter((row) => row.status === 'verified').map((row) => row.id)), [priceSheet])
  const { bill } = estimate
  const totals = billTotals(bill)
  const scope = billScopeOf(projectContext)
  const added = lines.reduce((sum, line) => sum + (line.quantity > 0 && line.unitPrice > 0 ? line.quantity * line.unitPrice : 0), 0)
  const market = new Set(bill.filter((line) => isMarket(line, verified)).map((line) => line.rowId)).size
  const assumed = ASSUMED.filter((item) => projectContext.measured?.assumed?.includes(item.key) && projectContext.jobInputs?.[item.key] === item.value)
  const bridge = costBridge(estimate)
  const { client, location, buildingType, measured } = projectContext

  return (
    <div className="boq-doc">
      <AiArtifactBar page="boq" />
      <header className="boq-doc__cover">
        <div className="boq-doc__brand">
          <span className="boq-doc__mark">
            <FileSpreadsheet size={18} />
          </span>
          <div>
            <h1>Bill of quantities</h1>
            <p className="boq-doc__lede">{[projectName.trim(), buildingType.trim(), location.trim(), client.trim()].filter(Boolean).join(', ')}</p>
          </div>
          {bill.length ? (
            <button type="button" className="os-btn bill__download" onClick={() => downloadCsv(bill, projectName)}>
              <Download size={14} /> Excel (CSV)
            </button>
          ) : null}
        </div>
        {bill.length ? (
          <>
            <dl className="bill__totals">
              <div>
                <dt>{buildingCostLabel(projectContext)}</dt>
                <dd>{money(totals.whole + added)}</dd>
              </div>
              <div>
                <dt>In this offer, cost</dt>
                <dd>{money(totals.offer + added)}</dd>
              </div>
              <div className="is-main">
                <dt>{gate?.ready ? 'Selling price of this offer' : 'Provisional selling price, not an approved offer'}</dt>
                <dd>{money(estimate.sellTotal)}</dd>
              </div>
            </dl>
            <fieldset className="bill__scope">
              <legend>Include in the offer</legend>
              <label className="is-fixed">
                <input type="checkbox" checked disabled readOnly />
                Structure, walls, ceilings, roof, doors and windows
              </label>
              {SCOPES.map((item) => (
                <label key={item.key}>
                  <input type="checkbox" checked={scope[item.key]} onChange={(event) => setProjectContext({ billScope: { ...scope, [item.key]: event.target.checked } })} />
                  {item.label}
                  <b>{money(billTotal(bill.filter((line) => line.scope === item.scope && line.leftOut !== 'takeoff')))}</b>
                </label>
              ))}
            </fieldset>
            <dl className="bill__totals cost-bridge">
              <div><dt>BOQ offer cost</dt><dd>{money(bridge.boqOffer + added)}</dd></div>
              <div><dt>Revision direct cost</dt><dd>{money(bridge.revisionDirect)}</dd></div>
              <div><dt>{gate?.ready ? 'Selling price' : 'Provisional selling price'}</dt><dd>{Number.isFinite(bridge.selling) ? money(bridge.selling) : '—'}</dd></div>
            </dl>
            <p className="boq-doc__lede">{bridge.notes.join(' ')}</p>
            <p className="boq-doc__lede">
              Amounts are in AED before markups. The selling price adds installation, transport, site costs and your margin.
              {market ? ` ${market} rates marked “market” are typical UAE figures. Type your own rate, or press Confirm.` : ''} A rate changed here changes the company price list. Steel rates change this project only.
            </p>
            {gate && !gate.ready ? (
              <p className="boq-doc__lede">
                This bill is a working draft. {gate.blockers.length} review point{gate.blockers.length === 1 ? '' : 's'} still stop an approved offer.
                {gate.blockers[0] ? ` ${gate.blockers[0]}` : ''}
              </p>
            ) : null}
            {estimate.assumptionsProvisional ? (
              <p className="boq-doc__lede">Commercial method and percentages are provisional. Review them in Settings before this offer can look ready.</p>
            ) : null}
            {!estimate.qto.openingReconciliation.matched ? (
              <p className="boq-doc__lede">{estimate.qto.openingReconciliation.flags[0]}</p>
            ) : null}
            {estimate.qto.unnamed.length ? (
              <p className="boq-doc__lede">{estimate.qto.unnamed.length} unnamed QTO term{estimate.qto.unnamed.length === 1 ? '' : 's'} kept with their source. Name them before treating them as known elements.</p>
            ) : null}
            {assumed.length ? (
              <p className="boq-doc__lede">
                Usual values are still in use and are not verified project data: {assumed.map((item) => `${item.label.toLowerCase()} ${item.value} ${item.unit}`).join(', ')}.{' '}
                <button type="button" className="link-btn" onClick={() => openSettings()}>
                  Review inputs
                </button>
              </p>
            ) : null}
            {projectContext.inputSources?.floorHeight?.kind === 'drawing' ? (
              <p className="boq-doc__lede">
                Floor height {projectContext.floors.find((floor) => floor.level >= 1)?.heightMm} mm is from {projectContext.inputSources.floorHeight.label}.
              </p>
            ) : null}
            {scopeNeedsReconcile(projectContext) || (sourceStoreys(projectContext) != null && (projectContext.measured?.storeys ?? 1) !== sourceStoreys(projectContext)) ? (
              <p className="boq-doc__lede">
                The drawings show {sourceStoreys(projectContext)} occupied floor plan{sourceStoreys(projectContext) === 1 ? '' : 's'}. This bill currently measures {projectContext.measured?.storeys ?? projectContext.floors.filter((floor) => floor.level >= 1).length} floor{(projectContext.measured?.storeys ?? 1) === 1 ? '' : 's'}. It is not a whole-building result until the source scope is reconciled and reviewed.
              </p>
            ) : null}
            {projectContext.floorScope === 'limited' ? (
              <p className="boq-doc__lede">This estimate is limited scope. The figures are not a whole-building result.</p>
            ) : null}
            {(gfaMismatch(projectContext) || projectContext.drawingFacts?.statedGfaUncertain) && !projectContext.gfaChoice ? (
              <p className="boq-doc__lede">
                Stated built-up area {projectContext.drawingFacts?.statedGfaM2 ?? projectContext.drawingFacts?.statedGfaText ?? 'from the drawings'} and measured footprint {projectContext.measured?.footprintM2} m² are both kept. Choose which figure to use on Documents.
              </p>
            ) : null}
          </>
        ) : null}
      </header>

      {!bill.length ? (
        running || (hasPdf && !measured && !failed) ? (
          <div className="boq-doc__section bill-skeleton" aria-busy="true" aria-label="Loading the bill">
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i} style={{ width: `${96 - ((i * 17) % 40)}%` }} />
            ))}
          </div>
        ) : (
          <p className="boq-doc__empty">{hasPdf ? 'The bill appears here once a floor plan has been read.' : 'Add the floor plan PDF on the Documents page. The bill is worked out by itself.'}</p>
        )
      ) : (
        BILL_SECTIONS.map((section, i) => {
          const rows = bill.filter((line) => line.section === section)
          if (!rows.length) return null
          return (
            <details key={section} className="boq-doc__section bill" open>
              <summary className="bill__head">
                <ChevronDown size={16} aria-hidden />
                <h2>
                  {i + 1}. {section}
                </h2>
                <b>{money(billTotal(rows.filter((line) => line.leftOut !== 'takeoff')))}</b>
              </summary>
              {[...new Set(rows.map((line) => line.group))].map((group) => (
                <BillGroup key={group} group={group} rows={rows.filter((line) => line.group === group)} verified={verified} />
              ))}
            </details>
          )
        })
      )}
      <AddedLines />
    </div>
  )
}

function BillGroup({ group, rows, verified }: { group: string; rows: PricedBillLine[]; verified: Set<string> }) {
  const updatePriceRow = useAppStore((s) => s.updatePriceRow)
  const verifyPriceRows = useAppStore((s) => s.verifyPriceRows)
  const setRate = (line: PricedBillLine, unitPrice: number) => {
    if (line.rowId) updatePriceRow(line.rowId, { unitPrice })
    else if (line.commercial) {
      const store = useAppStore.getState()
      store.setProjectContext({ commercials: { ...store.projectContext.commercials, [line.commercial]: unitPrice } })
    }
  }
  return (
    <div className="boq-doc__table-wrap">
      <table className="boq-doc__table added__table bill__table">
        <caption>
          {group}
          <b>{money(billTotal(rows.filter((line) => line.leftOut !== 'takeoff')))}</b>
        </caption>
        <thead>
          <tr>
            <th>Description</th>
            <th className="num">Quantity</th>
            <th className="num">Rate</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((line) => (
            <tr key={line.key} className={clsx(line.leftOut && 'is-out')}>
              <td className="added__desc">
                <div className="boq-doc__desc">
                  <strong>{line.description}</strong>
                  <span>
                    {[line.note.replace(/\.$/, ''), line.waste > 0 ? `${line.waste}% waste added` : ''].filter(Boolean).join('. ')}
                  </span>
                  {line.leftOut ? <em>{LEFT_OUT[line.leftOut]}. This quantity is modelled and is not included in the offer.</em> : null}
                  {line.viaAllowance ? <em>Priced through the steel allowance, not added again.</em> : null}
                </div>
              </td>
              <td className="num" data-label="Quantity">
                <span>
                  {qty(line)} {line.unit}
                </span>
              </td>
              <td className="num" data-label="Rate">
                <span className="bill__rate">
                  {isMarket(line, verified) && line.rate != null ? (
                    <button type="button" className="bill__market" title="Typical UAE figure. Press to confirm it as your rate." onClick={() => verifyPriceRows([line.rowId!], 'Confirmed on the BOQ')}>
                      market <Check size={11} aria-hidden /> Confirm
                    </button>
                  ) : null}
                  {line.rowId || line.commercial ? <NumberCell value={line.rate ?? 0} label={`Rate of ${line.description}, AED per ${line.unit}`} onCommit={(rate) => setRate(line, rate)} /> : null}
                </span>
              </td>
              <td className="num" data-label="Amount">
                {line.rate == null ? <span className="added__missing">Unpriced</span> : line.rate === 0 ? <span>Free</span> : <span>{money(line.amount)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
