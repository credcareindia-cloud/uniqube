import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import { useAppStore } from '../store'
import { useAiDock } from '../lib/aiDock'
import { money } from '../lib/money'
import type { TakeoffLine } from '../types'

const UNIT: Record<string, string> = { m2: 'm²', m3: 'm³' }

export function NumberCell({ value, label, onCommit }: { value: number; label: string; onCommit: (next: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft == null) return
    const next = draft.trim() === '' ? 0 : Number(draft.replace(/,/g, ''))
    if (Number.isFinite(next) && next >= 0 && next !== value) onCommit(next)
    setDraft(null)
  }
  return (
    <input
      className="added__num"
      inputMode="decimal"
      aria-label={label}
      value={draft ?? (value > 0 ? String(value) : '')}
      placeholder="0"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') setDraft(null)
      }}
    />
  )
}

function Row({ line }: { line: TakeoffLine }) {
  const updateLine = useAppStore((s) => s.updateLine)
  const removeLine = useAppStore((s) => s.removeLine)
  const toggleConfirm = useAppStore((s) => s.toggleConfirm)
  const pending = useAiDock((s) => s.pending.some((row) => row.replaces === line.id))
  const name = line.type || line.tag || 'Line'
  const priced = line.quantity > 0 && line.unitPrice > 0
  return (
    <tr data-ai-id={line.id} className={clsx(pending && 'is-ai-writing')}>
      <td data-label="Code">
        <span className="boq-doc__code">{line.tag || '—'}</span>
      </td>
      <td className="added__desc">
        <div className="boq-doc__desc">
          <strong>{name}</strong>
          <span>{[line.system, line.floor != null ? (line.floor === 0 ? 'Ground works' : `Floor ${line.floor}`) : ''].filter(Boolean).join(' · ')}</span>
          {line.notes && <span title={line.notes}>{line.notes}</span>}
        </div>
      </td>
      <td className="num" data-label="Qty">
        <NumberCell value={line.quantity} label={`Quantity of ${name}`} onCommit={(quantity) => updateLine(line.id, { quantity })} />
      </td>
      <td data-label="Unit">{UNIT[line.unit] ?? line.unit}</td>
      <td className="num" data-label="Rate">
        <NumberCell value={line.unitPrice} label={`Rate of ${name}`} onCommit={(unitPrice) => updateLine(line.id, { unitPrice })} />
      </td>
      <td className="num" data-label="Amount">
        {priced ? money(line.quantity * line.unitPrice) : <span className="added__missing">No rate</span>}
      </td>
      <td className="added__actions">
        <button
          type="button"
          className={clsx('added__confirm', line.confirmed && 'is-on')}
          aria-pressed={line.confirmed}
          title={line.confirmed ? 'Checked. Click to undo.' : 'Mark this line as checked'}
          onClick={() => toggleConfirm(line.id)}
        >
          <Check size={13} aria-hidden /> {line.confirmed ? 'Confirmed' : 'Confirm'}
        </button>
        <button
          type="button"
          className="added__remove"
          aria-label={`Remove ${name}`}
          onClick={() => {
            if (window.confirm(`Remove “${name}” from the bill?`)) removeLine(line.id)
          }}
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  )
}

/** Bill lines that come from the takeoff, a person or the AI chat, next to what is measured from the plan. */
export function AddedLines() {
  const lines = useAppStore((s) => s.lines)
  const updateLine = useAppStore((s) => s.updateLine)
  const pendingRows = useAiDock((s) => s.pending)
  const pending = useMemo(() => pendingRows.filter((row) => row.page === 'boq' && !row.replaces), [pendingRows])
  const open = lines.filter((line) => !line.confirmed)
  const total = lines.reduce((sum, line) => sum + (line.quantity > 0 && line.unitPrice > 0 ? line.quantity * line.unitPrice : 0), 0)
  const unpriced = lines.filter((line) => !(line.unitPrice > 0)).length

  return (
    <section className="boq-doc__section added">
      <div className="boq-doc__section-head">
        <div>
          <h2>5. Added lines</h2>
          <p>
            {lines.length
              ? [`${lines.length} line${lines.length === 1 ? '' : 's'}`, unpriced ? `${unpriced} without a rate` : '', open.length ? `${open.length} to confirm` : 'all confirmed'].filter(Boolean).join(' · ')
              : 'Anything the plan does not show. Add lines from the takeoff, or ask UniQube AI.'}
          </p>
        </div>
        {open.length > 1 && (
          <button
            type="button"
            className="os-btn"
            onClick={() => {
              if (window.confirm(`Mark ${open.length} lines as checked?`)) open.forEach((line) => updateLine(line.id, { confirmed: true }))
            }}
          >
            Confirm all
          </button>
        )}
      </div>
      {!lines.length && !pending.length ? (
        <p className="boq-doc__empty">Nothing added yet. Ask UniQube AI to fill items from a drawing or a schedule.</p>
      ) : (
        <div className="boq-doc__table-wrap added__wrap">
          <table className="boq-doc__table added__table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Description</th>
                <th className="num">Qty</th>
                <th>Unit</th>
                <th className="num">Rate</th>
                <th className="num">Amount</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <Row key={line.id} line={line} />
              ))}
              {pending.map((row) => (
                <tr key={row.id} className="is-ai-writing is-ai-new" data-ai-id={row.id}>
                  <td colSpan={7}>
                    <span>{row.text}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            {total > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={5}>Total of added lines, before mark-ups</td>
                  <td className="num">{money(total)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  )
}
